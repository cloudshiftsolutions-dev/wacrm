"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ClipboardList,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
  { href: "/inbox", labelKey: "inbox", icon: MessageSquare },
  { href: "/genesis/orders", labelKey: "orders", icon: ClipboardList },
  { href: "/contacts", labelKey: "contacts", icon: Users },
] as const;

/**
 * Phone-only tab bar for the four places people go most. "More" opens
 * the full sidebar drawer for everything else. Hidden from lg up, where
 * the sidebar is always on screen.
 */
export function BottomNav({
  onOpenMenu,
  totalUnread,
}: {
  onOpenMenu: () => void;
  totalUnread: number;
}) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("primaryNav")}
      className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
    >
      {ITEMS.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium",
              active ? "text-primary" : "text-muted-foreground",
            )}
          >
            <item.icon className="h-[22px] w-[22px]" />
            {t(item.labelKey)}
            {item.href === "/inbox" && totalUnread > 0 ? (
              <span className="absolute left-1/2 top-2 ml-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-status-serious px-1 text-[10px] font-semibold text-white">
                {totalUnread > 99 ? "99+" : totalUnread}
              </span>
            ) : null}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={onOpenMenu}
        className="flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium text-muted-foreground"
      >
        <Menu className="h-[22px] w-[22px]" />
        {t("more")}
      </button>
    </nav>
  );
}
