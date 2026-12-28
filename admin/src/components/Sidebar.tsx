"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Button, Chip, Link } from "@heroui/react";

const navigation = [
  { href: "/", label: "Overview", symbol: "◫" },
  { href: "/#catalog", label: "Sound catalog", symbol: "≋" },
  { href: "/#analysis", label: "Analysis", symbol: "↗" },
  { href: "/#content", label: "Content", symbol: "▤" },
];

export function Sidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return <aside className={`shrink-0 border-b border-border bg-surface lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:border-b-0 lg:border-r ${collapsed ? "lg:w-20" : "lg:w-64"}`}>
    <div className="flex h-20 items-center justify-between gap-2 px-5">
      <Link href="/" aria-label="Sela admin home" className="gap-2 text-foreground no-underline"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-lg font-semibold text-accent-foreground">s.</span><span className={`text-lg font-semibold tracking-tight ${collapsed ? "lg:hidden" : ""}`}>sela<span className="font-normal text-muted"> / admin</span></span></Link>
      <Button size="sm" variant="ghost" isIconOnly aria-label={mobileOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileOpen} aria-controls="admin-sidebar-navigation" onPress={() => setMobileOpen(value => !value)} className="lg:hidden">{mobileOpen ? "✕" : "☰"}</Button>
    </div>
    <div id="admin-sidebar-navigation" className={`${mobileOpen ? "flex" : "hidden"} min-h-0 flex-1 flex-col px-3 pb-4 lg:flex`}>
      <nav aria-label="Admin navigation" className="space-y-1">
        <p className={`px-3 pb-3 pt-4 text-[10px] font-medium uppercase tracking-[0.18em] text-muted ${collapsed ? "lg:sr-only" : ""}`}>Workspace</p>
        {navigation.map(item => <Link key={item.href} href={item.href} title={item.label} aria-label={item.label} aria-current={item.href === pathname ? "page" : undefined} onClick={() => setMobileOpen(false)} className={`flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm no-underline transition-colors hover:bg-surface-secondary ${item.href === pathname ? "bg-surface-secondary font-medium text-foreground" : "text-muted"} ${collapsed ? "lg:justify-center" : ""}`}><span aria-hidden="true" className="w-5 shrink-0 text-center text-xl leading-none">{item.symbol}</span><span className={collapsed ? "lg:hidden" : ""}>{item.label}</span></Link>)}
      </nav>
      <div className={`mt-8 rounded-xl border border-border p-3 ${collapsed ? "lg:hidden" : ""}`}><Chip size="sm" variant="soft">Workspace preview</Chip><p className="mt-2 text-xs leading-relaxed text-muted">Catalog, analysis, and publishing tools will live here.</p></div>
      <div className="mt-auto pt-8">
        <Button size="sm" variant="ghost" isIconOnly={collapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onPress={() => setCollapsed(value => !value)} className="hidden w-full lg:flex"><span aria-hidden="true">{collapsed ? "→" : "←"}</span>{!collapsed && "Collapse sidebar"}</Button>
        <div className={`mt-4 flex items-center gap-3 border-t border-border px-2 pt-4 ${collapsed ? "lg:justify-center" : ""}`}><span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-secondary text-xs font-medium">SA</span><div className={collapsed ? "lg:hidden" : ""}><p className="text-xs font-medium">Sela workspace</p><p className="mt-0.5 text-[10px] text-muted">Administration</p></div></div>
      </div>
    </div>
  </aside>;
}
