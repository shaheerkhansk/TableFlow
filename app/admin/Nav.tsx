"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { themeProps } from "@/lib/theme";

/** Navigation, payment warnings, and the screen shown while an account is on hold. */
export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const login = path === "/admin/login";
  const [account, setAccount] = useState<any>();
  useEffect(() => {
    if (login) return;
    const load = () => api("/api/account").then(setAccount).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    addEventListener("tf-account", load); // settings saved: repaint at once
    return () => { clearInterval(t); removeEventListener("tf-account", load); };
  }, [login, path]);
  if (login) return <>{children}</>;

  const r = account?.restaurant;
  const skin = { ...(r ? themeProps(r.theme, r.brandColor) : {}), className: "page" };
  const signOut = async () => { await api("/api/auth/logout", "POST", {}); location.href = "/admin/login"; };
  const links = [["/admin", "Orders"], ["/admin/billing", "Billing"], ...(r && r.role !== "staff" ? [["/admin/menu", "Menu"]] : []), ["/admin/tables", "Tables"],
    ...(r && r.role !== "staff" ? [["/admin/reports", "Reports"], ["/admin/settings", "Settings"]] : [])];

  if (r?.access === "hold")
    return (
      <div {...skin}><main className="center">
        <h1>Account on hold</h1>
        <p><b>{r.name}</b></p>
        <p className="muted">{r.holdReason || "The monthly payment is overdue."} Online ordering and this panel are paused. Please contact TableFlow. Your menu and records are safe.</p>
        {account.platformAdmin && <Link className="btn primary" href="/super">Open Super Admin</Link>}
        <button className="btn" onClick={signOut}>Sign out</button>
      </main></div>
    );
  return (
    <div {...skin}>
      <nav className="top">
        {r && links.map(([href, name]) => <Link key={href} href={href} className={path === href ? "on" : ""}>{name}</Link>)}
        {account?.platformAdmin && <Link href="/super">Super Admin</Link>}
        <button style={{ marginLeft: "auto" }} onClick={signOut}>Sign out</button>
      </nav>
      {r?.access === "due" && <p className="due" role="status">Your monthly payment is due. Please pay soon to avoid the account being put on hold.</p>}
      {children}
    </div>
  );
}
