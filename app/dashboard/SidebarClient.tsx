"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  FilePlus,
  Clock,
  History,
  Briefcase,
  Landmark,
  Users,
  Settings,
  Menu,
  X,
  ChevronDown,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  Building2,
  Sparkles,
  AlertTriangle,
  type LucideIcon,
} from "lucide-react";
import { signOut } from "@/actions/authActions";
import UserNav from "@/components/UserNav";

export interface SidebarUser {
  email?: string;
  name?: string;
  avatarUrl?: string;
  role?: string | null;
}

interface SidebarClientProps {
  user: SidebarUser;
  tfuPendingCount: number;
  tpsPendingCount: number;
  tfuOldActiveRolesCount?: number;
  tpsOldActiveRolesCount?: number;
  currentYear?: number;
  children: React.ReactNode;
}

type NavAccent = "indigo" | "emerald" | "slate" | "purple";

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  match: (pathname: string) => boolean;
  badge?: number;
  accent: NavAccent;
}

const ACCENT_STYLES: Record<
  NavAccent,
  {
    active: string;
    hover: string;
    icon: string;
    badge: string;
    dot: string;
  }
> = {
  indigo: {
    active: "bg-indigo-600 text-white shadow-sm",
    hover: "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700",
    icon: "text-indigo-600",
    badge: "bg-indigo-100 text-indigo-700",
    dot: "bg-indigo-500",
  },
  emerald: {
    active: "bg-emerald-600 text-white shadow-sm",
    hover: "text-slate-700 hover:bg-emerald-50 hover:text-emerald-700",
    icon: "text-emerald-600",
    badge: "bg-emerald-100 text-emerald-700",
    dot: "bg-emerald-500",
  },
  slate: {
    active: "bg-slate-800 text-white shadow-sm",
    hover: "text-slate-700 hover:bg-slate-100 hover:text-slate-900",
    icon: "text-slate-600",
    badge: "bg-slate-200 text-slate-700",
    dot: "bg-slate-500",
  },
  purple: {
    active: "bg-purple-700 text-white shadow-sm",
    hover: "text-slate-700 hover:bg-purple-50 hover:text-purple-700",
    icon: "text-purple-600",
    badge: "bg-purple-100 text-purple-700",
    dot: "bg-purple-500",
  },
};

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Administrateur",
  INSPECTEUR: "Inspecteur",
  AGENT: "Agent fiscal",
};

const STORAGE_KEY = "cipe-sidebar-collapsed";
const ANNOUNCEMENT_KEY = "cipe-nav-announcement-v1";

