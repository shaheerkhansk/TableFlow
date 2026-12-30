import { asGuest } from "@/lib/db";
import { ApiError, handle, uuid } from "@/lib/http";

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const id = uuid((await params).id);
  const row = await asGuest(async (c) => (await c.query("select * from public_image($1)", [id])).rows[0]);
  if (!row) throw new ApiError(404, "Not found.");
  return new Response(new Uint8Array(row.bytes), { headers: { "Content-Type": row.content_type, "Cache-Control": "public, max-age=31536000, immutable" } });
});
