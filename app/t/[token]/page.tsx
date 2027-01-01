"use client";
import { use, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { api, newId } from "@/lib/client";
import { money, taxOf } from "@/lib/money";
import { themeProps } from "@/lib/theme";

type Item = { id: string; name: string; description: string; priceMinor: number; imageUrl: string | null; available: boolean };
type Menu = { restaurant: { name: string; currency: string; taxBps: number; serviceBps: number; theme: string; brandColor: string; logoUrl: string | null; coverUrl: string | null; acceptingOrders: boolean }; table: { label: string }; categories: { id: string; name: string; items: Item[] }[] };
type Cart = Record<string, { quantity: number; note: string }>;

export default function MenuPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [menu, setMenu] = useState<Menu>();
  const [cart, setCart] = useState<Cart>({});
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState("");
  const [query, setQuery] = useState("");
  const request = useRef<{ key: string; id: string } | null>(null);
  const loaded = useRef(false);
  const key = `tf-cart-${token}`;

  const load = useCallback(() => api<Menu>(`/api/menu/${token}`).then(setMenu).catch((e) => setError(e.message)), [token]);
  useEffect(() => {
    load();
    try { setCart(JSON.parse(localStorage.getItem(key) || "{}")); } catch {}
    loaded.current = true;
  }, [load, key]);
  useEffect(() => { if (loaded.current) try { localStorage.setItem(key, JSON.stringify(cart)); } catch {} }, [cart, key]);

  const items = useMemo(() => new Map(menu?.categories.flatMap((c) => c.items).map((i) => [i.id, i]) ?? []), [menu]);
  const lines = Object.entries(cart).flatMap(([id, v]) => { const item = items.get(id); return item?.available ? [{ item, ...v }] : []; });
  const count = lines.reduce((n, l) => n + l.quantity, 0);
  const subtotal = lines.reduce((n, l) => n + l.item.priceMinor * l.quantity, 0);
  const tax = taxOf(subtotal, menu?.restaurant.taxBps ?? 0);
  const fmt = (n: number) => money(n, menu?.restaurant.currency);

  const change = (id: string, by: number) => setCart((c) => {
    const quantity = Math.min(50, (c[id]?.quantity ?? 0) + by);
    const next = { ...c };
    if (quantity <= 0) delete next[id]; else next[id] = { note: c[id]?.note ?? "", quantity };
    return next;
  });

  async function place() {
    setBusy(true); setError("");
    const payload = { token, note, items: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity, note: l.note })), expectedTotalMinor: subtotal + tax };
    // The same cart keeps the same id, so a retry after a dropped connection can't order twice.
    const sig = JSON.stringify(payload);
    if (request.current?.key !== sig) request.current = { key: sig, id: newId() };
    try {
      const r = await api<{ publicToken: string }>("/api/orders", "POST", { ...payload, requestId: request.current.id });
      try { localStorage.removeItem(key); } catch {}
      router.push(`/order/${r.publicToken}`);
    } catch (e: any) {
      setError(e.status ? e.message : "No connection. Check your internet and tap again.");
      if (e.status === 409) await load();
      setBusy(false);
    }
  }

  if (!menu) return <main className="center">{error ? <p className="error">{error}</p> : <p className="muted">Loading menu…</p>}</main>;
  const closed = !menu.restaurant.acceptingOrders;
  const needle = query.trim().toLowerCase();
  const shown = menu.categories.map((c) => ({ ...c, items: c.items.filter((i) => !needle || `${i.name} ${i.description}`.toLowerCase().includes(needle)) })).filter((c) => c.items.length);
  const look = menu.restaurant;

  return (
    <div {...themeProps(look.theme, look.brandColor)} className="page">
    <header className={`hero ${look.coverUrl ? "photo" : ""}`} style={look.coverUrl ? { backgroundImage: `url("${look.coverUrl}")` } : undefined}>
      <div className="hero-in">
        {look.logoUrl && <img src={look.logoUrl} alt="" />}
        <h1>{look.name}</h1>
        <span className="chip">Ordering for {menu.table.label}</span>
      </div>
    </header>
    <main className="wrap">
      {closed && <p className="card error">Online ordering is paused. Please order with a member of staff.</p>}
      <input className="search" type="search" placeholder="Search the menu" aria-label="Search the menu" value={query} onChange={(e) => setQuery(e.target.value)} />
      <div className="tabs">
        {shown.length > 0 && <button className={`btn ${!active ? "on" : ""}`} onClick={() => setActive("")}>All</button>}
        {shown.map((c) => (
          <button key={c.id} className={`btn ${active === c.id ? "on" : ""}`} onClick={() => setActive(c.id)}>{c.name}</button>
        ))}
      </div>
      {!shown.length && <p className="muted">{needle ? "Nothing matches your search." : "The menu is empty."}</p>}
      {(shown.some((c) => c.id === active) ? shown.filter((c) => c.id === active) : shown).map((c) => (
        <section key={c.id} id={`c-${c.id}`} style={{ scrollMarginTop: 70 }}>
          <h2>{c.name}</h2>
          <div className="dishes">
            {c.items.map((it) => (
              <article key={it.id} className="card dish" data-item={it.name}>
                {it.imageUrl ? <img src={it.imageUrl} alt={it.name} loading="lazy" /> : <div className="noimg" aria-hidden style={{ "--hue": hue(it.name) } as CSSProperties}>{initials(it.name)}</div>}
                <div className="dish-body">
                  <h3>{it.name}</h3>
                  <span className="muted small">{it.description}</span>
                  <div className="row between wrapx">
                    <strong className="price">{fmt(it.priceMinor)}</strong>
                    {!it.available ? <span className="pill">Sold out</span>
                      : cart[it.id] ? <Qty name={it.name} value={cart[it.id].quantity} by={(n) => change(it.id, n)} />
                      : <button className="btn" disabled={closed} onClick={() => change(it.id, 1)} aria-label={`Add ${it.name}`}>+ Add</button>}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}

      {count > 0 && !open && (
        <div className="bar"><button className="btn primary" onClick={() => { setOpen(true); setError(""); }}><span>View cart · {count}</span><span>{fmt(subtotal + tax)}</span></button></div>
      )}

      {open && (
        <div className="sheet-bg" onClick={() => !busy && setOpen(false)}>
          <div className="sheet stack" role="dialog" aria-label="Your order" onClick={(e) => e.stopPropagation()}>
            <div className="row between"><h1>Your order</h1><button className="btn" disabled={busy} onClick={() => setOpen(false)}>Close</button></div>
            {!lines.length && <p className="muted">Your cart is empty.</p>}
            {lines.map((l) => (
              <div key={l.item.id} className="card stack">
                <div className="row between"><div className="grow"><h3>{l.item.name}</h3><span className="muted small">{fmt(l.item.priceMinor)} each</span></div><Qty name={l.item.name} value={l.quantity} by={(n) => change(l.item.id, n)} /></div>
                <input aria-label={`Instructions for ${l.item.name}`} placeholder="Special instructions (e.g. no onion)" maxLength={200} value={l.note}
                  onChange={(e) => setCart((c) => ({ ...c, [l.item.id]: { ...c[l.item.id], note: e.target.value } }))} />
              </div>
            ))}
            {!!lines.length && <>
              <textarea aria-label="Note for the whole order" placeholder="Note for the whole order (optional)" maxLength={300} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
              <div className="card stack">
                <div className="row between"><span>Subtotal</span><span>{fmt(subtotal)}</span></div>
                {menu.restaurant.taxBps > 0 && <div className="row between"><span>Tax ({menu.restaurant.taxBps / 100}%)</span><span>{fmt(tax)}</span></div>}
                <div className="row between line"><strong>Total</strong><strong>{fmt(subtotal + tax)}</strong></div>
                {menu.restaurant.serviceBps > 0 && <p className="muted small">A {menu.restaurant.serviceBps / 100}% service charge is added to the final bill.</p>}
              </div>
            </>}
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn primary block" disabled={busy || closed || !lines.length} onClick={place}>{busy ? "Sending…" : "Place order"}</button>
            <p className="muted small" style={{ textAlign: "center" }}>No account needed. Pay at the restaurant.</p>
          </div>
        </div>
      )}
    </main>
    </div>
  );
}

const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const hue = (name: string) => [...name].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) % 360, 7);

function Qty({ name, value, by }: { name: string; value: number; by: (n: number) => void }) {
  return <span className="qty"><button aria-label={`Remove one ${name}`} onClick={() => by(-1)}>−</button><b>{value}</b><button aria-label={`Add one ${name}`} onClick={() => by(1)}>+</button></span>;
}
