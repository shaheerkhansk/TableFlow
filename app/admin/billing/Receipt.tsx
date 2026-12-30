import { money } from "@/lib/money";

export type ReceiptData = {
  restaurant: { name: string; address?: string; phone?: string; logo_url?: string | null };
  tableLabel: string; currency: string; items: { name: string; quantity: number | string; unitPriceMinor: number; lineTotalMinor: number | string }[];
  subtotalMinor: number | string; discountMinor: number | string; serviceMinor: number | string; taxMinor: number | string; totalMinor: number | string;
  billNumber?: number; method?: string; paidAt?: string; voided?: boolean;
};

/** Sized for 80 mm thermal paper; also prints fine on A4. */
export default function Receipt({ r }: { r: ReceiptData }) {
  const fmt = (n: number | string) => money(n, r.currency);
  const row = (label: string, value: string, cls = "") => <div className={`rrow ${cls}`}><span>{label}</span><span>{value}</span></div>;
  return (
    <div className="receipt">
      <div className="rhead">
        {r.restaurant.logo_url && <img src={r.restaurant.logo_url} alt="" />}
        <strong>{r.restaurant.name}</strong>
        {r.restaurant.address && <div>{r.restaurant.address}</div>}
        {r.restaurant.phone && <div>{r.restaurant.phone}</div>}
      </div>
      <div className="rsep" />
      {row(r.billNumber ? `Bill #${r.billNumber}` : "Bill (not paid)", r.tableLabel)}
      <div>{new Date(r.paidAt ?? Date.now()).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" })}</div>
      <div className="rsep" />
      {r.items.map((i, n) => <div key={n}>{row(`${i.quantity} × ${i.name}`, fmt(i.lineTotalMinor))}<div className="rsmall">{fmt(i.unitPriceMinor)} each</div></div>)}
      <div className="rsep" />
      {row("Subtotal", fmt(r.subtotalMinor))}
      {Number(r.discountMinor) > 0 && row("Discount", `− ${fmt(r.discountMinor)}`)}
      {Number(r.serviceMinor) > 0 && row("Service charge", fmt(r.serviceMinor))}
      {Number(r.taxMinor) > 0 && row("Tax", fmt(r.taxMinor))}
      {row("Total", fmt(r.totalMinor), "rtotal")}
      {r.method && row("Paid by", r.method === "online" ? "Online transfer" : r.method === "card" ? "Card" : "Cash")}
      {r.voided && <div className="rhead"><strong>VOIDED</strong></div>}
      <div className="rsep" />
      <div className="rhead">Thank you. Please visit again.</div>
    </div>
  );
}
