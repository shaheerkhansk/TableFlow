"use client";
export async function api<T = any>(url: string, method = "GET", data?: unknown): Promise<T> {
  const res = await fetch(url, { method, cache: "no-store", headers: data ? { "Content-Type": "application/json" } : undefined, body: data ? JSON.stringify(data) : undefined });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && location.pathname.startsWith("/admin") && location.pathname !== "/admin/login") location.href = "/admin/login";
    throw Object.assign(new Error(out.error || "Something went wrong."), { status: res.status, code: out.code });
  }
  return out as T;
}
/** crypto.randomUUID needs HTTPS; this also works when testing over a LAN address. */
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
