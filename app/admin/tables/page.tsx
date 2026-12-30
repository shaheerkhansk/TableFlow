"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";

export default function Tables() {
  const [tables, setTables] = useState<any[]>();
  const [canManage, setCanManage] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => api("/api/admin/tables").then((d) => setTables(d.tables)).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); api("/api/admin/me").then((m) => setCanManage(m.role !== "staff")).catch(() => {}); }, [load]);
  const run = async (fn: () => Promise<unknown>) => { setError(""); try { await fn(); await load(); return true; } catch (e: any) { setError(e.message); return false; } };
  const patch = (id: string, data: object) => run(() => api(`/api/admin/tables/${id}`, "PATCH", data));

  return (
    <main className="wrap wide">
      <h1>Tables and QR codes</h1>
      {canManage && <form className="row" style={{ maxWidth: 480, margin: "12px 0" }} onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; const label = new FormData(f).get("label"); if (await run(() => api("/api/admin/tables", "POST", { label }))) f.reset(); }}>
        <input name="label" placeholder="New table name, e.g. Table 7" aria-label="New table name" maxLength={30} required />
        <button className="btn primary">Add</button>
      </form>}
      {error && <p className="card error" role="alert">{error}</p>}
      {!tables && <p className="muted">Loading…</p>}
      <div className="grid">
        {tables?.map((t) => (
          <article key={t.id} className="card stack" data-table={t.label}>
            <div className="row between"><h2 style={{ margin: 0 }}>{t.label}</h2><span className={`pill ${t.active ? "ready" : "rejected"}`}>{t.active ? "Active" : "Off"}</span></div>
            <img className="qr" src={`/api/admin/tables/${t.id}/qr?format=svg&v=${t.url.slice(-8)}`} alt={`QR code for ${t.label}`} />
            <a className="small" style={{ overflowWrap: "anywhere" }} href={t.url} target="_blank" rel="noreferrer">{t.url}</a>
            <div className="row"><a className="btn primary grow" href={`/api/admin/tables/${t.id}/qr?download=1`}>Download PNG</a><a className="btn grow" href={`/api/admin/tables/${t.id}/qr?format=svg&download=1`}>SVG</a></div>
            {canManage && <div className="row wrapx">
              <button className="btn grow" onClick={() => { const label = prompt("Rename table", t.label); if (label) patch(t.id, { action: "rename", label }); }}>Rename</button>
              <button className="btn grow" onClick={() => patch(t.id, { action: "toggle" })}>{t.active ? "Turn off" : "Turn on"}</button>
              <button className="btn danger grow" onClick={() => confirm("Make a new QR code? The printed one for this table will stop working.") && patch(t.id, { action: "regenerate" })}>New code</button>
            </div>}
          </article>
        ))}
      </div>
    </main>
  );
}
