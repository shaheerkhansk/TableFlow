import { handle, json, staff } from "@/lib/http";

export const GET = handle(async () => {
  const s = await staff();
  const r = await s.db(async (c) => (await c.query("select name, currency, address, phone, logo_url from restaurants")).rows[0]);
  return json({ role: s.role, restaurant: r });
});
