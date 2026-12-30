"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { money } from "@/lib/money";

export default function Reports() {
  const [date, setDate] = useState("");
  const [data, setData] = useState<any>();
  const [error, setError] = useState("");
  useEffect(() => { api(`/api/admin/reports${date ? `?date=${date}` : ""}`).then((d) => { setData(d); setError(""); }).catch((e) => setError(e.message)); }, [date]);
  if (!data) return <main className="wrap"><p className={error ? "error" : "muted"}>{error || "Loading…"}</p></main>;
  const fmt = (n: number) => money(n, data.currency);
  const served = data.orders.filter((o: any) => o.status === "served");
  const sales = served.reduce((n: number, o: any) => n + Number(o.total_minor), 0);
  const open = data.orders.filter((o: any) => !["served", "rejected"].includes(o.status)).length;
  return (
    <main className="wrap">
      <h1>Daily report</h1>
      <div className="row"><input type="date" aria-label="Report date" value={date || data.date} onChange={(e) => setDate(e.target.value)} /><a className="btn" href={`/api/admin/reports?format=csv&date=${data.date}`}>Download CSV</a></div>
      {error && <p className="error">{error}</p>}
      <div className="stats" style={{ marginTop: 12 }}>
        <div className="card stat"><span className="muted small">Sales (served)</span><b>{fmt(sales)}</b></div>
        <div className="card stat"><span className="muted small">Orders</span><b>{data.orders.length}</b></div>
        <div className="card stat"><span className="muted small">Average served</span><b>{fmt(served.length ? Math.round(sales / served.length) : 0)}</b></div>
        <div className="card stat"><span className="muted small">Open / rejected</span><b>{open} / {data.orders.length - served.length - open}</b></div>
      </div>
      <h2>Top items</h2>
      <div className="card stack">{data.top.length ? data.top.map((i: any) => <div key={i.item_name} className="row between"><span>{i.quantity} × {i.item_name}</span><span>{fmt(i.amount_minor)}</span></div>) : <span className="muted">No served orders on this day.</span>}</div>
      <h2>Orders</h2>
      <div className="card scroll">
        {data.orders.length ? <table><thead><tr><th>Order</th><th>Time</th><th>Table</th><th>Status</th><th>Total</th></tr></thead><tbody>
          {data.orders.map((o: any) => <tr key={o.order_number}><td>#{o.order_number}</td><td>{o.time}</td><td>{o.table_label}</td><td><span className={`pill ${o.status}`}>{o.status}</span></td><td>{fmt(o.total_minor)}</td></tr>)}
        </tbody></table> : <span className="muted">No orders on this day.</span>}
      </div>
    </main>
  );
}
