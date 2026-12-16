"use client";

import { useCallback, useEffect, useState } from "react";
import { List, Loader2, MoreVertical, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { SettingsPanelHead } from "./settings-panel-head";
import {
  SettingsList,
  SettingsPanel,
  settingsGhostButtonClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
} from "./settings-layout";
import {
  InteractiveBuilder,
  blankButtonsPayload,
} from "@/components/interactive/interactive-builder";
import {
  interactivePayloadPreviewText,
  type InteractiveMessagePayload,
} from "@/lib/whatsapp/interactive";
import type { QuickReply, QuickReplyKind } from "@/types";

interface DraftState {
  id?: string;
  title: string;
  kind: QuickReplyKind;
  content_text: string;
  interactive_payload: InteractiveMessagePayload;
}

function emptyDraft(): DraftState {
  return {
    title: "",
    kind: "text",
    content_text: "",
    interactive_payload: blankButtonsPayload(),
  };
}

export function QuickRepliesManager() {
  const t = useTranslations("Settings.quickReplies");
  // Row-menu and preview labels shared with other screens.
  const tApp = useTranslations();
  const locale = useLocale();
  const [items, setItems] = useState<QuickReply[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<DraftState | null>(null);
  const [saving, setSaving] = useState(false);
  // Reply shown in the preview pane; falls back to the first row.
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/quick-replies", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (res.ok) setItems((data.quick_replies as QuickReply[]) ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => setDraft(emptyDraft());
  const openEdit = (qr: QuickReply) =>
    setDraft({
      id: qr.id,
      title: qr.title,
      kind: qr.kind,
      content_text: qr.content_text ?? "",
      interactive_payload:
        qr.interactive_payload ?? blankButtonsPayload(),
    });

  const save = useCallback(async () => {
    if (!draft) return;
    if (!draft.title.trim()) {
      toast.error(t("nameRequired"));
      return;
    }
    const payload =
      draft.kind === "interactive"
        ? { title: draft.title, kind: "interactive", interactive_payload: draft.interactive_payload }
        : { title: draft.title, kind: "text", content_text: draft.content_text };

    setSaving(true);
    try {
      const res = await fetch(
        draft.id ? `/api/quick-replies/${draft.id}` : "/api/quick-replies",
        {
          method: draft.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? t("saveError"));
        return;
      }
      toast.success(draft.id ? t("updated") : t("created"));
      setDraft(null);
      await load();
    } catch {
      toast.error(t("saveError"));
    } finally {
      setSaving(false);
    }
  }, [draft, load, t]);

  const remove = useCallback(
    async (id: string) => {
      if (!window.confirm(t("deleteConfirm"))) return;
      const res = await fetch(`/api/quick-replies/${id}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error(t("deleteError"));
        return;
      }
      await load();
    },
    [load, t],
  );

  const selected = items.find((qr) => qr.id === selectedId) ?? items[0] ?? null;
  const moreLabel = tApp("Inbox.composer.moreActions");

  return (
    <SettingsPanel>
      <SettingsPanelHead
        title={t("title")}
        description={t("description")}
        action={
          <Button onClick={openCreate} className={settingsPrimaryButtonClass}>
            <Plus className="size-4" strokeWidth={1.5} />
            {t("new")}
          </Button>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <p className="mt-6 rounded-[12px] border border-dashed border-border px-6 py-12 text-center text-[13px] text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <div className="grid items-start gap-8 pt-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <SettingsList>
            {items.map((qr) => {
              const isSelected = selected?.id === qr.id;
              const previewText =
                qr.kind === "interactive" && qr.interactive_payload
                  ? interactivePayloadPreviewText(qr.interactive_payload)
                  : qr.content_text;
              return (
                <div
                  key={qr.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(qr.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(qr.id);
                    }
                  }}
                  className={cn(
                    "flex cursor-pointer items-center gap-3.5 px-4 py-3.5 outline-none transition-colors focus-visible:bg-muted/60",
                    isSelected ? "bg-muted/60" : "hover:bg-foreground/[0.02]",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">{qr.title}</p>
                    {previewText ? (
                      <p className="mt-0.5 truncate text-[13px] text-muted-foreground">
                        {previewText}
                      </p>
                    ) : null}
                  </div>
                  <span className="inline-flex h-[22px] shrink-0 items-center rounded-md border border-border px-2 text-xs whitespace-nowrap text-muted-foreground">
                    {qr.kind === "interactive" ? t("kindInteractive") : t("kindText")}
                  </span>
                  <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={moreLabel}
                        className="grid size-7 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
                      >
                        <MoreVertical className="size-4" strokeWidth={1.5} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-40">
                        <DropdownMenuItem onClick={() => openEdit(qr)}>
                          <Pencil className="size-4" strokeWidth={1.5} />
                          {tApp("Settings.templates.edit")}
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => remove(qr.id)}>
                          <Trash2 className="size-4" strokeWidth={1.5} />
                          {tApp("Settings.templates.delete")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              );
            })}
          </SettingsList>

          {selected ? (
            <div className="min-w-0">
              <p className="mb-2 truncate text-xs text-muted-foreground">
                {tApp("Interactive.preview")} · {selected.title}
              </p>
              <QuickReplyPreview reply={selected} locale={locale} />
            </div>
          ) : null}
        </div>
      )}

      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="rounded-[12px] border-border bg-popover sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-medium text-popover-foreground">{draft?.id ? t("edit") : t("new")}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="max-h-[70vh] space-y-3 overflow-y-auto">
              <div>
                <label className="mb-1.5 block text-[13px] text-muted-foreground">{t("nameLabel")}</label>
                <Input
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder={t("namePlaceholder")}
                  className={settingsInputClass}
                />
              </div>
              <div className="flex gap-2">
                <KindTab
                  active={draft.kind === "text"}
                  label={t("kindText")}
                  onClick={() => setDraft({ ...draft, kind: "text" })}
                />
                <KindTab
                  active={draft.kind === "interactive"}
                  label={t("kindInteractive")}
                  onClick={() => setDraft({ ...draft, kind: "interactive" })}
                />
              </div>
              {draft.kind === "text" ? (
                <Textarea
                  value={draft.content_text}
                  onChange={(e) => setDraft({ ...draft, content_text: e.target.value })}
                  placeholder={t("textPlaceholder")}
                  className={cn(settingsInputClass, "h-auto min-h-28 py-2")}
                />
              ) : (
                <InteractiveBuilder
                  value={draft.interactive_payload}
                  onChange={(p) => setDraft({ ...draft, interactive_payload: p })}
                />
              )}
            </div>
          )}
          <DialogFooter className="border-border bg-popover">
            <Button
              variant="ghost"
              onClick={() => setDraft(null)}
              disabled={saving}
              className={settingsGhostButtonClass}
            >
              {t("cancel")}
            </Button>
            <Button onClick={save} disabled={saving} className={settingsPrimaryButtonClass}>
              {saving && <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />}
              {t("save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsPanel>
  );
}

function KindTab({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        active
          ? "h-9 flex-1 rounded-[8px] border border-foreground/30 bg-muted px-3 text-sm text-foreground"
          : "h-9 flex-1 rounded-[8px] border border-border bg-transparent px-3 text-sm text-muted-foreground transition-colors hover:text-foreground"
      }
    >
      {label}
    </button>
  );
}

/* WhatsApp-style preview of a quick reply, light and dark like the phone. */
function QuickReplyPreview({ reply, locale }: { reply: QuickReply; locale: string }) {
  const stamp = new Date(reply.updated_at || reply.created_at);
  const time = Number.isNaN(stamp.getTime())
    ? ""
    : new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(stamp);
  const payload = reply.kind === "interactive" ? reply.interactive_payload : null;
  const body = payload ? payload.body : reply.content_text ?? "";
  const buttons =
    payload?.kind === "buttons"
      ? payload.buttons.map((b) => b.title)
      : payload?.kind === "list"
        ? [payload.button_label]
        : [];
  return (
    <div className="rounded-[12px] bg-[#efeae2] p-4 dark:bg-[#0b141a]">
      <div className="max-w-[300px] rounded-[8px] bg-white px-3 py-2.5 text-[13px] leading-[19px] text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] dark:bg-[#1f2c34] dark:text-[#e9edef] dark:shadow-none">
        {payload?.header ? <p className="mb-1 font-medium">{payload.header}</p> : null}
        <p className="break-words whitespace-pre-wrap">{body}</p>
        {payload?.footer ? (
          <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">{payload.footer}</p>
        ) : null}
        {time ? (
          <span className="mt-1 block text-right text-[11px] text-[#667781] dark:text-[#8696a0]">
            {time}
          </span>
        ) : null}
        {buttons.map((label, i) => (
          <div
            key={i}
            className={cn(
              "-mx-3 flex items-center justify-center gap-1.5 border-t border-black/10 px-2 py-2 text-center text-[#027eb5] dark:border-white/[0.08] dark:text-[#53bdeb]",
              i === 0 && "mt-2",
              i === buttons.length - 1 && "-mb-2.5",
            )}
          >
            {payload?.kind === "list" ? <List className="size-4" strokeWidth={1.5} /> : null}
            {label || "…"}
          </div>
        ))}
      </div>
    </div>
  );
}
