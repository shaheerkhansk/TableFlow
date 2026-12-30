import { ApiError, body, handle, json, staff, str, uuid } from "@/lib/http";

export const PATCH = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const s = await staff(true);
  const id = uuid((await params).id);
  const b = await body(req);
  const n = await s.db(async (c) => {
    if (b.action === "rename") return (await c.query("update dining_tables set label=$1 where id=$2", [str(b.label, "Table name", 30), id])).rowCount;
    if (b.action === "toggle") return (await c.query("update dining_tables set active = not active where id=$1", [id])).rowCount;
    if (b.action === "regenerate") return (await c.query("update dining_tables set qr_token=replace(gen_random_uuid()::text,'-','') where id=$1", [id])).rowCount;
    throw new ApiError(400, "Unknown action.");
  });
  if (!n) throw new ApiError(404, "Table not found.");
  return json({ ok: true });
});
