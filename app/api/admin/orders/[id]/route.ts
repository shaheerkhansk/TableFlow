import { ApiError, body, handle, json, staff, uuid } from "@/lib/http";

export const PATCH = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const s = await staff();
  const id = uuid((await params).id);
  const { status } = await body(req);
  if (!["accepted", "rejected", "preparing", "ready", "served"].includes(status)) throw new ApiError(400, "Unknown status.");
  // Row level security hides other restaurants' orders, so they look like they don't exist.
  const n = await s.db(async (c) => (await c.query("update orders set status=$1 where id=$2", [status, id])).rowCount);
  if (!n) throw new ApiError(404, "Order not found.");
  return json({ ok: true });
});
