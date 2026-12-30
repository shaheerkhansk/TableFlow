// Creates a restaurant and its owner login. With --demo, adds the sample menu and tables.
// Usage: npm run create:restaurant -- --name "The Demo Bistro" --email you@example.com [--demo]
// The owner password is read from OWNER_PASSWORD so it never lands in shell history or the repo.
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";
const { values: a } = parseArgs({ options: { name: { type: "string" }, email: { type: "string" }, demo: { type: "boolean" } } });
const { DATABASE_ADMIN_URL, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_PASSWORD } = process.env;
if (!a.name || !a.email) throw new Error("--name and --email are required");
if (!OWNER_PASSWORD || OWNER_PASSWORD.length < 10) throw new Error("Set OWNER_PASSWORD (at least 10 characters)");

const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const { data, error } = await supabase.auth.admin.createUser({ email: a.email, password: OWNER_PASSWORD, email_confirm: true });
if (error) throw error;

const db = new pg.Client({ connectionString: DATABASE_ADMIN_URL });
await db.connect();
try {
  await db.query("begin");
  await db.query("set local search_path = tableflow");
  const slug = a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const rid = (await db.query("insert into restaurants (name, slug) values ($1,$2) returning id", [a.name, slug])).rows[0].id;
  await db.query("insert into users (id, restaurant_id, role) values ($1,$2,'owner')", [data.user.id, rid]);
  await db.query("insert into subscriptions (restaurant_id) values ($1)", [rid]);
  if (a.demo) {
    const menu = [
      ["Starters", [["Crispy Fries", "Sea salt, house dip", 350, "fries"], ["Chicken Wings", "Six pieces, smoky glaze", 650, "wings"]]],
      ["Mains", [["Bistro Beef Burger", "Cheddar, caramelised onion, brioche", 950, "burger"], ["Margherita Pizza", "Tomato, mozzarella, basil", 1200, "pizza"], ["Alfredo Pasta", "Grilled chicken, parmesan cream", 1100, "pasta"]]],
      ["Drinks", [["Fresh Lime", "Sweet, salted or mixed", 250, "lime"], ["Cappuccino", "Double shot, steamed milk", 450, "coffee"]]],
      ["Desserts", [["Chocolate Brownie", "Warm, with vanilla ice cream", 550, "brownie"]]],
    ];
    for (const [i, [cat, items]] of menu.entries()) {
      const cid = (await db.query("insert into categories (restaurant_id,name,sort_order) values ($1,$2,$3) returning id", [rid, cat, i])).rows[0].id;
      for (const [j, [name, desc, price, img]] of items.entries())
        await db.query("insert into menu_items (restaurant_id,category_id,name,description,price_minor,image_url,sort_order) values ($1,$2,$3,$4,$5,$6,$7)", [rid, cid, name, desc, price * 100, `/demo/${img}.svg`, j]);
    }
    for (let n = 1; n <= 6; n++) await db.query("insert into dining_tables (restaurant_id,label) values ($1,$2)", [rid, `Table ${n}`]);
  }
  await db.query("commit");
  console.log(`Created ${a.name} with owner ${a.email}`);
} catch (e) {
  await db.query("rollback");
  await supabase.auth.admin.deleteUser(data.user.id);
  throw e;
} finally {
  await db.end();
}
