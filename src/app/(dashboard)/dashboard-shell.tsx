"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { BottomNav } from "@/components/layout/bottom-nav";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";

const SIDEBAR_COLLAPSED_KEY = "wacrm.sidebarCollapsed";

// Pages laid out as fixed panels that fill the screen: the page itself
// never scrolls, only the panels inside it do.
const FIT_SCREEN_PATHS = ["/inbox", "/contacts", "/pipelines", "/email", "/settings", "/agents", "/automations", "/flows", "/broadcasts"];
// Pages that lay out their own full-bleed sections, with no page padding.
const FLUSH_PATHS = ["/dashboard"];
function isFitScreen(pathname: string) {
  return FIT_SCREEN_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const fitScreen = isFitScreen(pathname);
  const flush = FLUSH_PATHS.includes(pathname);
  const t = useTranslations("DashboardShell");
  // One realtime subscription per count, shared by the sidebar, the top
  // bar and the phone bottom bar (Supabase refuses two channels with the
  // same name on one client).
  const totalUnread = useTotalUnread();
  const unreadNotifications = useUnreadNotifications();

  // Sidebar drawer state — only used on mobile. On lg+ the sidebar is
  // always visible and this stays at `false` (ignored by the component).
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  // Desktop only: the sidebar can shrink to an icon rail. Starts expanded
  // to match the server render, then restores the saved choice after
  // mount (reading storage in the initializer would break hydration).
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useEffect(() => {
    try {
      // One-off restore after mount; see the hydration note above.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSidebarCollapsed(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true");
    } catch {
      // localStorage can throw in private-browsing / sandboxed contexts.
    }
  }, []);
  // Settings has its own section menu, so the app sidebar shrinks to an
  // icon rail there. Expanding it on Settings lasts until you leave.
  const onSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  const [expandedOnSettings, setExpandedOnSettings] = useState(false);
  useEffect(() => {
    // Reset the per-visit override whenever you leave Settings.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!onSettings) setExpandedOnSettings(false);
  }, [onSettings]);
  const effectiveCollapsed = onSettings ? !expandedOnSettings : sidebarCollapsed;
  const toggleSidebarCollapsed = useCallback(() => {
    if (onSettings) {
      setExpandedOnSettings((prev) => !prev);
      return;
    }
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
      } catch {
        // Persistence is best-effort.
      }
      return next;
    });
  }, [onSettings]);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    // h-dvh, not h-screen: on phones and tablets 100vh is taller than the
    // visible area (address bar, keyboard), which let the whole page scroll
    // and moved the inbox title and message box.
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      <PresenceHeartbeat />
      {/* Desktop alerts for new customer messages (opt-in via Settings →
          Your profile). Headless — renders nothing. */}
      <BrowserNotificationsListener />
      <Sidebar
        open={sidebarOpen}
        onClose={closeSidebar}
        collapsed={effectiveCollapsed}
        onToggleCollapsed={toggleSidebarCollapsed}
        totalUnread={totalUnread}
        unreadNotifications={unreadNotifications}
      />
      <div className="flex flex-1 flex-col overflow-hidden">
        <Header
          onOpenSidebar={() => setSidebarOpen(true)}
          unreadNotifications={unreadNotifications}
        />
        {/* Every page is one panel that fills the area edge to edge, like the
            inbox: no grey frame, gap or rounded edge around it. The spacing
            is inside the panel, so text never touches the sidebar. */}
        <main
          className={
            fitScreen
              ? // Leaves room for the phone bottom bar, which floats over the page.
                "flex min-h-0 flex-1 flex-col overflow-hidden pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0"
              : flush
                ? "flex-1 overflow-y-auto bg-border pb-24 lg:pb-0"
                : // Extra bottom room on phones for the bottom bar that floats over the page.
                  "flex-1 overflow-y-auto bg-card px-4 pt-4 pb-24 sm:px-6 sm:pt-6 lg:pb-6"
          }
        >
          {/* Above every page: writes are being rejected and here's why.
              Renders nothing unless the account/role failed to resolve. */}
          <AccountAccessAlert />
          {children}
        </main>
      </div>
      <BottomNav onOpenMenu={() => setSidebarOpen(true)} totalUnread={totalUnread} />
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <DashboardShellInner>{children}</DashboardShellInner>
    </AuthProvider>
  );
}
