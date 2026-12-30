import { ApiError, handle, json, staff } from "@/lib/http";

export const GET = handle(async (req) => {
  const s = await staff(true);
  const q = new URL(req.url).searchParams;
  const date = q.get("date");
  if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date)) throw new ApiError(400, "Invalid date.");
  const data = await s.db(async (c) => {
    const day = (await c.query("select coalesce($1::date, (now() at time zone timezone)::date)::text d, currency from restaurants", [date])).rows[0];
    const orders = (await c.query(`select o.order_number, o.table_label, o.status, o.subtotal_minor, o.tax_minor, o.total_minor,
        to_char(o.created_at at time zone r.timezone,'HH24:MI') as time
      from orders o join restaurants r on r.id=o.restaurant_id where (o.created_at at time zone r.timezone)::date=$1::date order by o.created_at`, [day.d])).rows;
    const top = (await c.query(`select i.item_name, sum(i.quantity)::int quantity, sum(i.line_total_minor)::bigint amount_minor
      from order_items i join orders o on o.id=i.order_id join restaurants r on r.id=o.restaurant_id
      where (o.created_at at time zone r.timezone)::date=$1::date and o.status='served' group by 1 order by 2 desc, 1 limit 10`, [day.d])).rows;
    const paid = (await c.query(`select b.payment_method method, count(*)::int bills, sum(b.total_minor)::bigint amount_minor, sum(b.discount_minor)::bigint discount_minor
      from bills b join restaurants r on r.id=b.restaurant_id
      where b.voided_at is null and (b.paid_at at time zone r.timezone)::date=$1::date group by 1 order by 1`, [day.d])).rows;
    return { date: day.d, currency: day.currency, orders, top, paid };
  });
  if (q.get("format") === "csv") {
    const rows = [["Order", "Time", "Table", "Status", "Subtotal", "Tax", "Total"], ...data.orders.map((o) =>
      [o.order_number, o.time, o.table_label, o.status, o.subtotal_minor / 100, o.tax_minor / 100, o.total_minor / 100])];
    // Prefix formula characters so a table name can't execute in a spreadsheet.
    const cell = (v: unknown) => `"${String(v).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    return new Response(rows.map((r) => r.map(cell).join(",")).join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${data.date}.csv"` } });
  }
  return json(data);
});
