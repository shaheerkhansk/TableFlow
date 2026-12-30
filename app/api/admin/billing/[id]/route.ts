import { ApiError, handle, json, staff, uuid } from "@/lib/http";

type Ctx = { params: Promise<{ id: string }> };
export const GET = handle(async (_req, { params }: Ctx) => {
  const s = await staff();
  const id = uuid((await params).id);
  const bill = await s.db(async (c) => (await c.query("select * from bills where id=$1", [id])).rows[0]);
  if (!bill) throw new ApiError(404, "Bill not found.");
  return json(bill);
});
export const DELETE = handle(async (_req, { params }: Ctx) => {
  const s = await staff(true);
  const id = uuid((await params).id);
  await s.db((c) => c.query("select void_bill($1)", [id]));
  return json({ ok: true });
});
