"use client";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client";
import { money } from "@/lib/money";
import { themeProps } from "@/lib/theme";

const text: Record<string, string> = {
  pending: "Sent to the restaurant. Waiting for them to accept.", accepted: "Accepted. It will be prepared shortly.",
  preparing: "The kitchen is preparing your food.", ready: "Ready — it's on its way to your table.",
  served: "Served. Enjoy your meal.", rejected: "The restaurant couldn't accept this order. Please speak to a member of staff.",
};

export default function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [o, setO] = useState<any>();
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api(`/api/orders/${token}`).then((d) => { setO(d); setError(""); }).catch((e) => setError(e.status ? e.message : "Reconnecting…"));
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [token]);
  if (!o) return <main className="center"><p className={error ? "error" : "muted"}>{error || "Loading your order…"}</p></main>;
  const fmt = (n: number) => money(n, o.currency);
  return (
    <div {...themeProps(o.theme, o.brandColor)} className="page">
    <main className="wrap stack">
      <div className="card" style={{ textAlign: "center" }}>
        <p className="muted small">{o.restaurant} · {o.tableLabel}</p>
        <h1>Order placed</h1>
        <div className="big">#{o.orderNumber}</div>
        <p><span className={`pill ${o.status}`}>{o.status}</span>{o.paid && <span className="pill served" style={{ marginLeft: 6 }}>Paid</span>}</p>
        <p className="muted" aria-live="polite">{text[o.status]}</p>
        {error && <p className="error small">{error}</p>}
      </div>
      <div className="card stack">
        {o.items.map((i: any, n: number) => (
          <div key={n} className="row between"><div><b>{i.quantity} × {i.name}</b><div className="muted small">{fmt(i.unitPriceMinor)} each{i.note && ` · ${i.note}`}</div></div><span>{fmt(i.lineTotalMinor)}</span></div>
        ))}
        {o.note && <p className="muted small">Note: {o.note}</p>}
        {Number(o.taxMinor) > 0 && <><div className="row between line"><span>Subtotal</span><span>{fmt(o.subtotalMinor)}</span></div><div className="row between"><span>Tax</span><span>{fmt(o.taxMinor)}</span></div></>}
        <div className="row between line"><strong>Total</strong><strong>{fmt(o.totalMinor)}</strong></div>
      </div>
      <Link className="btn block" href={`/t/${o.menuToken}`}>Order more</Link>
    </main>
    </div>
  );
}
