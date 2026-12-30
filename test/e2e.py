"""End-to-end test: guest orders from a table, restaurant processes it, security checks."""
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
    a.goto(BASE + "/admin/tables"); a.get_by_label("New table name").fill("Table 7"); a.get_by_role("button", name="Add", exact=True).click()
    t7 = a.locator("[data-table='Table 7']"); expect(t7).to_be_visible(); check("add table", True)
    with a.expect_download() as d: t7.get_by_text("Download PNG").click()
    png = f"{SHOTS}/table7.png"; d.value.save_as(png)
    check("QR PNG downloads", open(png, "rb").read(4) == b"\x89PNG")
    url7 = t7.locator("a[target=_blank]").inner_text()
    open(f"{SHOTS}/table7.url", "w").write(url7)
    a.once("dialog", lambda d: d.accept()); t7.get_by_role("button", name="New code").click()
    expect(t7.locator("a[target=_blank]")).not_to_have_text(url7)
    check("old QR stops working after new code", anon.request.get(f"{BASE}/api/menu/{url7.split('/t/')[1]}").status == 404)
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
    a.get_by_role("button", name="Sign out").click(); a.wait_for_url("**/admin/login")
    check("sign out ends the session", a.request.get(BASE + "/api/admin/orders", max_redirects=0).status in (401, 307))
    codes = [order().status for _ in range(12)]; check("order flood from one table is limited", 429 in codes)
    check("no browser script errors", not errors)
    b.close()

failed = [n for n, ok in results if not ok]
print(f"\n{len(results)-len(failed)}/{len(results)} passed", failed or "")
raise SystemExit(1 if failed else 0)
