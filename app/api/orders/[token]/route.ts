import { asGuest } from "@/lib/db";
import { ApiError, handle, json } from "@/lib/http";

export const GET = handle(async (_req, { params }: { params: Promise<{ token: string }> }) => {
  const { token } = await params;
  const order = await asGuest(async (c) => (await c.query("select guest_order($1) o", [token])).rows[0].o);
  if (!order) throw new ApiError(404, "Order not found.");
  return json(order, { headers: { "Cache-Control": "no-store" } });
});
