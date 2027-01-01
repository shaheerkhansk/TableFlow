import { handle, json, staff } from "@/lib/http";

export const GET = handle(async () => {
  const s = await staff();
  const tables = await s.db(async (c) => (await c.query("select id, label, active, qr_token from dining_tables where not removed order by length(label), label")).rows);
  const fee = await s.db(async (c) => Number((await c.query("select table_fee_minor($1) f", [tables.length])).rows[0].f));
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return json({ tableFeeMinor: fee, tables: tables.map((t) => ({ id: t.id, label: t.label, active: t.active, url: `${base}/t/${t.qr_token}` })) });
});

