"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { money } from "@/lib/money";
import Receipt, { type ReceiptData } from "./Receipt";

export default function Billing() {
  const [me, setMe] = useState<any>();
  const [list, setList] = useState<{ open: any[]; bills: any[] }>();
  const [table, setTable] = useState("");
  const [discount, setDiscount] = useState("");
  const [bill, setBill] = useState<any>();
  const [receipt, setReceipt] = useState<any>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const discountMinor = Math.max(0, Math.round(Number(discount || 0) * 100));

  const load = useCallback(() => api("/api/admin/billing").then(setList).catch((e) => setError(e.message)), []);
  const preview = useCallback(async () => {
    if (!table) return;
    try { setBill(await api(`/api/admin/billing?table=${table}&discount=${discountMinor}`)); setError(""); }
    catch (e: any) { setError(e.message); }
  }, [table, discountMinor]);
  useEffect(() => { api("/api/admin/me").then(setMe).catch(() => {}); load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => { preview(); }, [preview, list]);

  const close = () => { setTable(""); setBill(undefined); setReceipt(undefined); setDiscount(""); setError(""); };
  async function pay(method: string) {
    if (!confirm(`Mark ${money(bill.totalMinor, bill.currency)} as paid by ${method}?`)) return;
    setBusy(true); setError("");
    try {
      const { id } = await api("/api/admin/billing", "POST", { tableId: table, discountMinor, method, expectedTotalMinor: bill.totalMinor });
      setTable(""); setBill(undefined); setDiscount("");
      setReceipt(await api(`/api/admin/billing/${id}`)); await load();
    } catch (e: any) { setError(e.message); await preview(); }
    setBusy(false);
  }
  async function open(id: string) { setError(""); try { setReceipt(await api(`/api/admin/billing/${id}`)); } catch (e: any) { setError(e.message); } }
  async function voidBill(id: string) {
    if (!confirm("Void this bill? Its orders will be open for billing again.")) return;
    try { await api(`/api/admin/billing/${id}`, "DELETE"); close(); await load(); } catch (e: any) { setError(e.message); }
  }

  const data: ReceiptData | undefined = !me ? undefined : receipt ? {
    restaurant: me.restaurant, tableLabel: receipt.table_label, currency: receipt.currency, items: receipt.items,
    subtotalMinor: receipt.subtotal_minor, discountMinor: receipt.discount_minor, serviceMinor: receipt.service_minor, taxMinor: receipt.tax_minor,
    totalMinor: receipt.total_minor, billNumber: receipt.bill_number, method: receipt.payment_method, paidAt: receipt.paid_at, voided: !!receipt.voided_at,
  } : bill?.orders.length ? { restaurant: me.restaurant, ...bill } : undefined;
  const canManage = me && me.role !== "staff";

  return (
    <main className="wrap wide">
      <h1 className="noprint">Billing</h1>
      {error && <p className="card error noprint" role="alert">{error}</p>}
      <div className="split">
        <div className="noprint">
          <h2>Tables to bill</h2>
          {!list && <p className="muted">Loading…</p>}
          {list && !list.open.length && <p className="card muted">Nothing to bill right now.</p>}
          <div className="stack">
            {list?.open.map((t) => (
              <button key={t.table_id} className={`card row between pick ${table === t.table_id ? "on" : ""}`} data-bill-table={t.table_label}
                onClick={() => { setReceipt(undefined); setBill(undefined); setDiscount(""); setTable(t.table_id); }}>
                <span><b>{t.table_label}</b><br /><span className="muted small">{t.orders} order{t.orders > 1 && "s"}{t.pending > 0 && ` · ${t.pending} pending`}</span></span>
                <b>{money(t.amount_minor)}</b>
              </button>
            ))}
          </div>
          <h2>Today&apos;s bills</h2>
          <div className="card stack">
            {!list?.bills.length && <span className="muted">No bills yet today.</span>}
            {list?.bills.map((b) => (
              <div key={b.id} className="row between" data-bill={b.bill_number}>
                <span className={b.voided_at ? "muted" : ""}>#{b.bill_number} · {b.table_label} · {money(b.total_minor)} · {b.voided_at ? "voided" : b.payment_method}</span>
                <button className="btn" onClick={() => { setTable(""); setBill(undefined); open(b.id); }}>View</button>
              </div>
            ))}
          </div>
        </div>
        <div>
          {!data && <p className="card muted noprint">Choose a table to see its bill.</p>}
          {table && bill && !bill.orders.length && <p className="card muted noprint">Accept this table&apos;s pending order on the Orders screen first.</p>}
          {data && <>
            <Receipt r={data} />
            <div className="stack noprint" style={{ marginTop: 12 }}>
              {table && bill?.pending > 0 && <p className="card error">This table has a pending order. Accept or reject it before taking payment.</p>}
              {table && canManage && <label>Discount (Rs)<input type="number" min="0" step="1" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>}
              <button className="btn block" onClick={() => window.print()}>Print {receipt ? "receipt" : "bill"}</button>
              {table && <div className="row">{[["cash", "Paid cash"], ["card", "Paid card"], ["online", "Paid online"]].map(([m, label]) => (
                <button key={m} className="btn primary grow" disabled={busy || bill.pending > 0} onClick={() => pay(m)}>{label}</button>
              ))}</div>}
              {receipt && !receipt.voided_at && canManage && <button className="btn danger block" onClick={() => voidBill(receipt.id)}>Void this bill</button>}
              <button className="btn block" onClick={close}>Close</button>
            </div>
          </>}
        </div>
      </div>
    </main>
  );
}
