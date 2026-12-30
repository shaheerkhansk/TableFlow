import { ApiError, body, handle, json, staff, uuid } from "@/lib/http";

const amount = (v: unknown) => {
  const n = Number(v ?? 0);
  if (!Number.isSafeInteger(n) || n < 0) throw new ApiError(400, "Enter a valid discount.");
  return n;
};

// ?table=ID&discount=N previews one bill; without it, lists tables that owe money and today's bills.
export const GET = handle(async (req) => {
  const s = await staff();
  const q = new URL(req.url).searchParams;
  const table = q.get("table");
  const data = await s.db(async (c) => {
    if (table) return (await c.query("select open_bill($1,$2) b", [uuid(table), amount(q.get("discount"))])).rows[0].b;
    const open = (await c.query(`select table_id, table_label, count(*)::int orders, count(*) filter (where status='pending')::int pending,
        coalesce(sum(total_minor) filter (where status<>'pending'),0)::bigint amount_minor
      from orders where bill_id is null and status<>'rejected' group by table_id, table_label order by length(table_label), table_label`)).rows;
    const bills = (await c.query(`select b.id, b.bill_number, b.table_label, b.total_minor, b.payment_method, b.paid_at, b.voided_at
      from bills b join restaurants r on r.id=b.restaurant_id
      where (b.paid_at at time zone r.timezone)::date = (now() at time zone r.timezone)::date order by b.paid_at desc`)).rows;
    return { open, bills };
  });
  return json(data, { headers: { "Cache-Control": "no-store" } });
});

export const POST = handle(async (req) => {
  const s = await staff();
  const b = await body(req);
  if (!["cash", "card", "online"].includes(b.method)) throw new ApiError(400, "Choose how the customer paid.");
  if (!Number.isSafeInteger(b.expectedTotalMinor)) throw new ApiError(400, "Invalid bill.");
  const id = await s.db(async (c) => (await c.query("select pay_bill($1,$2,$3,$4) id", [uuid(b.tableId), amount(b.discountMinor), b.method, b.expectedTotalMinor])).rows[0].id);
  return json({ id }, { status: 201 });
});
