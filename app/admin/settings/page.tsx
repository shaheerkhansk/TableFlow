"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

export default function Settings() {
  const [d, setD] = useState<any>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  useEffect(() => { api("/api/admin/settings").then(setD).catch((e) => setMsg({ ok: false, text: e.message })); }, []);
  if (!d) return <main className="wrap"><p className={msg ? "error" : "muted"}>{msg?.text || "Loading…"}</p></main>;
  const r = d.restaurant;
  const set = (patch: object) => { setMsg(undefined); setD({ ...d, restaurant: { ...r, ...patch } }); };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/admin/settings", "PUT", { name: r.name, taxBps: Math.round(Number(r.taxText ?? r.tax_bps / 100) * 100), acceptingOrders: r.accepting_orders, whatsappTo: r.whatsapp_to ?? "" });
      setMsg({ ok: true, text: "Saved." });
    } catch (err: any) { setMsg({ ok: false, text: err.message }); }
  }
  return (
    <main className="wrap">
      <h1>Settings</h1>
      <form className="card stack" onSubmit={save}>
        <label>Restaurant name<input required maxLength={100} value={r.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Tax added to orders (%)<input type="number" min="0" max="50" step="0.01" value={r.taxText ?? r.tax_bps / 100} onChange={(e) => set({ taxText: e.target.value })} /></label>
        <label>WhatsApp number for order alerts<input inputMode="tel" placeholder="923001234567" value={r.whatsapp_to ?? ""} onChange={(e) => set({ whatsapp_to: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={r.accepting_orders} onChange={(e) => set({ accepting_orders: e.target.checked })} /> Accept online orders</label>
        {msg && <p className={msg.ok ? "" : "error"} role="status">{msg.text}</p>}
        <button className="btn primary">Save</button>
      </form>
      <h2>WhatsApp</h2>
      <p className="card">{d.whatsappConfigured ? "Server credentials are set. New orders send your approved template; each order shows the status Meta reports." : "Not connected. No WhatsApp messages are sent. Orders arrive on the live Orders screen."}</p>
      <h2>Subscription</h2>
      <div className="card">
        <div className="row between"><span>Plan</span><b style={{ textTransform: "capitalize" }}>{d.subscription.plan}</b></div>
        <div className="row between"><span>Status</span><b style={{ textTransform: "capitalize" }}>{d.subscription.status.replace("_", " ")}</b></div>
        <div className="row between"><span>Current period ends</span><b>{new Date(d.subscription.current_period_end).toLocaleDateString()}</b></div>
      </div>
      <p className="muted small">Currency {r.currency} · Language English</p>
    </main>
  );
}
