"use client";
import { useState } from "react";
import { api } from "@/lib/client";

export default function Login() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError("");
    const f = new FormData(e.currentTarget);
    try { const r = await api("/api/auth/login", "POST", { email: f.get("email"), password: f.get("password") }); location.href = r.home; }
    catch (err: any) { setError(err.message); setBusy(false); }
  }
  return (
    <main className="center">
      <h1>TableFlow</h1><p className="muted">Restaurant sign in</p>
      <form className="stack" method="post" onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary block" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </main>
  );
}
