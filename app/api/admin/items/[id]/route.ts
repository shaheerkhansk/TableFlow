import { ApiError, body, handle, json, staff, uuid } from "@/lib/http";
import { itemFields } from "@/lib/item";

type Ctx = { params: Promise<{ id: string }> };
export const PUT = handle(async (req, { params }: Ctx) => {
  const s = await staff(true);
  const id = uuid((await params).id);
  const f = itemFields(await body(req));
  const n = await s.db(async (c) => (await c.query("update menu_items set category_id=$1,name=$2,description=$3,price_minor=$4,image_url=$5,available=$6 where id=$7 and not archived", [...f, id])).rowCount);
  if (!n) throw new ApiError(404, "Item not found.");
  return json({ ok: true });
});
// Archived, not erased, so past orders stay intact.
export const DELETE = handle(async (_req, { params }: Ctx) => {
  const s = await staff(true);
  const id = uuid((await params).id);
  const n = await s.db(async (c) => (await c.query("update menu_items set archived=true where id=$1", [id])).rowCount);
  if (!n) throw new ApiError(404, "Item not found.");
  return json({ ok: true });
});
