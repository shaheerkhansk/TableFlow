"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { uploadPicture } from "@/lib/upload";
import { themeProps } from "@/lib/theme";

const themes = [["classic", "Classic", "Light and clean"], ["dark", "Dark", "Evening, fine dining"], ["cafe", "Café", "Warm cream, serif headings"]];
const colors = ["#0071e3", "#c2410c", "#b91c1c", "#15803d", "#7c3aed", "#b7791f", "#111111"];

export default function Settings() {
  const [d, setD] = useState<any>();
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  useEffect(() => { api("/api/admin/settings").then(setD).catch((e) => setMsg({ ok: false, text: e.message })); }, []);
  if (!d) return <main className="wrap"><p className={msg ? "error" : "muted"}>{msg?.text || "Loading…"}</p></main>;
  const r = d.restaurant;
  const set = (patch: object) => { setMsg(undefined); setD((old: any) => ({ ...old, restaurant: { ...old.restaurant, ...patch } })); };
  const percent = (text: string | undefined, bps: number) => text ?? bps / 100;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("/api/admin/settings", "PUT", {
        name: r.name, taxBps: Math.round(Number(percent(r.taxText, r.tax_bps)) * 100), serviceBps: Math.round(Number(percent(r.serviceText, r.service_charge_bps)) * 100),
        acceptingOrders: r.accepting_orders, whatsappTo: r.whatsapp_to ?? "", theme: r.theme, brandColor: r.brand_color,
        logoUrl: r.logo_url ?? "", coverUrl: r.cover_url ?? "", address: r.address, phone: r.phone,
      });
      setMsg({ ok: true, text: "Saved." });
      dispatchEvent(new Event("tf-account"));
    } catch (err: any) { setMsg({ ok: false, text: err.message }); }
  }
  async function upload(field: "logo_url" | "cover_url", file?: File) {
    if (!file) return;
    setBusy(true); setMsg(undefined);
    try { set({ [field]: await uploadPicture(file, field === "logo_url" ? 400 : 1200) }); }
    catch (e: any) { setMsg({ ok: false, text: e.message }); }
    setBusy(false);
  }
  const picture = (field: "logo_url" | "cover_url", label: string) => (
    <div className="stack">
      <label>{label}<input type="file" accept="image/*" onChange={(e) => upload(field, e.target.files?.[0])} /></label>
      {r[field] && <div className="row"><img className="thumb sm" src={r[field]} alt="" /><button type="button" className="btn" onClick={() => set({ [field]: null })}>Remove</button></div>}
    </div>
  );
  return (
    <main className="wrap">
      <h1>Settings</h1>
      <form className="stack" onSubmit={save}>
        <h2>Menu look</h2>
        <div className="card stack">
          <div className="row wrapx">{themes.map(([id, name, hint]) => (
            <button type="button" key={id} className={`themecard grow ${r.theme === id ? "on" : ""}`} data-theme={id} aria-pressed={r.theme === id} onClick={() => set({ theme: id })}><b>{name}</b><span>{hint}</span></button>
          ))}</div>
          <div className="row wrapx">
            {colors.map((c) => <button type="button" key={c} className={`swatch ${r.brand_color === c ? "on" : ""}`} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => set({ brand_color: c })} />)}
            <input className="color" type="color" aria-label="Custom brand color" value={r.brand_color} onChange={(e) => set({ brand_color: e.target.value })} />
          </div>
          {picture("logo_url", "Logo")}
          {picture("cover_url", "Cover photo")}
          <div {...themeProps(r.theme, r.brand_color)} className="preview">
            <div className="hero" style={r.cover_url ? { backgroundImage: `url("${r.cover_url}")` } : undefined}>{r.logo_url && <img src={r.logo_url} alt="" />}<h3>{r.name}</h3></div>
            <div className="row between" style={{ padding: 12 }}><span>Sample dish · Rs 500</span><span className="btn primary">Add</span></div>
          </div>
        </div>
        <h2>Restaurant and billing</h2>
        <div className="card stack">
          <label>Restaurant name<input required maxLength={100} value={r.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label>Address (printed on bills)<input maxLength={200} value={r.address} onChange={(e) => set({ address: e.target.value })} /></label>
          <label>Phone (printed on bills)<input maxLength={30} inputMode="tel" value={r.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
          <label>Tax added to orders (%)<input type="number" min="0" max="50" step="0.01" value={percent(r.taxText, r.tax_bps)} onChange={(e) => set({ taxText: e.target.value })} /></label>
          <label>Service charge on bills (%)<input type="number" min="0" max="30" step="0.01" value={percent(r.serviceText, r.service_charge_bps)} onChange={(e) => set({ serviceText: e.target.value })} /></label>
          <label>WhatsApp number for order alerts<input inputMode="tel" placeholder="923001234567" value={r.whatsapp_to ?? ""} onChange={(e) => set({ whatsapp_to: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={r.accepting_orders} onChange={(e) => set({ accepting_orders: e.target.checked })} /> Accept online orders</label>
        </div>
        {msg && <p className={msg.ok ? "" : "error"} role="status">{msg.text}</p>}
        <button className="btn primary" disabled={busy}>{busy ? "Uploading…" : "Save"}</button>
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
