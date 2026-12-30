import { body, handle, json, staff, str } from "@/lib/http";

export const GET = handle(async () => {
  const s = await staff();
  const data = await s.db(async (c) => ({
    categories: (await c.query("select id, name, sort_order from categories order by sort_order, name")).rows,
    items: (await c.query("select id, category_id, name, description, price_minor, image_url, available from menu_items where not archived order by sort_order, name")).rows,
  }));
  return json(data);
});

export const POST = handle(async (req) => {
  const s = await staff(true);
  const name = str((await body(req)).name, "Category name", 60);
  await s.db((c) => c.query("insert into categories (restaurant_id,name,sort_order) select current_restaurant_id(), $1, coalesce(max(sort_order),-1)+1 from categories", [name]));
  return json({ ok: true }, { status: 201 });
});
