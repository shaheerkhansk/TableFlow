"""End-to-end test: guest orders from a table, restaurant processes it, security checks."""
import subprocess
import os, re, json, subprocess, urllib.request
from playwright.sync_api import sync_playwright, expect

BASE = "http://localhost:3000"
SHOTS = os.environ.get("SHOTS", "/tmp/shots"); os.makedirs(SHOTS, exist_ok=True)
results = []
def check(name, cond):
    results.append((name, bool(cond))); print(("PASS " if cond else "FAIL ") + name)

def sql(q):
    return subprocess.check_output(["psql", "-h", "127.0.0.1", "-p", "5433", "-U", "postgres", "-d", "tf", "-tAc", q],
                                   env={**os.environ, "PGPASSWORD": "adminpw"}).decode().strip()

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    errors = []
    def ctx(**kw):
        c = b.new_context(**kw); c.on("weberror", lambda e: errors.append(str(e.error))); return c
    phone = ctx(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    desk = ctx(viewport={"width": 1280, "height": 850}, accept_downloads=True)

    api_post_tables = lambda pg: pg.request.post(BASE + "/api/admin/tables", data={"label": "Nope"}).status
    # --- owner signs in, gets the table URL ---
    a = desk.new_page()
    a.goto(BASE + "/admin"); check("signed-out visitor is sent to login", a.url.endswith("/admin/login"))
    a.fill("input[name=email]", "owner@demobistro.test"); a.fill("input[name=password]", "wrong-password"); a.click("button:has-text('Sign in')")
    expect(a.get_by_role("alert").filter(has_text="Wrong")).to_be_visible(); check("wrong password rejected", True)
    a.fill("input[name=password]", "Demo-bistro-test-1"); a.click("button:has-text('Sign in')"); a.wait_for_url(BASE + "/admin")
    check("owner signs in", True)
    tables = a.request.get(BASE + "/api/admin/tables").json()["tables"]
    t1 = tables[0]; token = t1["url"].split("/t/")[1]

    # --- guest orders on a phone ---
    g = phone.new_page(); g.goto(t1["url"])
    expect(g.get_by_role("heading", name="The Demo Bistro")).to_be_visible()
    g.wait_for_load_state("networkidle"); g.screenshot(path=f"{SHOTS}/1-menu.png")
    check("no horizontal scroll on phone", g.evaluate("document.documentElement.scrollWidth <= innerWidth"))
    g.evaluate("Promise.all([...document.images].map(i => { i.loading='eager'; return i.decode().catch(()=>{}) }))")
    check("all demo pictures load", g.evaluate("document.images.length === 8 && [...document.images].every(i => i.naturalWidth > 0)"))
    g.get_by_role("button", name="Add Bistro Beef Burger").click()
    g.get_by_role("button", name="Add one Bistro Beef Burger").click()
    g.get_by_role("button", name="Add Fresh Lime").click()
    g.reload(); expect(g.get_by_text("View cart · 3")).to_be_visible(); check("cart survives a reload", True)
    g.get_by_text("View cart").click()
    g.get_by_label("Instructions for Bistro Beef Burger").fill("No onion please")
    g.get_by_label("Note for the whole order").fill("Bring ketchup")
    g.screenshot(path=f"{SHOTS}/2-cart.png")
    expect(g.get_by_role("dialog").get_by_text("Rs 2,150").last).to_be_visible(); check("cart total is Rs 2,150", True)
    g.get_by_role("button", name="Place order").click()
    g.wait_for_url(re.compile("/order/")); expect(g.get_by_text("#1001")).to_be_visible(); check("confirmation shows order #1001", True)
    g.screenshot(path=f"{SHOTS}/3-confirmation.png", full_page=True)
    check("order and snapshots saved in database", sql("select o.total_minor||':'||string_agg(i.item_name||' x'||i.quantity||' @'||i.unit_price_minor, ', ' order by i.item_name) from tableflow.orders o join tableflow.order_items i on i.order_id=o.id group by o.id")
          == "215000:Bistro Beef Burger x2 @95000, Fresh Lime x1 @25000")

    # --- restaurant sees it live and moves it through every status ---
    card = a.locator("[data-order='1001']")
    expect(card).to_be_visible(timeout=8000)
    expect(card).to_contain_text("Table 1"); expect(card).to_contain_text("No onion please"); expect(card).to_contain_text("Rs 2,150")
    check("live dashboard shows table, items, note and total", True)
    a.screenshot(path=f"{SHOTS}/4-admin-orders.png")
    for button, status in [("Accept", "accepted"), ("Start preparing", "preparing"), ("Mark ready", "ready"), ("Mark served", "served")]:
        card.get_by_role("button", name=button).click()
        expect(g.locator(".pill")).to_have_text(status, timeout=12000)
        check(f"guest sees status {status}", True)

    # --- reject path ---
    menu = a.request.get(BASE + f"/api/menu/{token}").json()
    items = {i["name"]: i for c in menu["categories"] for i in c["items"]}
    fries = items["Crispy Fries"]
    import uuid
    def order(**kw):
        d = {"token": token, "requestId": str(uuid.uuid4()), "items": [{"itemId": fries["id"], "quantity": 1}], "expectedTotalMinor": 35000}
        d.update(kw); return g.request.post(BASE + "/api/orders", data=d)
    r = order(); check("second order accepted by API", r.status == 201)
    a.locator("[data-order='1002']").wait_for(timeout=8000); a.once("dialog", lambda d: d.accept())
    a.locator("[data-order='1002']").get_by_role("button", name="Reject").click()
    a.wait_for_timeout(1500); check("order can be rejected", sql("select status from tableflow.orders where order_number=1002 and table_label='Table 1'") == "rejected")

    # --- billing and abuse ---
    check("tampered total is refused", order(expectedTotalMinor=1).status == 409)
    r = order(items=[{"itemId": fries["id"], "quantity": 1, "priceMinor": 1, "name": "Free"}])
    check("browser-sent price and name are ignored", r.status == 201 and r.json()["totalMinor"] == 35000)
    rid = str(uuid.uuid4()); r1 = order(requestId=rid); r2 = order(requestId=rid)
    check("retry does not create a duplicate", r1.json()["orderNumber"] == r2.json()["orderNumber"] and r2.json()["duplicate"])
    check("zero quantity refused", order(items=[{"itemId": fries["id"], "quantity": 0}]).status == 400)
    check("invalid table token refused", order(token="nope").status == 404)
    other_item = sql("select m.id from tableflow.menu_items m join tableflow.restaurants r on r.id=m.restaurant_id where r.slug='other-cafe' and m.name='Crispy Fries'")
    check("another restaurant's item refused", order(items=[{"itemId": other_item, "quantity": 1}]).status == 409)
    check("cross-site POST blocked", g.request.post(BASE + "/api/orders", data={}, headers={"Origin": "https://evil.example"}).status == 403)

    # --- tenant isolation ---
    o = ctx(); op = o.new_page()
    op.request.post(BASE + "/api/auth/login", data={"email": "owner@other.test", "password": "Other-place-test-1"})
    check("other restaurant sees none of the orders", op.request.get(BASE + "/api/admin/orders").json()["orders"] == [])
    oid = sql("select id from tableflow.orders where order_number=1003 and table_label='Table 1'")
    check("other restaurant cannot change our order", op.request.patch(BASE + f"/api/admin/orders/{oid}", data={"status": "accepted"}).status == 404)
    check("other restaurant cannot edit our item", op.request.delete(BASE + f"/api/admin/items/{fries['id']}").status == 404)
    check("other restaurant cannot fetch our QR", op.request.get(BASE + f"/api/admin/tables/{t1['id']}/qr").status == 404)
    anon = ctx().new_page()
    for path in ["orders", "categories", "tables", "reports", "settings"]:
        check(f"anonymous blocked from admin {path}", anon.request.get(f"{BASE}/api/admin/{path}", max_redirects=0).status in (401, 307))

    # --- staff role: orders yes, management no ---
    import urllib.request
    req = urllib.request.Request("http://127.0.0.1:54321/auth/v1/admin/users", data=json.dumps({"email": "waiter@demobistro.test", "password": "Waiter-test-pass-1"}).encode(), headers={"content-type": "application/json"})
    wid = json.load(urllib.request.urlopen(req))["id"]
    sql(f"insert into tableflow.users (id, restaurant_id, role) select '{wid}', id, 'staff' from tableflow.restaurants where slug='the-demo-bistro'")
    w = ctx().new_page(); w.request.post(BASE + "/api/auth/login", data={"email": "waiter@demobistro.test", "password": "Waiter-test-pass-1"})
    check("staff can see orders", len(w.request.get(BASE + "/api/admin/orders").json()["orders"]) > 0)
    check("staff cannot change the menu", w.request.delete(BASE + f"/api/admin/items/{fries['id']}").status == 403)
    check("staff cannot see reports", w.request.get(BASE + "/api/admin/reports").status == 403)

    # --- menu management ---
    a.goto(BASE + "/admin/menu")
    a.get_by_label("New category").fill("Specials"); a.get_by_role("button", name="Add", exact=True).click()
    a.get_by_role("button", name="Add item to Specials").click()
    a.get_by_label("Name").fill("Chef Soup"); a.get_by_label("Price (PKR)").fill("499")
    a.locator("input[type=file]").set_input_files(f"{SHOTS}/1-menu.png")
    expect(a.get_by_alt_text("Preview")).to_be_visible(); a.get_by_role("button", name="Save item").click()
    expect(a.locator("[data-item='Chef Soup']")).to_be_visible(); check("add category, item and photo upload", True)
    img = a.locator("[data-item='Chef Soup'] img").get_attribute("src")
    check("uploaded photo is served", anon.request.get(BASE + img).headers["content-type"] == "image/jpeg")
    a.locator("[data-item='Chef Soup']").get_by_role("button", name="Edit").click()
    a.get_by_label("Price (PKR)").fill("550"); a.get_by_label("Available to order").uncheck(); a.get_by_role("button", name="Save item").click()
    expect(a.locator("[data-item='Chef Soup']")).to_contain_text("Sold out"); check("edit price and mark sold out", True)
    a.locator("[data-item='Chef Soup']").get_by_role("button", name="Edit").click()
    a.once("dialog", lambda d: d.accept()); a.get_by_role("button", name="Remove from menu").click()
    expect(a.locator("[data-item='Chef Soup']")).to_have_count(0); check("remove item", True)
    a.screenshot(path=f"{SHOTS}/5-admin-menu.png")

    # --- tables and QR ---
    check("restaurant cannot add a table", api_post_tables(a) in (404, 405))
    denied = subprocess.run(["psql", "-h", "127.0.0.1", "-p", "5433", "-U", "postgres", "-d", "tf", "-c", "set role tableflow_staff; insert into tableflow.dining_tables (restaurant_id,label) values (gen_random_uuid(),'x')"], env={**os.environ, "PGPASSWORD": "adminpw"}, capture_output=True, text=True)
    check("database refuses a restaurant adding tables", "permission denied" in denied.stderr)
    sql("insert into tableflow.dining_tables (restaurant_id,label) select id,'Table 7' from tableflow.restaurants where slug='the-demo-bistro'")
    a.goto(BASE + "/admin/tables"); expect(a.get_by_test_id("table-plan")).to_contain_text("Rs 800 a month for your extra"); check("extra table charge is shown", True)
    t7 = a.locator("[data-table='Table 7']"); expect(t7).to_be_visible()
    with a.expect_download() as d: t7.get_by_text("Download PNG").click()
    png = f"{SHOTS}/table7.png"; d.value.save_as(png)
    check("QR PNG downloads", open(png, "rb").read(4) == b"\x89PNG")
    url7 = t7.locator("a[target=_blank]").inner_text()
    open(f"{SHOTS}/table7.url", "w").write(url7)
    check("restaurant has no button to make a new QR", a.get_by_role("button", name="New code").count() == 0)
    t7id = sql("select id from tableflow.dining_tables where label='Table 7'")
    check("restaurant cannot make a new QR through the API", a.request.patch(f"{BASE}/api/admin/tables/{t7id}", data={"action": "regenerate"}).status == 400)
    denied = subprocess.run(["psql", "-h", "127.0.0.1", "-p", "5433", "-U", "postgres", "-d", "tf", "-c", "set role tableflow_staff; update tableflow.dining_tables set qr_token='x'"], env={**os.environ, "PGPASSWORD": "adminpw"}, capture_output=True, text=True)
    check("database refuses a restaurant changing QR codes", "permission denied" in denied.stderr)
    t7.get_by_role("button", name="Turn off").click(); expect(t7.get_by_text("Off", exact=True)).to_be_visible()
    check("turned-off table refuses orders", anon.request.get(f"{BASE}/api/menu/{t7.locator('a[target=_blank]').inner_text().split('/t/')[1]}").status == 404)
    a.screenshot(path=f"{SHOTS}/6-admin-tables.png")

    # --- reports and settings ---
    a.goto(BASE + "/admin/reports"); expect(a.get_by_text("Sales (served)")).to_be_visible()
    expect(a.locator(".stat").first).to_contain_text("Rs 2,150"); check("daily sales equal served total", True)
    csv = a.request.get(BASE + "/api/admin/reports?format=csv").text(); check("CSV report has the orders", '"1001"' in csv)
    a.screenshot(path=f"{SHOTS}/7-reports.png")
    a.goto(BASE + "/admin/settings"); a.get_by_label("Tax added").fill("16"); a.get_by_role("button", name="Save").click()
    expect(a.get_by_role("status")).to_have_text("Saved.")
    r = order(expectedTotalMinor=40600); check("tax applied by server", r.status == 201 and r.json()["totalMinor"] == 40600)
    a.get_by_label("Accept online orders").uncheck(); a.get_by_role("button", name="Save").click(); a.wait_for_timeout(800)
    check("paused restaurant refuses orders", order(expectedTotalMinor=40600).status == 409)
    a.get_by_label("Accept online orders").check(); a.get_by_label("Tax added").fill("0"); a.get_by_role("button", name="Save").click(); a.wait_for_timeout(800)
    # --- billing ---
    def api(m, path, **kw): return getattr(a.request, m)(BASE + path, **kw)
    a.goto(BASE + "/admin/settings"); a.get_by_label("Service charge").fill("10"); a.get_by_role("button", name="Save").click()
    expect(a.get_by_role("status")).to_have_text("Saved.")
    t1row = lambda: [x for x in api("get", "/api/admin/billing").json()["open"] if x["table_label"] == "Table 1"]
    check("table with orders is listed for billing", t1row() and t1row()[0]["pending"] > 0)
    tid = t1row()[0]["table_id"]
    prev = api("get", f"/api/admin/billing?table={tid}").json()
    check("pending orders block payment", api("post", "/api/admin/billing", data={"tableId": tid, "method": "cash", "expectedTotalMinor": prev["totalMinor"]}).status == 409)
    for od in api("get", "/api/admin/orders").json()["orders"]:
        if od["status"] == "pending": api("patch", f"/api/admin/orders/{od['id']}", data={"status": "accepted"})
    prev = api("get", f"/api/admin/billing?table={tid}").json()
    sub_, tax_ = map(int, sql("select sum(subtotal_minor)||' '||sum(tax_minor) from tableflow.orders o where table_label='Table 1' and status not in ('rejected','pending') and bill_id is null and restaurant_id=(select id from tableflow.restaurants where slug='the-demo-bistro')").split())
    check("bill adds every order plus service charge and tax", prev["subtotalMinor"] == sub_ and prev["serviceMinor"] == round(sub_ * 0.1) and prev["totalMinor"] == sub_ + round(sub_ * 0.1) + tax_)
    check("discount above subtotal refused", api("get", f"/api/admin/billing?table={tid}&discount={sub_+1}").status == 400)
    check("staff cannot give a discount", w.request.get(BASE + f"/api/admin/billing?table={tid}&discount=100").status == 403)
    check("wrong total is refused", api("post", "/api/admin/billing", data={"tableId": tid, "method": "cash", "expectedTotalMinor": 1}).status == 409)
    check("other restaurant cannot bill our table", op.request.get(BASE + f"/api/admin/billing?table={tid}").status == 404)
    a.goto(BASE + "/admin/billing"); a.locator("[data-bill-table='Table 1']").click()
    a.get_by_label("Discount (Rs)").fill("100")
    want = sub_ - 10000 + round((sub_ - 10000) * 0.1) + round(tax_ * (sub_ - 10000) / sub_)
    total = f"Rs {want/100:,.2f}".replace(".00", "")
    expect(a.locator(".rtotal")).to_contain_text(total); check("receipt shows discounted total", True)
    a.once("dialog", lambda d: d.accept()); a.get_by_role("button", name="Paid cash").click()
    expect(a.get_by_text("Bill #5001", exact=True)).to_be_visible(); check("bill is paid and numbered", True)
    a.screenshot(path=f"{SHOTS}/8-billing.png", full_page=True)
    a.emulate_media(media="print"); check("print view hides the admin screen", not a.locator("nav.top").is_visible() and a.locator(".receipt").is_visible()); a.emulate_media(media="screen")
    check("table cannot be billed twice", not t1row() and api("post", "/api/admin/billing", data={"tableId": tid, "method": "cash", "expectedTotalMinor": 0}).status == 409)
    pt = sql("select public_token from tableflow.orders where order_number=1001 and table_label='Table 1'")
    check("guest order shows as paid", api("get", f"/api/orders/{pt}").json()["paid"] is True)
    a.goto(BASE + "/admin/reports"); expect(a.get_by_test_id("collected")).to_have_text(total); check("report shows money collected", True)
    bid = api("get", "/api/admin/billing").json()["bills"][0]["id"]
    check("other restaurant cannot read or void our bill", op.request.get(BASE + f"/api/admin/billing/{bid}").status == 404 and op.request.delete(BASE + f"/api/admin/billing/{bid}").status == 404)
    check("staff cannot void", w.request.delete(BASE + f"/api/admin/billing/{bid}").status == 403)
    check("void reopens the orders", api("delete", f"/api/admin/billing/{bid}").status == 200 and len(t1row()) == 1)

    # --- themes ---
    a.goto(BASE + "/admin/settings")
    a.get_by_role("button", name="Dark Evening").click(); a.get_by_label("Color #c2410c").click()
    a.get_by_label("Logo").set_input_files(f"{SHOTS}/3-confirmation.png"); expect(a.locator(".preview img")).to_be_visible()
    a.get_by_label("Cover photo").set_input_files(f"{SHOTS}/1-menu.png"); expect(a.get_by_role("button", name="Save")).to_be_enabled()
    a.wait_for_timeout(500); a.get_by_role("button", name="Save").click(); expect(a.get_by_role("status")).to_have_text("Saved.")
    a.screenshot(path=f"{SHOTS}/9-settings.png", full_page=True)
    look = api("get", f"/api/menu/{token}").json()["restaurant"]
    check("theme, colour, logo and cover are saved", look["theme"] == "dark" and look["brandColor"] == "#c2410c" and look["logoUrl"] and look["coverUrl"])
    other = sql("select qr_token from tableflow.dining_tables t join tableflow.restaurants r on r.id=t.restaurant_id where r.slug='other-cafe' limit 1")
    check("other restaurant keeps its own look", anon.request.get(f"{BASE}/api/menu/{other}").json()["restaurant"]["theme"] == "dark" and anon.request.get(f"{BASE}/api/menu/{other}").json()["restaurant"]["brandColor"] == "#c2410c")
    g.goto(t1["url"]); expect(g.locator(".page[data-theme=dark]")).to_be_visible()
    g.get_by_label("Search the menu").fill("pizza"); expect(g.locator("[data-item]")).to_have_count(1); check("menu search filters dishes", True)
    g.get_by_label("Search the menu").fill("")
    for theme in ["dark", "cafe", "classic"]:
        api("put", "/api/admin/settings", data={"name": "The Demo Bistro", "taxBps": 0, "serviceBps": 0, "acceptingOrders": True, "theme": theme,
            "brandColor": {"dark": "#c2410c", "cafe": "#8a5a37", "classic": "#0071e3"}[theme], "logoUrl": "", "coverUrl": "", "address": "Main Road", "phone": "0300"})
        g.reload(); expect(g.locator(f".page[data-theme={theme}]")).to_be_visible(); g.wait_for_load_state("networkidle")
        g.screenshot(path=f"{SHOTS}/theme-{theme}.png")
    a.goto(BASE + "/admin/settings")
    for name, theme in [("Caf\u00e9 Warm", "cafe"), ("Classic Light", "classic"), ("Dark Evening", "dark")]:
        a.get_by_role("button", name=name).click(); a.get_by_role("button", name="Save").click()
        expect(a.locator(f"div.page[data-theme={theme}] nav.top")).to_be_visible()
        a.goto(BASE + "/admin"); expect(a.locator(f"div.page[data-theme={theme}]")).to_be_visible(); a.screenshot(path=f"{SHOTS}/admin-{theme}.png"); a.goto(BASE + "/admin/settings")
    check("restaurant panel follows its theme", True)
    check("all three themes render without sideways scroll", g.evaluate("document.documentElement.scrollWidth <= innerWidth"))

    # --- super admin ---
    check("restaurant owner is not a platform admin", api("get", "/api/super").status == 403)
    check("other owner cannot hold a restaurant", op.request.post(BASE + "/api/super/00000000-0000-4000-8000-000000000000", data={"action": "hold"}).status == 403)
    sql("insert into tableflow.platform_admins select id from auth.users where email='owner@demobistro.test'")
    a.goto(BASE + "/super"); card = a.locator("[data-restaurant='Other Cafe']"); expect(card).to_contain_text("owner@other.test"); check("super admin sees every restaurant", a.locator("[data-restaurant]").count() == 2)
    menu_url = f"{BASE}/api/menu/{other}"
    a.once("dialog", lambda d: d.accept("Payment pending")); card.get_by_role("button", name="Hold").click()
    expect(card.locator(".pill")).to_have_text("On hold"); check("restaurant is put on hold", True)
    check("held restaurant takes no orders", anon.request.get(menu_url).json()["restaurant"]["acceptingOrders"] is False)
    item = anon.request.get(menu_url).json()["categories"][0]["items"][0]
    r = anon.request.post(BASE + "/api/orders", data={"token": other, "requestId": str(uuid.uuid4()), "items": [{"itemId": item["id"], "quantity": 1}], "expectedTotalMinor": item["priceMinor"]})
    check("order to held restaurant is refused", r.status == 409)
    res = op.request.get(BASE + "/api/admin/orders"); check("held owner is locked out of admin", res.status == 403 and res.json()["code"] == "TF_ON_HOLD")
    check("database also hides a held restaurant's data", sql("begin; select set_config('tableflow.user_id', (select id::text from auth.users where email='owner@other.test'), true); set local role tableflow_staff; select count(*) from tableflow.menu_items; rollback").split()[-2] == "0")
    hp = op; hp.goto(BASE + "/admin"); expect(hp.get_by_role("heading", name="Account on hold")).to_be_visible(); check("held owner sees why", True); hp.screenshot(path=f"{SHOTS}/11-on-hold.png")
    check("holding one restaurant leaves others working", api("get", "/api/admin/orders").status == 200)
    card.get_by_role("button", name="Fee and date").click(); card.get_by_label("Monthly fee").fill("3000"); card.get_by_role("button", name="Save", exact=True).click()
    expect(card).to_contain_text("Rs 3,000"); check("monthly fee is saved", True)
    card.get_by_role("button", name="Record payment").click(); card.get_by_role("button", name="Save payment").click()
    expect(card.locator(".pill")).to_have_text("Active"); expect(a.get_by_test_id("received")).to_have_text("Rs 3,000"); check("payment releases the hold and is counted", True)
    check("owner gets access back", op.request.get(BASE + "/api/admin/orders").status == 200)
    rid = sql("select id from tableflow.restaurants where slug='other-cafe'")
    due = lambda days: api("post", f"/api/super/{rid}", data={"action": "billing", "feeMinor": 300000, "paidUntil": sql(f"select (now() at time zone 'Asia/Karachi')::date - {days}")})
    due(2); hp.goto(BASE + "/admin"); expect(hp.get_by_role("status")).to_contain_text("payment is due"); check("a few days late shows a warning but still works", anon.request.get(menu_url).json()["restaurant"]["acceptingOrders"] is True)
    due(10); check("more than 5 days late is held automatically", anon.request.get(menu_url).json()["restaurant"]["acceptingOrders"] is False and op.request.get(BASE + "/api/admin/orders").status == 403)
    api("post", f"/api/super/{rid}", data={"action": "payment", "months": 1, "amountMinor": 300000, "method": "bank"})
    check("late payer restarts from today", int(sql(f"select (current_period_end::date - now()::date) from tableflow.subscriptions where restaurant_id='{rid}'")) >= 27)

    tables_of = lambda: int(sql(f"select count(*) from tableflow.dining_tables where restaurant_id='{rid}' and not removed"))
    set_tables = lambda n: api("post", f"/api/super/{rid}", data={"action": "tables", "count": n})
    check("restaurant owner cannot change table count", op.request.post(BASE + f"/api/super/{rid}", data={"action": "tables", "count": 20}).status == 403)
    a.reload(); card.get_by_role("button", name="Add Tables").click(); card.get_by_label("Total tables").fill("9"); card.get_by_role("button", name="Save tables").click()
    expect(card.get_by_test_id("total")).to_have_text("Rs 5,400"); check("super admin adds tables and the fee follows", tables_of() == 9)
    gone = sql(f"select qr_token from tableflow.dining_tables where restaurant_id='{rid}' and label='Table 9'")
    check("removing tables switches off their QR", set_tables(6).status == 200 and tables_of() == 6 and anon.request.get(f"{BASE}/api/menu/{gone}").status == 404)
    check("removed table is hidden from the restaurant", len(op.request.get(BASE + "/api/admin/tables").json()["tables"]) == 6)
    check("adding again restores the same QR", set_tables(9).status == 200 and anon.request.get(f"{BASE}/api/menu/{gone}").status == 200)

    q1 = lambda: sql(f"select qr_token from tableflow.dining_tables where restaurant_id='{rid}' and label='Table 1'")
    old = q1(); t1id = sql(f"select id from tableflow.dining_tables where restaurant_id='{rid}' and label='Table 1'")
    check("restaurant owner cannot use the platform QR tools", op.request.get(BASE + f"/api/super/{rid}").status == 403 and op.request.post(BASE + f"/api/super/{rid}", data={"action": "newcode", "tableId": t1id}).status == 403 and q1() == old)
    a.once("dialog", lambda d: d.accept()); card.locator("[data-qr='Table 1']").get_by_role("button", name="New code").click()
    expect(a.get_by_role("status")).to_contain_text("New QR code made")
    check("super admin makes a new QR and the old one stops", q1() != old and anon.request.get(f"{BASE}/api/menu/{old}").status == 404 and anon.request.get(f"{BASE}/api/menu/{q1()}").status == 200)
    a.screenshot(path=f"{SHOTS}/12-super-tables.png")
    a.get_by_label("Restaurant name").fill("Spice House"); a.get_by_label("Owner email").fill("owner@spice.test"); a.get_by_label("Owner password").fill("Spice-house-test-1")
    a.get_by_role("button", name="Add restaurant").click()
    expect(a.locator("[data-restaurant='Spice House']")).to_contain_text("6 tables"); check("add a restaurant with a new owner login", True)
    sp = ctx().new_page(); lr = sp.request.post(BASE + "/api/auth/login", data={"email": "owner@spice.test", "password": "Spice-house-test-1"})
    check("new owner can sign in to an empty panel", lr.status == 200 and sp.request.get(BASE + "/api/admin/categories").json()["categories"] == [])
    check("same email cannot own two restaurants", api("post", "/api/super", data={"name": "Again", "email": "owner@spice.test", "tables": 1, "feeMinor": 0}).status == 409)
    a.screenshot(path=f"{SHOTS}/10-super.png", full_page=True)

    a.goto(BASE + "/admin/reports")
    a.get_by_role("button", name="Sign out").click(); a.wait_for_url("**/admin/login")
    check("sign out ends the session", a.request.get(BASE + "/api/admin/orders", max_redirects=0).status in (401, 307))
    codes = [order().status for _ in range(12)]; check("order flood from one table is limited", 429 in codes)
    check("no browser script errors", not errors)
    b.close()

failed = [n for n, ok in results if not ok]
print(f"\n{len(results)-len(failed)}/{len(results)} passed", failed or "")
raise SystemExit(1 if failed else 0)