function getInitials(name?: string, email?: string) {
  const source = (name || email || "").trim();
  if (!source) return "?";
  const parts = source.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function SidebarClient({
  user,
  tfuPendingCount,
  tpsPendingCount,
  tfuOldActiveRolesCount = 0,
  tpsOldActiveRolesCount = 0,
  currentYear = new Date().getFullYear(),
  children,
}: SidebarClientProps) {
  const pathname = usePathname() || "/dashboard";
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [tfuOpen, setTfuOpen] = useState(true);
  const [tpsOpen, setTpsOpen] = useState(true);
  const [showAnnouncement, setShowAnnouncement] = useState(false);
  const [hideOldRolesBanner, setHideOldRolesBanner] = useState(false);

  const totalOldActiveRoles = tfuOldActiveRolesCount + tpsOldActiveRolesCount;

  const isHomePortal = pathname === "/dashboard";
  const isTfuRoute =
    pathname.startsWith("/dashboard/tfu") ||
    pathname.startsWith("/dashboard/new") ||
    pathname.startsWith("/dashboard/pending") ||
    pathname.startsWith("/dashboard/history") ||
    pathname.startsWith("/dashboard/roles");

  const isTpsRoute = pathname.startsWith("/dashboard/tps");
  const isContribuablesRoute = pathname.startsWith("/dashboard/contribuables");
  const isAdminRoute = pathname.startsWith("/dashboard/admin");

  // Restore desktop collapsed preference & announcement state
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "true") {
        setIsCollapsed(true);
      }
      if (window.localStorage.getItem(ANNOUNCEMENT_KEY) !== "dismissed") {
        setShowAnnouncement(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  function dismissAnnouncement() {
    setShowAnnouncement(false);
    try {
      window.localStorage.setItem(ANNOUNCEMENT_KEY, "dismissed");
    } catch {
      // Ignore storage access errors
    }
  }

  // Auto-open the active module group on navigation
  useEffect(() => {
    if (isTfuRoute) setTfuOpen(true);
    if (isTpsRoute) setTpsOpen(true);
    setIsMobileOpen(false);
  }, [pathname, isTfuRoute, isTpsRoute]);

  // Escape closes mobile drawer + lock body scroll
  useEffect(() => {
    if (!isMobileOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMobileOpen(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isMobileOpen]);

  function toggleCollapsed() {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  }

  const tfuItems: NavItem[] = [
    {
      href: "/dashboard/tfu/new",
      label: "Nouvelle fiche",
      icon: FilePlus,
      accent: "indigo",
      match: (p) => p.startsWith("/dashboard/tfu/new") || p === "/dashboard/new",
    },
    {
      href: "/dashboard/tfu/pending",
      label: "En attente",
      icon: Clock,
      accent: "indigo",
      badge: tfuPendingCount,
      match: (p) =>
        p.startsWith("/dashboard/tfu/pending") || p === "/dashboard/pending",
    },
    {
      href: "/dashboard/tfu/history",
      label: "Historique",
      icon: History,
      accent: "indigo",
      match: (p) =>
        p.startsWith("/dashboard/tfu/history") || p === "/dashboard/history",
    },
    {
      href: "/dashboard/tfu/roles",
      label: "Rôles TFU",
      icon: Briefcase,
      accent: "indigo",
      match: (p) =>
        p.startsWith("/dashboard/tfu/roles") || p === "/dashboard/roles",
    },
  ];

  const tpsItems: NavItem[] = [
    {
      href: "/dashboard/tps/new",
      label: "Nouvelle fiche",
      icon: FilePlus,
      accent: "emerald",
      match: (p) => p.startsWith("/dashboard/tps/new"),
    },
    {
      href: "/dashboard/tps/pending",
      label: "En attente",
      icon: Clock,
      accent: "emerald",
      badge: tpsPendingCount,
      match: (p) => p.startsWith("/dashboard/tps/pending"),
    },
    {
      href: "/dashboard/tps/avis",
      label: "Avis validés",
      icon: Landmark,
      accent: "emerald",
      match: (p) => p.startsWith("/dashboard/tps/avis"),
    },
    {
      href: "/dashboard/tps/roles",
      label: "Rôles TPS",
      icon: Briefcase,
      accent: "emerald",
      match: (p) => p.startsWith("/dashboard/tps/roles"),
    },
  ];

  const transverseItems: NavItem[] = [
    {
      href: "/dashboard/contribuables",
      label: "Contribuables",
      icon: Users,
      accent: "slate",
      match: (p) => p.startsWith("/dashboard/contribuables"),
    },
  ];

  if (user.role === "ADMIN") {
    transverseItems.push({
      href: "/dashboard/admin",
      label: "Administration",
      icon: Settings,
      accent: "purple",
      match: (p) => p.startsWith("/dashboard/admin"),
    });
  }

  const displayName = user.name || user.email || "Utilisateur";
  const roleLabel = user.role ? ROLE_LABELS[user.role] || user.role : "";
  const initials = getInitials(user.name, user.email);

  // Mobile context pill
  let sectionBadge: { label: string; className: string } | null = null;
  if (isTfuRoute) {
    sectionBadge = {
      label: "TFU",
      className: "bg-indigo-100 text-indigo-700 border-indigo-200",
    };
  } else if (isTpsRoute) {
    sectionBadge = {
      label: "TPS",
      className: "bg-emerald-100 text-emerald-700 border-emerald-200",
    };
  } else if (isContribuablesRoute) {
    sectionBadge = {
      label: "Contribuables",
      className: "bg-slate-100 text-slate-700 border-slate-200",
    };
  } else if (isAdminRoute) {
    sectionBadge = {
      label: "Admin",
      className: "bg-purple-100 text-purple-700 border-purple-200",
    };
  }

  function renderNavLink(item: NavItem, compact: boolean) {
    const isActive = item.match(pathname);
    const styles = ACCENT_STYLES[item.accent];
    const Icon = item.icon;
    const hasBadge = typeof item.badge === "number" && item.badge > 0;

    return (
      <Link
        key={item.href}
        href={item.href}
        title={compact ? `${item.label}${hasBadge ? ` (${item.badge})` : ""}` : undefined}
        aria-current={isActive ? "page" : undefined}
        className={`relative flex items-center rounded-xl text-sm font-medium transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-slate-300 ${
          compact ? "justify-center h-10 w-10 mx-auto" : "gap-3 px-3 py-2.5"
        } ${isActive ? styles.active : styles.hover}`}
      >
        <Icon
          size={18}
          className={`shrink-0 ${isActive ? "text-white" : styles.icon}`}
        />

        {!compact && <span className="truncate flex-1">{item.label}</span>}

        {!compact && hasBadge && (
          <span
            className={`px-2 py-0.5 text-[11px] font-bold rounded-full tabular-nums ${
              isActive ? "bg-white/25 text-white" : styles.badge
            }`}
          >
            {item.badge! > 99 ? "99+" : item.badge}
          </span>
        )}

        {compact && hasBadge && (
          <span
            className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ${
              isActive ? "bg-white" : `${styles.dot} ring-2 ring-white`
            }`}
          />
        )}
      </Link>
    );
  }

  function renderSidebarContent(compact: boolean, onCloseMobile?: () => void) {
    return (
      <div className="flex flex-col h-full">
        {/* Brand header */}
        <div
          className={`flex items-center h-16 border-b border-slate-200/80 shrink-0 ${
            compact ? "justify-center px-2" : "justify-between px-4"
          }`}
        >
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 min-w-0 group"
            title={compact ? "CIPE-ALLADA — Portail" : undefined}
          >
            <img
              src="/logo.png"
              alt="Logo CIPE-ALLADA"
              className="h-9 w-9 rounded-xl object-cover shadow-sm ring-2 ring-indigo-500/20 group-hover:scale-105 transition-transform shrink-0"
              referrerPolicy="no-referrer"
            />
            {!compact && (
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900 tracking-tight truncate group-hover:text-indigo-700 transition-colors">
                  CIPE-ALLADA
                </div>
                <div className="text-[11px] font-medium text-slate-500 leading-none mt-0.5">
                  TFU / TPS
                </div>
              </div>
            )}
          </Link>

          {onCloseMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Fermer le menu"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
            >
              <X size={20} />
            </button>
          ) : (
            !compact && (
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-label="Réduire la barre latérale"
                title="Réduire la barre latérale"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
              >
                <PanelLeftClose size={18} />
              </button>
            )
          )}
        </div>

        {/* Expand button when collapsed (desktop) */}
        {!onCloseMobile && compact && (
          <div className="flex justify-center pt-3 pb-1 shrink-0">
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Déplier la barre latérale"
              title="Déplier la barre latérale"
              className="h-8 w-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition"
            >
              <PanelLeftOpen size={17} />
            </button>
          </div>
        )}

        {/* Scrollable Navigation */}
        <nav
          aria-label="Navigation principale"
          className={`flex-1 overflow-y-auto py-3 space-y-4 ${
            compact ? "px-2" : "px-3"
          }`}
        >
          {/* Module TFU */}
          <div className="space-y-1">
            {compact ? (
              <div className="flex items-center justify-center py-1" title="Module TFU (FNB / FB)">
                <span className="h-px w-6 bg-indigo-200 rounded-full" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setTfuOpen((v) => !v)}
                aria-expanded={tfuOpen}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider text-indigo-700 hover:bg-indigo-50/70 transition"
              >
                <span className="h-2 w-2 rounded-full bg-indigo-500 shrink-0" />
                <Landmark size={13} className="shrink-0 opacity-80" />
                <span className="flex-1 text-left">TFU · Foncier</span>
                {!tfuOpen && tfuPendingCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-indigo-100 text-indigo-700 tabular-nums">
                    {tfuPendingCount > 99 ? "99+" : tfuPendingCount}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  className={`text-indigo-400 transition-transform duration-150 ${
                    tfuOpen ? "rotate-0" : "-rotate-90"
                  }`}
                />
              </button>
            )}

            {(compact || tfuOpen) && (
              <div className="space-y-1 pt-0.5">
                {tfuItems.map((item) => renderNavLink(item, compact))}
              </div>
            )}
          </div>

          {/* Module TPS */}
          <div className="space-y-1">
            {compact ? (
              <div className="flex items-center justify-center py-1" title="Module TPS (Synthétique)">
                <span className="h-px w-6 bg-emerald-200 rounded-full" />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setTpsOpen((v) => !v)}
                aria-expanded={tpsOpen}
                className="w-full flex items-center gap-2 px-3 py-1.5 rounded-lg text-[11px] font-bold uppercase tracking-wider text-emerald-700 hover:bg-emerald-50/70 transition"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                <Building2 size={13} className="shrink-0 opacity-80" />
                <span className="flex-1 text-left">TPS · Synthétique</span>
                {!tpsOpen && tpsPendingCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-emerald-100 text-emerald-700 tabular-nums">
                    {tpsPendingCount > 99 ? "99+" : tpsPendingCount}
                  </span>
                )}
                <ChevronDown
                  size={14}
                  className={`text-emerald-400 transition-transform duration-150 ${
                    tpsOpen ? "rotate-0" : "-rotate-90"
                  }`}
                />
              </button>
            )}

            {(compact || tpsOpen) && (
              <div className="space-y-1 pt-0.5">
                {tpsItems.map((item) => renderNavLink(item, compact))}
              </div>
            )}
          </div>

          {/* Transverse */}
          <div className="space-y-1">
            {compact ? (
              <div className="flex items-center justify-center py-1" title="Transverse">
                <span className="h-px w-6 bg-slate-200 rounded-full" />
              </div>
            ) : (
              <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Gestion
              </div>
            )}
            <div className="space-y-1">
              {transverseItems.map((item) => renderNavLink(item, compact))}
            </div>
          </div>
        </nav>

        {/* User Footer */}
        <div
          className={`border-t border-slate-200/80 bg-slate-50/70 shrink-0 ${
            compact ? "p-2 space-y-1.5" : "px-3 py-2.5"
          }`}
        >
          {compact ? (
            <>
              <div
                title={`${displayName}${user.email && user.name ? ` (${user.email})` : ""}${roleLabel ? ` · ${roleLabel}` : ""}`}
                className="h-9 w-9 mx-auto rounded-full overflow-hidden border border-slate-200 shadow-sm flex items-center justify-center bg-gradient-to-br from-indigo-500 to-purple-600 text-white text-xs font-bold"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={displayName}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  initials
                )}
              </div>
              <form action={signOut}>
                <button
                  type="submit"
                  title="Déconnexion"
                  aria-label="Déconnexion"
                  className="h-8 w-8 mx-auto flex items-center justify-center rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                >
                  <LogOut size={16} />
                </button>
              </form>
            </>
          ) : (
            <div className="flex items-center gap-2.5">
              <div
                title={user.email || displayName}
                className="h-8 w-8 rounded-full overflow-hidden border border-slate-200 shadow-sm flex items-center justify-center bg-gradient-to-br from-indigo-500 to-purple-600 text-white text-xs font-bold shrink-0"
              >
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={displayName}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  initials
                )}
              </div>

              <div className="min-w-0 flex-1" title={user.email || undefined}>
                <p className="text-xs font-bold text-slate-900 truncate leading-tight">
                  {displayName}
                </p>
                {roleLabel && (
                  <p className="text-[11px] font-medium text-indigo-600 truncate leading-tight mt-0.5">
                    {roleLabel}
                  </p>
                )}
              </div>

              <form action={signOut} className="shrink-0">
                <button
                  type="submit"
                  title="Déconnexion"
                  aria-label="Déconnexion"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                >
                  <LogOut size={16} />
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (isHomePortal) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-slate-100 to-slate-200 overflow-x-hidden">
        <header className="no-print bg-white/90 backdrop-blur-sm border-b border-slate-200 sticky top-0 z-40">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
            <Link href="/dashboard" className="flex items-center gap-2.5 group">
              <img
                src="/logo.png"
                alt="Logo CIPE-ALLADA"
                className="h-9 w-9 rounded-xl object-cover shadow-sm ring-2 ring-indigo-500/20 group-hover:scale-105 transition-transform shrink-0"
                referrerPolicy="no-referrer"
              />
              <span className="text-sm sm:text-base font-bold text-slate-800 group-hover:text-indigo-600 transition-colors">
                CIPE-ALLADA
              </span>
            </Link>

            <UserNav
              name={user.name}
              email={user.email}
              avatarUrl={user.avatarUrl}
            />
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 min-w-0">
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-gradient-to-br from-slate-50 via-slate-100 to-slate-200">
      {/* Mobile / Tablet slim top bar */}
      <header className="lg:hidden no-print sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-3 sm:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsMobileOpen(true)}
            aria-label="Ouvrir le menu de navigation"
            className="p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100 transition"
          >
            <Menu size={22} />
          </button>

          <Link href="/dashboard" className="flex items-center gap-2 min-w-0">
            <img
              src="/logo.png"
              alt="Logo CIPE-ALLADA"
              className="h-8 w-8 rounded-lg object-cover shadow-sm ring-1 ring-indigo-500/20 shrink-0"
              referrerPolicy="no-referrer"
            />
            <span className="text-sm font-extrabold text-slate-900 truncate">
              CIPE-ALLADA
            </span>
          </Link>

          {sectionBadge && (
            <span
              className={`hidden sm:inline-flex px-2 py-0.5 text-[11px] font-bold rounded-full border shrink-0 ${sectionBadge.className}`}
            >
              {sectionBadge.label}
            </span>
          )}
        </div>

        <UserNav
          name={user.name}
          email={user.email}
          avatarUrl={user.avatarUrl}
        />
      </header>

      {/* Mobile Drawer Backdrop */}
      {isMobileOpen && (
        <div
          className="lg:hidden no-print fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px]"
          aria-hidden="true"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* Mobile Slide-Over Drawer */}
      <aside
        aria-label="Menu latéral mobile"
        className={`lg:hidden no-print fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-white border-r border-slate-200 shadow-2xl transform transition-transform duration-200 ease-in-out ${
          isMobileOpen ? "translate-x-0" : "-translate-x-full pointer-events-none"
        }`}
      >
        {renderSidebarContent(false, () => setIsMobileOpen(false))}
      </aside>

      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex no-print flex-col shrink-0 sticky top-0 h-screen bg-white/95 backdrop-blur-sm border-r border-slate-200 shadow-sm transition-[width] duration-200 ease-in-out z-20 ${
          isCollapsed ? "w-[72px]" : "w-64"
        }`}
      >
        {renderSidebarContent(isCollapsed)}
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 px-3 sm:px-6 lg:px-8 py-4 sm:py-8">
        <div className="max-w-[1440px] mx-auto w-full min-w-0">
          {totalOldActiveRoles > 0 && !hideOldRolesBanner && (
            <div
              role="alert"
              className="no-print mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs sm:text-sm text-amber-950 shadow-sm"
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <span className="p-1.5 rounded-lg bg-amber-500 text-white shrink-0 mt-0.5 sm:mt-0">
                  <AlertTriangle size={15} />
                </span>
                <p className="leading-snug">
                  <span className="font-bold">
                    {totalOldActiveRoles} rôle{totalOldActiveRoles > 1 ? "s" : ""} d&apos;exercice antérieur encore actif{totalOldActiveRoles > 1 ? "s" : ""} :
                  </span>{" "}
                  les paiements continuent d&apos;y être enregistrés normalement tant que vous n&apos;avez pas clôturé l&apos;exercice pour passer à {currentYear}.
                </p>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-center shrink-0 flex-wrap">
                {tfuOldActiveRolesCount > 0 && (
                  <Link
                    href="/dashboard/tfu/roles"
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-sm transition"
                  >
                    Rôles TFU ({tfuOldActiveRolesCount})
                  </Link>
                )}
                {tpsOldActiveRolesCount > 0 && (
                  <Link
                    href="/dashboard/tps/roles"
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold shadow-sm transition"
                  >
                    Rôles TPS ({tpsOldActiveRolesCount})
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setHideOldRolesBanner(true)}
                  className="p-1.5 rounded-lg text-amber-800 hover:bg-amber-200/70 transition"
                  title="Masquer temporairement"
                  aria-label="Masquer la notification"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}
          {showAnnouncement && (
            <div
              role="status"
              className="no-print mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/90 px-4 py-3 text-xs sm:text-sm text-indigo-950 shadow-sm"
            >
              <div className="flex items-start sm:items-center gap-2.5">
                <span className="p-1.5 rounded-lg bg-indigo-600 text-white shrink-0 mt-0.5 sm:mt-0">
                  <Sparkles size={15} />
                </span>
                <p className="leading-snug">
                  <span className="font-bold">Nouvelle navigation :</span>{" "}
                  retrouvez désormais les modules{" "}
                  <span className="font-semibold">TFU</span>,{" "}
                  <span className="font-semibold">TPS</span> et {" "}
                  <span className="font-semibold">Contribuables</span> dans le
                  menu latéral à gauche (rétractable sur ordinateur). Cliquez sur{" "}
                  <span className="font-semibold">CIPE-ALLADA</span> pour
                  revenir au portail.
                </p>
              </div>
              <button
                type="button"
                onClick={dismissAnnouncement}
                className="self-end sm:self-center shrink-0 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-sm transition"
              >
                J&apos;ai compris
              </button>
            </div>
          )}
          {children}
        </div>
      </main>
    </div>
  );
}
