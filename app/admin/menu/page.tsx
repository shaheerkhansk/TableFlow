"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/client";
import { money } from "@/lib/money";

type Draft = { id?: string; categoryId: string; name: string; description: string; price: string; imageUrl: string; available: boolean };

/** Shrinks a phone photo to a small JPEG before upload. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 800 / Math.max(img.width, img.height));
  const c = document.createElement("canvas");
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't read that picture."))), "image/jpeg", 0.82));
}

export default function MenuAdmin() {
  const [data, setData] = useState<{ categories: any[]; items: any[] }>();
  const [draft, setDraft] = useState<Draft>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api("/api/admin/categories").then(setData).catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await fn(); await load(); return true; } catch (e: any) { setError(e.message); return false; } finally { setBusy(false); }
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const d = draft!;
    const payload = { ...d, priceMinor: Math.round(Number(d.price) * 100) };
    if (await run(() => api(d.id ? `/api/admin/items/${d.id}` : "/api/admin/items", d.id ? "PUT" : "POST", payload))) setDraft(undefined);
  }
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/admin/upload", { method: "POST", body: await shrink(file) });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error);
      setDraft((d) => d && { ...d, imageUrl: out.url });
    } catch (e: any) { setError(e.message); }
    setBusy(false);
  }
  const blank = (categoryId: string): Draft => ({ categoryId, name: "", description: "", price: "", imageUrl: "", available: true });

  return (
    <main className="wrap">
      <h1>Menu</h1>
      {error && !draft && <p className="card error" role="alert">{error}</p>}
      <form className="row" onSubmit={async (e) => { e.preventDefault(); const f = e.currentTarget; const name = new FormData(f).get("name"); if (await run(() => api("/api/admin/categories", "POST", { name }))) f.reset(); }}>
        <input name="name" placeholder="New category" aria-label="New category" maxLength={60} required />
        <button className="btn primary" disabled={busy}>Add</button>
      </form>
      {!data && <p className="muted">Loading…</p>}
      {data?.categories.map((c) => (
        <section key={c.id}>
          <div className="row between"><h2 className="grow">{c.name}</h2>
            <button className="btn" onClick={() => { const name = prompt("Rename category", c.name); if (name) run(() => api(`/api/admin/categories/${c.id}`, "PATCH", { name })); }}>Rename</button>
            <button className="btn danger" onClick={() => confirm(`Delete “${c.name}”?`) && run(() => api(`/api/admin/categories/${c.id}`, "DELETE"))}>Delete</button>
          </div>
          <div className="stack">
            {data.items.filter((i) => i.category_id === c.id).map((i) => (
              <div key={i.id} className="card row" data-item={i.name}>
                {i.image_url && <img className="thumb sm" src={i.image_url} alt="" />}
                <div className="grow"><h3>{i.name}</h3><span className="muted small">{money(i.price_minor)}{!i.available && " · Sold out"}</span></div>
                <button className="btn" onClick={() => { setError(""); setDraft({ id: i.id, categoryId: c.id, name: i.name, description: i.description, price: String(i.price_minor / 100), imageUrl: i.image_url ?? "", available: i.available }); }}>Edit</button>
              </div>
            ))}
            <button className="btn block" onClick={() => { setError(""); setDraft(blank(c.id)); }}>Add item to {c.name}</button>
          </div>
        </section>
      ))}
      {draft && data && (
        <div className="sheet-bg">
          <form className="sheet stack" onSubmit={save}>
            <div className="row between"><h1>{draft.id ? "Edit item" : "New item"}</h1><button type="button" className="btn" onClick={() => { setDraft(undefined); setError(""); }}>Cancel</button></div>
            <label>Name<input required maxLength={100} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>Description<input maxLength={300} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
            <label>Price (PKR)<input required type="number" min="0" max="1000000" step="0.01" inputMode="decimal" value={draft.price} onChange={(e) => setDraft({ ...draft, price: e.target.value })} /></label>
            <label>Category<select value={draft.categoryId} onChange={(e) => setDraft({ ...draft, categoryId: e.target.value })}>{data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
            <label>Picture<input type="file" accept="image/*" onChange={(e) => upload(e.target.files?.[0])} /></label>
            {draft.imageUrl && <div className="row"><img className="thumb" src={draft.imageUrl} alt="Preview" /><button type="button" className="btn" onClick={() => setDraft({ ...draft, imageUrl: "" })}>Remove picture</button></div>}
            <label className="check"><input type="checkbox" checked={draft.available} onChange={(e) => setDraft({ ...draft, available: e.target.checked })} /> Available to order</label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn primary block" disabled={busy}>{busy ? "Saving…" : "Save item"}</button>
            {draft.id && <button type="button" className="btn danger block" disabled={busy} onClick={async () => { if (confirm(`Remove “${draft.name}” from the menu?`) && await run(() => api(`/api/admin/items/${draft.id}`, "DELETE"))) setDraft(undefined); }}>Remove from menu</button>}
          </form>
        </div>
      )}
    </main>
  );
}
