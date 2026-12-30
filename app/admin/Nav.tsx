"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

export default function Nav() {
  const path = usePathname();
  const [me, setMe] = useState<{ role: string }>();
  useEffect(() => { if (path !== "/admin/login") api("/api/admin/me").then(setMe).catch(() => {}); }, [path]);
  if (path === "/admin/login") return null;
  const links = [["/admin", "Orders"], ["/admin/billing", "Billing"], ...(me && me.role !== "staff" ? [["/admin/menu", "Menu"]] : []), ["/admin/tables", "Tables"],
    ...(me && me.role !== "staff" ? [["/admin/reports", "Reports"], ["/admin/settings", "Settings"]] : [])];
  return (
    <nav className="top">
      {links.map(([href, name]) => <Link key={href} href={href} className={path === href ? "on" : ""}>{name}</Link>)}
      <button style={{ marginLeft: "auto" }} onClick={async () => { await api("/api/auth/logout", "POST", {}); location.href = "/admin/login"; }}>Sign out</button>
    </nav>
  );
}
