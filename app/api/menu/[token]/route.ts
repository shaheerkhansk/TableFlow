import { asGuest } from "@/lib/db";
import { ApiError, handle, json } from "@/lib/http";

export const GET = handle(async (_req, { params }: { params: Promise<{ token: string }> }) => {
  const { token } = await params;
  const menu = await asGuest(async (c) => (await c.query("select guest_menu($1) m", [token])).rows[0].m);
  if (!menu) throw new ApiError(404, "This table's QR code is no longer valid. Please ask a member of staff.");
  return json(menu, { headers: { "Cache-Control": "no-store" } });
});
