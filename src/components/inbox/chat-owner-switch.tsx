"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, MessageSquare, Store } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  canManageGenesisChats,
  getChatOwner,
  setChatOwner,
  type ChatOwner,
  type ChatOwnerState,
} from "@/lib/genesis/chat-owner";
import { cn } from "@/lib/utils";

const ICON = { crm: MessageSquare, genesis: Store } as const;

/**
 * Chooses who answers a chat: the CRM or the Genesis sales agent.
 *
 * Renders nothing unless Genesis is connected, this person's Genesis
 * role may manage chats, and Genesis knows the routing API, so accounts
 * without Genesis never see it.
 *
 * Passing `conversationId` also keeps the CRM's own AI in step: it is
 * paused on a chat given to Genesis, and resumed on a chat given back
 * to the CRM when no teammate is assigned to it.
 */
export function ChatOwnerSwitch({
  phone,
  conversationId,
  assignedAgentId,
  className,
}: {
  phone: string;
  conversationId?: string;
  assignedAgentId?: string | null;
  className?: string;
}) {
  const t = useTranslations("Inbox.chatOwner");
  const [loaded, setLoaded] = useState<{ phone: string; state: ChatOwnerState } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!phone) return;
    const controller = new AbortController();
    void canManageGenesisChats()
      .then((ok) => (ok ? getChatOwner(phone, controller.signal) : null))
      .then(
        (state) => {
          if (!controller.signal.aborted && state) setLoaded({ phone, state });
        },
        // Not connected, an older Genesis without this route, or offline:
        // the switch simply does not appear.
        () => undefined
      );
    return () => controller.abort();
  }, [phone]);

  // A result for another chat must never show on this one.
  const state = loaded?.phone === phone ? loaded.state : null;
  if (!state) return null;

  const change = async (owner: ChatOwner) => {
    if (owner === state.owner || saving) return;
    setSaving(true);
    try {
      const next = await setChatOwner(phone, owner);
      setLoaded({ phone, state: next });
      if (conversationId && (owner === "genesis" || !assignedAgentId)) {
        // Best effort: the owner is already saved in Genesis.
        await fetch(`/api/ai/autoreply/${conversationId}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paused: owner === "genesis" }),
        }).catch(() => undefined);
      }
      toast.success(owner === "genesis" ? t("nowGenesis") : t("nowCrm"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("failed"));
    } finally {
      setSaving(false);
    }
  };

  const Icon = ICON[state.owner];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={saving}
        aria-label={t("label")}
        title={t("label")}
        className={cn(
          "inline-flex h-7 items-center justify-center gap-1 rounded-md px-2 text-xs hover:bg-muted disabled:opacity-50",
          state.owner === "genesis" ? "text-primary" : "text-muted-foreground",
          className
        )}
      >
        <Icon className="h-3 w-3" />
        <span className="hidden sm:inline">{t(state.owner)}</span>
        <ChevronDown className="h-3 w-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 border-border bg-popover">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t("label")}</DropdownMenuLabel>
          {(["crm", "genesis"] as const).map((owner) => {
            const OwnerIcon = ICON[owner];
            return (
              <DropdownMenuItem
                key={owner}
                onClick={() => void change(owner)}
                className="items-start text-sm"
              >
                <OwnerIcon className="mt-0.5 h-4 w-4" />
                <span className="flex-1">
                  <span className="block font-medium">{t(owner)}</span>
                  <span className="block text-xs text-muted-foreground">{t(`${owner}Hint`)}</span>
                </span>
                {state.owner === owner && <Check className="mt-0.5 h-3 w-3" />}
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuGroup>
        {!state.routing_enabled && (
          <p className="border-t border-border px-2 pt-2 pb-1 text-xs text-muted-foreground">
            {t("routingOff")}
          </p>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
