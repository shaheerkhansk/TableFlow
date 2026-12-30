import { body, handle, json, staff } from "@/lib/http";
import { itemFields } from "@/lib/item";

export const POST = handle(async (req) => {
  const s = await staff(true);
  const f = itemFields(await body(req));
  await s.db((c) => c.query("insert into menu_items (restaurant_id,category_id,name,description,price_minor,image_url,available) values (current_restaurant_id(),$1,$2,$3,$4,$5,$6)", f));
  return json({ ok: true }, { status: 201 });
});
