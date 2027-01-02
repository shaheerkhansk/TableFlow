import { ApiError, body, handle, json, platform, str, uuid } from "@/lib/http";

const money = (v: unknown) => {
  if (!Number.isSafeInteger(v) || (v as number) < 0) throw new ApiError(400, "Enter a valid amount.");
  return v as number;
};

export const POST = handle(async (req, { params }: { params: Promise<{ id: string }> }) => {
  const s = await platform();
  const id = uuid((await params).id);
  const b = await body(req);
  await s.db(async (c) => {
    if (b.action === "hold" || b.action === "resume") {
      await c.query("select platform_set_hold($1,$2,$3)", [id, b.action === "hold", str(b.reason, "Reason", 200, false)]);
    } else if (b.action === "payment") {
      if (!Number.isInteger(b.months) || b.months < 1 || b.months > 24) throw new ApiError(400, "Months must be between 1 and 24.");
      if (!["cash", "bank", "online"].includes(b.method)) throw new ApiError(400, "Choose a payment method.");
      await c.query("select platform_record_payment($1,$2,$3,$4,$5)", [id, b.months, money(b.amountMinor), b.method, str(b.note, "Note", 200, false)]);
    } else if (b.action === "billing") {
      const date = b.paidUntil || null;
      if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date)))) throw new ApiError(400, "Invalid date.");
      await c.query("select platform_set_billing($1,$2,$3)", [id, money(b.feeMinor), date]);
    } else if (b.action === "tables") {
      if (!Number.isInteger(b.count) || b.count < 0 || b.count > 100) throw new ApiError(400, "Tables must be between 0 and 100.");
      await c.query("select platform_set_tables($1,$2)", [id, b.count]);
    } else if (b.action === "newcode") {
      await c.query("select platform_new_code($1,$2)", [id, uuid(b.tableId)]);
    } else throw new ApiError(400, "Unknown action.");
  });
  return json({ ok: true });
});

export const GET = handle(async (_req, { params }: { params: Promise<{ id: string }> }) => {
  const s = await platform();
  const id = uuid((await params).id);
  const tables = await s.db(async (c) => (await c.query("select platform_tables($1) t", [id])).rows[0].t as { id: string; label: string; active: boolean; token: string }[]);
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  return json({ tables: tables.map((t) => ({ id: t.id, label: t.label, active: t.active, url: `${base}/t/${t.token}` })) }, { headers: { "Cache-Control": "no-store" } });
});
