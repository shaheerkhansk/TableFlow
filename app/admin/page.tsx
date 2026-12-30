"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { money } from "@/lib/money";

const next: Record<string, [string, string]> = { accepted: ["preparing", "Start preparing"], preparing: ["ready", "Mark ready"], ready: ["served", "Mark served"] };
const filters = ["open", "pending", "accepted", "preparing", "ready", "served", "rejected"];

export default function Orders() {
  const [orders, setOrders] = useState<any[]>();
  const [filter, setFilter] = useState("open");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [sound, setSound] = useState(false);
  const [updated, setUpdated] = useState("");
  const seen = useRef<Set<string> | null>(null);
  const audio = useRef<AudioContext | null>(null);

  const load = useCallback(async () => {
    try {
      const { orders } = await api("/api/admin/orders");
      const fresh = orders.filter((o: any) => o.status === "pending" && seen.current && !seen.current.has(o.id));
      if (fresh.length && audio.current) {
        const o = audio.current.createOscillator(); o.connect(audio.current.destination); o.frequency.value = 880; o.start(); o.stop(audio.current.currentTime + 0.3);
      }
      seen.current = new Set(orders.map((o: any) => o.id));
      const pending = orders.filter((o: any) => o.status === "pending").length;
      document.title = pending ? `(${pending}) New orders · TableFlow` : "TableFlow";
      setOrders(orders); setUpdated(new Date().toLocaleTimeString()); setError("");
    } catch (e: any) { setError(e.status ? e.message : "Offline — retrying. New orders are not showing."); }
  }, []);
  useEffect(() => { load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);

  async function set(id: string, status: string) {
    if (status === "rejected" && !confirm("Reject this order?")) return;
    setBusy(id);
    try { await api(`/api/admin/orders/${id}`, "PATCH", { status }); await load(); }
    catch (e: any) { await load(); setError(e.message); }
    setBusy("");
  }

  const match = (o: any, f: string) => (f === "open" ? !["served", "rejected"].includes(o.status) : o.status === f);
  const shown = orders?.filter((o) => match(o, filter)) ?? [];
  return (
    <main className="wrap wide">
      <div className="row between wrapx">
        <div><h1>Live orders</h1><span className="muted small">{updated ? `Updated ${updated}` : "Loading…"}</span></div>
        <button className="btn" onClick={() => { if (sound) { audio.current?.close(); audio.current = null; } else audio.current = new AudioContext(); setSound(!sound); }}>{sound ? "Sound on" : "Turn sound on"}</button>
      </div>
      <div className="tabs">{filters.map((f) => <button key={f} className={`btn ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)} style={{ textTransform: "capitalize" }}>{f} {orders?.filter((o) => match(o, f)).length ?? ""}</button>)}</div>
      {error && <p className="card error" role="alert">{error}</p>}
      {orders && !shown.length && <p className="card muted">No {filter} orders.</p>}
      <div className="grid">
        {shown.map((o) => (
          <article key={o.id} className="card stack" data-order={o.order_number}>
            <div className="row between"><h2 style={{ margin: 0 }}>{o.table_label}</h2><span className={`pill ${o.status}`}>{o.status}</span></div>
            <span className="muted small">#{o.order_number} · {new Date(o.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}{o.whatsapp_status !== "not_configured" && ` · WhatsApp ${o.whatsapp_status}`}</span>
            {o.items.map((i: any, n: number) => (
              <div key={n} className="row between line">
                <div><b>{i.quantity} × {i.name}</b><div className="muted small">{money(i.unitPriceMinor, o.currency)} each</div>{i.note && <div className="small error">“{i.note}”</div>}</div>
                <span>{money(i.lineTotalMinor, o.currency)}</span>
              </div>
            ))}
            {o.note && <p className="small error">Order note: {o.note}</p>}
            {Number(o.tax_minor) > 0 && <div className="row between small muted"><span>Includes tax</span><span>{money(o.tax_minor, o.currency)}</span></div>}
            <div className="row between line"><strong>Total</strong><strong>{money(o.total_minor, o.currency)}</strong></div>
            {o.status === "pending" && <div className="row">
              <button className="btn danger grow" disabled={busy === o.id} onClick={() => set(o.id, "rejected")}>Reject</button>
              <button className="btn primary grow" disabled={busy === o.id} onClick={() => set(o.id, "accepted")}>Accept</button>
            </div>}
            {next[o.status] && <button className="btn primary block" disabled={busy === o.id} onClick={() => set(o.id, next[o.status][0])}>{next[o.status][1]}</button>}
          </article>
        ))}
      </div>
    </main>
  );
}
