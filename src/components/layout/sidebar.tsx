"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import {
  Bell,
  Bot,
  BookOpen,
  ClipboardList,
  Crown,
  GitBranch,
  LayoutDashboard,
  LogOut,
  FolderOpen,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Settings,
  Shield,
  Store,
  User,
  UserCog,
  Users,
  UsersRound,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Amber: scarce, immutable, "the boss" — gets visual emphasis.
    className:
      "border-transparent bg-warn-soft text-status-warning",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Primary-tinted: significant but not as scarce as owner.
    className:
      "border-primary/40 bg-primary/10 text-primary",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral slate: the operational default.
    className:
      "border-border bg-muted text-foreground",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Muted slate: read-only role; visually quieter than agent.
    className:
      "border-border bg-card text-muted-foreground",
  },
};
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

interface NavItem {
  href: string;
  labelKey: string;
  icon: typeof LayoutDashboard;
  /**
   * When true, the nav row renders a small "Beta" chip after the label.
   * Purely informational — doesn't affect routing or access.
   */
  beta?: boolean;
  /** Match the path exactly (for section roots like /genesis). */
  exact?: boolean;
}

interface NavGroup {
  labelKey: string;
  items: NavItem[];
}

// Grouped the way people work: talk to customers, sell, grow, set up.
const navGroups: NavGroup[] = [
  {
    labelKey: "groupMain",
    items: [
      { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
      { href: "/inbox", labelKey: "inbox", icon: MessageSquare },
      { href: "/notifications", labelKey: "notifications", icon: Bell },
      { href: "/contacts", labelKey: "contacts", icon: Users },
      { href: "/pipelines", labelKey: "pipelines", icon: GitBranch },
      { href: "/documents", labelKey: "documents", icon: FolderOpen },
    ],
  },
  {
    labelKey: "groupShop",
    items: [
      { href: "/genesis", labelKey: "shopOverview", icon: Store, exact: true },
      { href: "/genesis/orders", labelKey: "orders", icon: ClipboardList },
      { href: "/genesis/catalogue", labelKey: "catalogue", icon: BookOpen },
    ],
  },
  {
    labelKey: "groupGrowth",
    items: [
      { href: "/broadcasts", labelKey: "broadcasts", icon: Radio },
      { href: "/automations", labelKey: "automations", icon: Zap },
      { href: "/flows", labelKey: "flows", icon: Workflow, beta: true },
      { href: "/agents", labelKey: "aiAgents", icon: Bot },
    ],
  },
  {
    labelKey: "groupGeneral",
    items: [{ href: "/settings", labelKey: "settings", icon: Settings }],
  },
];

function isActivePath(pathname: string, item: NavItem): boolean {
  if (item.exact || item.href === "/dashboard") return pathname === item.href;
  if (pathname === item.href || pathname.startsWith(item.href + "/")) return true;
  return false;
}

interface SidebarProps {
  /** Controlled on mobile by the Header's hamburger button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
  /** Desktop only: shrink to an icon rail. The mobile drawer ignores it. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  /** Unread conversations, counted once by the shell (see BottomNav). */
  totalUnread?: number;
  /** Unread notifications, counted once by the shell (see Header). */
  unreadNotifications?: number;
}

import { useTranslations } from "next-intl";

export function Sidebar({
  open = false,
  onClose,
  collapsed = false,
  onToggleCollapsed,
  totalUnread = 0,
  unreadNotifications = 0,
}: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, profileLoading, account, accountRole, signOut } = useAuth();
  // Only surface the account-name strip when it actually carries
  // information. A solo user's personal account is named after them
  // (the 017 signup trigger seeds it from `full_name`), so showing it
  // here would just duplicate the user name in the footer below. Once
  // the account is renamed or the user joins a shared account, the
  // name diverges and the strip becomes meaningful — that's the signal
  // we gate on. Wait for the profile fetch to settle first, otherwise
  // the strip flashes in once the row resolves (a layout jump).
  // Classes that only apply to the desktop rail, so the mobile drawer
  // always shows the full sidebar whatever was saved.
  const hideOnRail = collapsed ? "lg:hidden" : "";

  const showAccountStrip =
    !profileLoading &&
    !!account?.name &&
    account.name !== profile?.full_name;

  // Close the drawer when route changes — users opened it to navigate,
  // so once they pick a destination the drawer should get out of the way.
  useEffect(() => {
    onClose?.();
    // Only pathname drives this — onClose identity doesn't need to re-run it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open on
  // mobile. No-ops on desktop because the sidebar isn't positioned there.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop — only exists on mobile and only when open. Clicking
          it closes the drawer. Hidden from lg+ since the sidebar is
          part of the main flex row there. */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-background/70 backdrop-blur-sm transition-opacity lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <aside
        className={cn(
          // Mobile: fixed drawer that slides in from the left.
          "theme-ink fixed inset-y-0 left-0 z-40 flex h-full w-64 flex-col border-r border-sidebar-border bg-sidebar",
          "transition-transform duration-200 ease-out will-change-transform",
          open ? "translate-x-0" : "-translate-x-full",
          // Desktop: static, always visible — reset all the mobile framing.
          "lg:static lg:z-0 lg:translate-x-0 lg:transition-[width]",
          collapsed ? "lg:w-16" : "lg:w-64",
        )}
        aria-label={t("primaryNav")}
      >
        {/* Logo row. On mobile we put a close button here; on desktop the
            close button is hidden since the sidebar is always-visible. */}
        <div
          className={cn(
            "flex h-16 shrink-0 items-center justify-between gap-2 px-5",
            collapsed && "lg:justify-center lg:px-0",
          )}
        >
          <Link href="/dashboard" className={cn("flex min-w-0 items-center gap-2", hideOnRail)}>
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <MessageSquare className="h-4 w-4" />
            </div>
            <span className="truncate text-[15px] font-semibold text-foreground">
              {t("title")}
            </span>
          </Link>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? t("expandMenu") : t("collapseMenu")}
            aria-expanded={!collapsed}
            title={collapsed ? t("expandMenu") : t("collapseMenu")}
            className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:flex"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-5 w-5" />
            ) : (
              <PanelLeftClose className="h-5 w-5" />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("closeMenu")}
            className="flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Main navigation, in labelled groups */}
        <nav className={cn("flex-1 overflow-y-auto px-3 pb-4", collapsed && "lg:px-2")}>
          {navGroups.map((group, index) => (
            <div key={group.labelKey} className="mt-6 first:mt-2">
              <p
                className={cn(
                  "px-3 pb-2 text-xs text-muted-foreground",
                  hideOnRail,
                )}
              >
                {t(group.labelKey as string)}
              </p>
              {/* On the rail a thin rule stands in for the group name. */}
              {collapsed && index > 0 ? (
                <div className="mx-2 mb-2 hidden border-t border-sidebar-border lg:block" />
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const isActive = isActivePath(pathname, item);
                  const showUnreadCount = item.href === "/inbox" && totalUnread > 0;
                  // The notifications count stays visible even while the
                  // page is active — it reflects unread state, cleared by
                  // marking notifications read.
                  const showNotificationBadge =
                    item.href === "/notifications" && unreadNotifications > 0;
                  const label = t(item.labelKey as string);
                  const showRailDot =
                    collapsed && (showUnreadCount || showNotificationBadge);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={isActive ? "page" : undefined}
                        // The label is hidden on the rail, so name the link
                        // and give it a hover hint.
                        aria-label={collapsed ? label : undefined}
                        title={collapsed ? label : undefined}
                        className={cn(
                          // Taller on mobile so fingers can hit the row reliably (≥44px).
                          "relative flex h-11 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors lg:h-9",
                          collapsed && "lg:justify-center lg:px-0",
                          isActive
                            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                            : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                        )}
                      >
                        <item.icon
                          className={cn("h-4 w-4 shrink-0", isActive && "text-primary")}
                          strokeWidth={1.75}
                        />
                        <span className={cn("flex-1 truncate", hideOnRail)}>{label}</span>
                        {showRailDot ? (
                          <span
                            aria-hidden
                            className="absolute right-3 top-1.5 hidden h-2 w-2 rounded-full bg-primary ring-2 ring-sidebar lg:block"
                          />
                        ) : null}
                        {item.beta && (
                          <span
                            aria-label={t("beta")}
                            className={cn("text-xs text-muted-foreground", hideOnRail)}
                          >
                            {t("beta")}
                          </span>
                        )}
                        {showUnreadCount && (
                          <span
                            aria-label={t("unreadConversations", { count: totalUnread })}
                            className={cn("font-mono text-xs text-primary tabular-nums", hideOnRail)}
                          >
                            {totalUnread > 99 ? "99+" : totalUnread}
                          </span>
                        )}
                        {showNotificationBadge && (
                          <span
                            aria-label={t("unreadNotifications", { count: unreadNotifications })}
                            className={cn("font-mono text-xs text-muted-foreground tabular-nums", hideOnRail)}
                          >
                            {unreadNotifications > 9 ? "9+" : unreadNotifications}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        {/* User section */}
        <div className={cn("shrink-0 border-t border-sidebar-border p-3", collapsed && "lg:px-2")}>
          {/* Account name display — surfaced only when the account
              name differs from the user's own name (see
              `showAccountStrip`). For a default solo account the two
              match, so we hide it to avoid duplicating the user name
              below; for renamed or shared accounts it tells the user
              which account they're acting in. */}
          {showAccountStrip && account?.name ? (
            <div className={cn("mb-2 flex items-center gap-2 px-3 text-xs text-muted-foreground", hideOnRail)}>
              <UsersRound className="size-3.5 shrink-0" />
              {/* `title=` exposes the full name on hover when it
                  gets truncated (long account names + narrow
                  sidebars). Cheap a11y win. */}
              <span className="truncate" title={account.name}>
                {account.name}
              </span>
              {accountRole ? (
                // Always render the chip — owners used to be
                // invisible here, which made them indistinguishable
                // from admins at a glance. Now everyone sees their
                // role (with a colour cue) regardless of tier.
                (() => {
                  const meta = ROLE_CHIP[accountRole];
                  const Icon = meta.icon;
                  return (
                    <span
                      className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${meta.className}`}
                    >
                      <Icon className="size-3" />
                      {t(meta.labelKey as string)}
                    </span>
                  );
                })()
              ) : null}
            </div>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger
              title={collapsed ? (profile?.full_name ?? profile?.email ?? undefined) : undefined}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors hover:bg-muted/60 focus:bg-muted/60 focus:outline-none data-popup-open:bg-muted/60",
                collapsed && "lg:justify-center lg:px-0",
              )}
            >
              <Avatar className="size-8 shrink-0">
                {profile?.avatar_url ? (
                  <AvatarImage
                    src={profile.avatar_url}
                    alt={profile.full_name ?? t("defaultAvatar")}
                  />
                ) : null}
                <AvatarFallback className="bg-muted text-xs font-medium text-muted-foreground">
                  {profile?.full_name?.charAt(0)?.toUpperCase() ??
                    profile?.email?.charAt(0)?.toUpperCase() ??
                    "U"}
                </AvatarFallback>
              </Avatar>
              <div className={cn("min-w-0 flex-1", hideOnRail)}>
                <p className="truncate text-sm font-medium text-foreground">
                  {profile?.full_name ?? t("defaultUser")}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {profile?.email ?? ""}
                </p>
              </div>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align={collapsed ? "start" : "end"}
              side="top"
              sideOffset={6}
              className="min-w-56 bg-popover text-popover-foreground ring-border"
            >
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=profile"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <User className="size-4" />
                {t("menuProfile")}
              </DropdownMenuItem>
              <DropdownMenuItem
                render={
                  <Link
                    href="/settings?tab=whatsapp"
                    onClick={onClose}
                    className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
                  />
                }
              >
                <Settings className="size-4" />
                {t("menuSettings")}
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border" />
              <DropdownMenuItem
                onClick={signOut}
                className="text-popover-foreground focus:bg-accent focus:text-accent-foreground"
              >
                <LogOut className="size-4" />
                {t("menuSignOut")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>
    </>
  );
}
