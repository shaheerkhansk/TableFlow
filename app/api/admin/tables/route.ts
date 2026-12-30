import { body, handle, json, staff, str } from "@/lib/http";

export const GET = handle(async () => {
  const s = await staff();
  const tables = await s.db(async (c) => (await c.query("select id, label, active, qr_token from dining_tables order by length(label), label")).rows);
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return json({ tables: tables.map((t) => ({ id: t.id, label: t.label, active: t.active, url: `${base}/t/${t.qr_token}` })) });
});

export const POST = handle(async (req) => {
  const s = await staff(true);
  const label = str((await body(req)).label, "Table name", 30);
  await s.db((c) => c.query("insert into dining_tables (restaurant_id,label) values (current_restaurant_id(),$1)", [label]));
  return json({ ok: true }, { status: 201 });
});
