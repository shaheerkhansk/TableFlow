import { ApiError, body, handle, json, staff, str, uuid } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };
export const PATCH = handle(async (req, { params }: Ctx) => {
  const s = await staff(true);
  const id = uuid((await params).id);
  const name = str((await body(req)).name, "Category name", 60);
  const n = await s.db(async (c) => (await c.query("update categories set name=$1 where id=$2", [name, id])).rowCount);
  if (!n) throw new ApiError(404, "Category not found.");
  return json({ ok: true });
});
export const DELETE = handle(async (_req, { params }: Ctx) => {
  const s = await staff(true);
  const id = uuid((await params).id);
  await s.db(async (c) => {
    if ((await c.query("select 1 from menu_items where category_id=$1 limit 1", [id])).rowCount)
      throw new ApiError(409, "This category has items, or past orders refer to them, so it can't be deleted.");
    if (!(await c.query("delete from categories where id=$1", [id])).rowCount) throw new ApiError(404, "Category not found.");
  });
  return json({ ok: true });
});
