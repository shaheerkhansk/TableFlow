"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { money } from "@/lib/money";

const label: Record<string, [string, string]> = { ok: ["ready", "Active"], due: ["pending", "Payment due"], hold: ["rejected", "On hold"] };
const day = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
const paisa = (v: FormDataEntryValue | null) => Math.round(Number(v || 0) * 100);

export default function SuperAdmin() {
  const [data, setData] = useState<any>();
  const [account, setAccount] = useState<any>();
  const [open, setOpen] = useState<{ id: string; panel: "payment" | "billing" | "tables" }>();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);
  const [tables, setTables] = useState<{ id: string; list: any[] }>();
  const load = useCallback(() => api("/api/super").then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); api("/api/account").then(setAccount).catch(() => {}); }, [load]);

  async function run(fn: () => Promise<unknown>, message: string) {
    setBusy(true); setError(""); setDone("");
    try { await fn(); await load(); setDone(message); return true; }
    catch (e: any) { setError(e.message); return false; }
    finally { setBusy(false); }
  }
  const loadTables = (id: string) => api(`/api/super/${id}`).then((d) => setTables({ id, list: d.tables })).catch((e) => setError(e.message));
  const act = (id: string, payload: object, message: string) => run(() => api(`/api/super/${id}`, "POST", payload), message);
  const count = (a: string) => data?.restaurants.filter((r: any) => r.access === a).length ?? 0;

  return (
    <div className="sys">
      <nav className="top">
        <a className="on" href="/super">Super Admin</a>
        {account?.restaurant && <a href="/admin">My restaurant</a>}
        <button style={{ marginLeft: "auto" }} onClick={async () => { await api("/api/auth/logout", "POST", {}); location.href = "/admin/login"; }}>Sign out</button>
      </nav>
      <main className="wrap wide">
        <h1>All restaurants</h1>
        {error && <p className="card error" role="alert">{error}</p>}
        {done && <p className="card" role="status">{done}</p>}
        {!data ? !error && <p className="muted">Loading…</p> : <>
          <div className="stats">
            <div className="card stat"><span className="muted small">Restaurants</span><b>{data.restaurants.length}</b></div>
            <div className="card stat"><span className="muted small">Payment due</span><b>{count("due")}</b></div>
            <div className="card stat"><span className="muted small">On hold</span><b>{count("hold")}</b></div>
            <div className="card stat"><span className="muted small">Received this month</span><b data-testid="received">{money(data.receivedThisMonthMinor)}</b></div>
          </div>
          <div className="grid" style={{ marginTop: 16 }}>
            {data.restaurants.map((r: any) => (
              <article key={r.id} className="card stack" data-restaurant={r.name}>
                <div className="row between"><h2 style={{ margin: 0 }}>{r.name}</h2><span className={`pill ${label[r.access][0]}`}>{label[r.access][1]}</span></div>
                <span className="muted small">{r.owner ?? "No owner login"} · {r.tables} tables · {r.orders30d} orders in 30 days</span>
                <div className="row between"><span>Monthly fee</span><b>{money(r.monthlyFeeMinor)}</b></div>
                {r.tableFeeMinor > 0 && <div className="row between"><span>Extra tables ({r.tables - 6} × Rs 800)</span><b>{money(r.tableFeeMinor)}</b></div>}
                <div className="row between"><span>Total per month</span><b data-testid="total">{money(r.monthlyFeeMinor + r.tableFeeMinor)}</b></div>
                <div className="row between"><span>Paid until</span><b>{day(r.paidUntil)}</b></div>
                {r.onHold && r.holdReason && <p className="small error">Reason: {r.holdReason}</p>}
                <div className="btns">
                  <button className="btn primary grow" onClick={() => setOpen(open?.id === r.id && open?.panel === "payment" ? undefined : { id: r.id, panel: "payment" })}>Record payment</button>
                  <button className="btn grow" onClick={() => setOpen(open?.id === r.id && open?.panel === "billing" ? undefined : { id: r.id, panel: "billing" })}>Fee and date</button>
                  <button className="btn grow" onClick={() => { const show = !(open?.id === r.id && open?.panel === "tables"); setOpen(show ? { id: r.id, panel: "tables" } : undefined); if (show) loadTables(r.id); }}>Add Tables</button>
                  {r.onHold
                    ? <button className="btn grow" disabled={busy} onClick={() => act(r.id, { action: "resume" }, `${r.name}: hold removed.`)}>Resume</button>
                    : <button className="btn danger grow" disabled={busy} onClick={() => { const reason = prompt(`Put ${r.name} on hold? Orders and their admin panel stop at once.\nReason:`, "Monthly payment pending"); if (reason !== null) act(r.id, { action: "hold", reason }, `${r.name} is on hold.`); }}>Hold</button>}
                </div>
                {open?.id === r.id && open?.panel === "payment" && (
                  <form className="stack line" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget);
                    if (await act(r.id, { action: "payment", months: Number(f.get("months")), amountMinor: paisa(f.get("amount")), method: f.get("method"), note: f.get("note") }, `Payment saved for ${r.name}.`)) setOpen(undefined); }}>
                    <label>Months<input name="months" type="number" min="1" max="24" defaultValue="1" required
                      onChange={(e) => { (e.currentTarget.form!.elements.namedItem("amount") as HTMLInputElement).value = String(Number(e.currentTarget.value) * (r.monthlyFeeMinor + r.tableFeeMinor) / 100); }} /></label>
                    <label>Amount received (Rs)<input name="amount" type="number" min="0" step="0.01" defaultValue={(r.monthlyFeeMinor + r.tableFeeMinor) / 100} required /></label>
                    <label>Method<select name="method"><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="online">Online</option></select></label>
                    <label>Note<input name="note" maxLength={200} /></label>
                    <button className="btn primary" disabled={busy}>Save payment</button>
                  </form>
                )}
                {open?.id === r.id && open?.panel === "billing" && (
                  <form className="stack line" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget);
                    if (await act(r.id, { action: "billing", feeMinor: paisa(f.get("fee")), paidUntil: f.get("until") }, `Saved for ${r.name}.`)) setOpen(undefined); }}>
                    <label>Base monthly fee (Rs)<input name="fee" type="number" min="0" step="0.01" defaultValue={r.monthlyFeeMinor / 100} required /></label>
                    <label>Change paid-until date (optional)<input name="until" type="date" /></label>
                    <button className="btn primary" disabled={busy}>Save</button>
                  </form>
                )}
                {open?.id === r.id && open?.panel === "tables" && (
                  <div className="stack line">
                    <form className="stack" onSubmit={async (e) => { e.preventDefault(); const count = Number(new FormData(e.currentTarget).get("count"));
                      if (await act(r.id, { action: "tables", count }, `${r.name} now has ${count} tables.`)) await loadTables(r.id); }}>
                      <label>Total tables<input name="count" type="number" min="0" max="100" defaultValue={r.tables} required /></label>
                      <span className="small muted">First 6 free, then Rs 800 per table each month.</span>
                      <button className="btn primary" disabled={busy}>Save tables</button>
                    </form>
                    {tables?.id === r.id && tables?.list.map((t) => (
                      <div key={t.id} className="row between small line" data-qr={t.label}>
                        <span className="grow"><b>{t.label}</b>{!t.active && " (off)"}<br /><a href={t.url} target="_blank" rel="noreferrer">open menu</a></span>
                        <button className="btn" disabled={busy} onClick={async () => { if (confirm(`Make a new QR code for ${r.name}, ${t.label}? The printed one will stop working.`) && await act(r.id, { action: "newcode", tableId: t.id }, `New QR code made for ${r.name}, ${t.label}. The restaurant can download it from its Tables page.`)) await loadTables(r.id); }}>New code</button>
                      </div>
                    ))}
                  </div>
                )}
                {r.payments.length > 0 && <details><summary className="small muted">Last payments</summary>
                  {r.payments.map((p: any, n: number) => <div key={n} className="row between small"><span>{day(p.paid_at)} · {p.months} month{p.months > 1 && "s"} · {p.method}{p.note && ` · ${p.note}`}</span><b>{money(p.amount_minor)}</b></div>)}
                </details>}
              </article>
            ))}
          </div>
          <h2>Add a restaurant</h2>
          <form className="card stack" style={{ maxWidth: 520 }} onSubmit={async (e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
            if (await run(() => api("/api/super", "POST", { name: f.get("name"), email: f.get("email"), password: f.get("password"), tables: Number(f.get("tables")), feeMinor: paisa(f.get("fee")) }), "Restaurant added with a 30 day trial.")) form.reset(); }}>
            <label>Restaurant name<input name="name" maxLength={100} required /></label>
            <label>Owner email<input name="email" type="email" required /></label>
            <label>Owner password (only for a new login)<input name="password" type="password" minLength={10} autoComplete="new-password" /></label>
            <label>Number of tables<input name="tables" type="number" min="0" max="100" defaultValue="6" required /></label>
            <span className="small muted">First 6 tables are free, then Rs 800 per table each month on top of the base fee.</span>
            <label>Base monthly fee (Rs)<input name="fee" type="number" min="0" step="0.01" defaultValue="0" required /></label>
            <button className="btn primary" disabled={busy}>Add restaurant</button>
          </form>
        </>}
      </main>
    </div>
  );
}
