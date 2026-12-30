import { handle, json, staff } from "@/lib/http";

// Live board: every open order, plus those finished today.
export const GET = handle(async () => {
  const s = await staff();
  const orders = await s.db(async (c) => (await c.query(`
    select o.id, o.order_number, o.table_label, o.status, o.currency, o.subtotal_minor, o.tax_minor, o.total_minor, o.note, o.whatsapp_status, o.created_at,
      (select json_agg(json_build_object('name',i.item_name,'quantity',i.quantity,'unitPriceMinor',i.unit_price_minor,'lineTotalMinor',i.line_total_minor,'note',i.note) order by i.item_name)
         from order_items i where i.order_id=o.id) items
    from orders o join restaurants r on r.id=o.restaurant_id
    where o.status not in ('served','rejected') or (o.updated_at at time zone r.timezone)::date = (now() at time zone r.timezone)::date
    order by o.created_at desc limit 300`)).rows);
  return json({ orders }, { headers: { "Cache-Control": "no-store" } });
});
