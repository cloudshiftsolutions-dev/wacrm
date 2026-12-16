"use client";

import { DocumentsPanel } from "@/components/documents/documents-panel";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { APP_CURRENCY } from "@/lib/currency";
import { contactSearchFilter } from "@/lib/contacts/search-filter";
import {
  CONTACT_PICKER_LIMIT,
  withSelectedContact,
} from "@/lib/contacts/contact-picker";
import type {
  Contact,
  Conversation,
  Deal,
  DealStatus,
  PipelineStage,
  Profile,
} from "@/types";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Check,
  X,
  Trash2,
  MessageSquare,
  IndianRupee,
  Loader2,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";

interface DealFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal?: Deal | null;
  pipelineId: string;
  stages: PipelineStage[];
  defaultStageId?: string;
  /** Starting values for a new deal, e.g. what the AI read from a chat. */
  prefill?: DealPrefill | null;
  onSaved: () => void;
}

export interface DealPrefill {
  title: string;
  value: number;
  notes: string;
  expected_close_date: string | null;
  stage_id: string | null;
  contact: Contact | null;
}

export function DealForm({
  open,
  onOpenChange,
  deal,
  pipelineId,
  stages,
  defaultStageId,
  prefill,
  onSaved,
}: DealFormProps) {
  const t = useTranslations("Pipelines.form");
  const supabase = createClient();
  const { accountId } = useAuth();

  const [title, setTitle] = useState("");
  const [value, setValue] = useState("");
  const [contactId, setContactId] = useState("");
  const [stageId, setStageId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [expectedCloseDate, setExpectedCloseDate] = useState("");
  const [notes, setNotes] = useState("");

  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [pickedContact, setPickedContact] = useState<Contact | null>(null);
  const contactSearchSeq = useRef(0);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [linkedConversation, setLinkedConversation] =
    useState<Conversation | null>(null);

  const [saving, setSaving] = useState(false);
  const [statusAction, setStatusAction] = useState<DealStatus | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Reset the form fields every time the sheet opens or its input
  // props change. This is a legitimate prop-driven sync; the rule is
  // over-cautious here, hence the block-level disable.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    if (!open) return;
    setConfirmDelete(false);
    setContactSearch("");
    setPickedContact(deal?.contact ?? prefill?.contact ?? null);
    if (deal) {
      setTitle(deal.title);
      setValue(String(deal.value ?? ""));
      // contact_id is nullable when the contact has been deleted
      // (migration 004: ON DELETE SET NULL). "" means "no selection".
      setContactId(deal.contact_id ?? "");
      setStageId(deal.stage_id);
      setAssignedTo(deal.assigned_to ?? "");
      setExpectedCloseDate(deal.expected_close_date ?? "");
      setNotes(deal.notes ?? "");
    } else {
      setTitle(prefill?.title ?? "");
      setValue(prefill?.value ? String(prefill.value) : "");
      setContactId(prefill?.contact?.id ?? "");
      setStageId(prefill?.stage_id || defaultStageId || stages[0]?.id || "");
      setAssignedTo("");
      setExpectedCloseDate(prefill?.expected_close_date ?? "");
      setNotes(prefill?.notes ?? "");
    }
  }, [open, deal, defaultStageId, stages, prefill]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Load supporting data once the sheet is open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      const p = await supabase.from("profiles").select("*").order("full_name");
      if (cancelled) return;
      setProfiles((p.data ?? []) as Profile[]);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, supabase]);

  useEffect(() => {
    if (!open || !accountId) return;
    const seq = ++contactSearchSeq.current;
    const timer = setTimeout(async () => {
      let query = supabase
        .from("contacts")
        .select("*")
        .eq("account_id", accountId)
        .order("name")
        .limit(CONTACT_PICKER_LIMIT);
      const filter = contactSearchFilter(contactSearch);
      if (filter) query = query.or(filter);
      const { data, error } = await query;
      if (seq !== contactSearchSeq.current || error) return;
      setContacts((data ?? []) as Contact[]);
    }, contactSearch ? 250 : 0);
    return () => clearTimeout(timer);
  }, [open, accountId, contactSearch, supabase]);

  const contactOptions = withSelectedContact(
    contacts,
    contacts.find((c) => c.id === contactId) ??
      (pickedContact?.id === contactId ? pickedContact : null),
  );

  // Fetch linked conversation for the selected contact (newest open one).
  // Clearing on no-selection is sync with prop state; the populated
  // case runs setLinkedConversation inside the async fetch callback.
  useEffect(() => {
    if (!open || !contactId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLinkedConversation(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from("conversations")
        .select("*")
        .eq("contact_id", contactId)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (cancelled) return;
      setLinkedConversation((data as Conversation | null) ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, contactId, supabase]);

  async function handleSave() {
    if (!title.trim() || !contactId || !stageId) {
      toast.error(t("toastRequired"));
      return;
    }
    setSaving(true);

    const payload = {
      title: title.trim(),
      value: parseFloat(value) || 0,
      currency: APP_CURRENCY,
      contact_id: contactId,
      pipeline_id: pipelineId,
      stage_id: stageId,
      assigned_to: assignedTo || null,
      notes: notes.trim() || null,
      expected_close_date: expectedCloseDate || null,
    };

    if (deal) {
      const { error } = await supabase
        .from("deals")
        .update(payload)
        .eq("id", deal.id);
      if (error) {
        toast.error(t("toastFailedSave"));
        setSaving(false);
        return;
      }
    } else {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) {
        toast.error(t("toastNotSignedIn"));
        setSaving(false);
        return;
      }
      if (!accountId) {
        toast.error(t("toastNotLinked"));
        setSaving(false);
        return;
      }
      const { error } = await supabase
        .from("deals")
        .insert({ ...payload, user_id: user.id, account_id: accountId, status: "open" });
      if (error) {
        toast.error(t("toastFailedCreate"));
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    toast.success(deal ? t("toastUpdated") : t("toastCreated"));
    onOpenChange(false);
    onSaved();
  }

  async function handleStatusChange(status: DealStatus) {
    if (!deal) return;
    setStatusAction(status);
    const { error } = await supabase
      .from("deals")
      .update({ status })
      .eq("id", deal.id);
    setStatusAction(null);
    if (error) {
      toast.error(t("toastFailedStatus"));
      return;
    }
    toast.success(
      status === "won" ? t("toastMarkedWon") : status === "lost" ? t("toastMarkedLost") : t("toastReopened"),
    );
    onOpenChange(false);
    onSaved();
  }

  async function handleDelete() {
    if (!deal) return;
    setDeleting(true);
    const { error } = await supabase.from("deals").delete().eq("id", deal.id);
    setDeleting(false);
    if (error) {
      toast.error(t("toastFailedDelete"));
      return;
    }
    toast.success(t("toastDeleted"));
    setConfirmDelete(false);
    onOpenChange(false);
    onSaved();
  }

  const sortedStages = [...stages].sort((a, b) => a.position - b.position);
  const inputCls =
    "h-9 rounded-[10px] border-border bg-background text-foreground placeholder:text-muted-foreground";
  const selectCls =
    "h-9 w-full rounded-[10px] border border-border bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";
  const labelCls = "text-[13px] font-normal text-muted-foreground";
  const optional = (
    <span className="text-muted-foreground/70">· {t("optional")}</span>
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full border-border bg-popover p-0 text-popover-foreground sm:max-w-[440px]"
      >
        <div className="flex h-full flex-col">
          <SheetHeader className="border-b border-border px-6 py-5">
            <SheetTitle className="text-[17px] font-medium text-popover-foreground">
              {deal ? t("editDeal") : t("newDeal")}
            </SheetTitle>
          </SheetHeader>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="grid gap-1.5">
              <Label className={labelCls}>{t("title")}</Label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("titlePlaceholder")}
                className={inputCls}
              />
            </div>

            <div className="grid gap-1.5">
              <Label className={labelCls}>{t("contact")}</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={contactSearch}
                  onChange={(e) => setContactSearch(e.target.value)}
                  placeholder={t("searchContacts")}
                  className={`${inputCls} pl-8`}
                />
              </div>
              <div
                role="listbox"
                aria-label={t("contact")}
                className="max-h-52 overflow-y-auto rounded-[10px] border border-border"
              >
                {contactOptions.length === 0 ? (
                  <p className="px-3 py-3 text-[13px] text-muted-foreground">
                    {t("selectContact")}
                  </p>
                ) : (
                  contactOptions.map((c) => {
                    const selected = c.id === contactId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          setContactId(c.id);
                          setPickedContact(c);
                        }}
                        className={`flex w-full items-center gap-2.5 border-t border-border/60 px-3 py-2 text-left transition-colors first:border-t-0 ${
                          selected ? "bg-muted" : "hover:bg-muted/60"
                        }`}
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground">
                          {(c.name || c.phone || "?").trim().charAt(0).toUpperCase()}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm text-foreground">
                            {c.name || c.phone}
                          </span>
                          {c.name && c.phone && (
                            <span className="block truncate text-xs text-muted-foreground tabular-nums">
                              {c.phone}
                            </span>
                          )}
                        </span>
                        {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                      </button>
                    );
                  })
                )}
              </div>

              {linkedConversation && (
                <Link
                  href={`/inbox?c=${linkedConversation.id}`}
                  className="inline-flex items-center gap-1.5 self-start text-xs text-muted-foreground transition-colors hover:text-foreground"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {t("linkToConversation")}
                </Link>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label className={labelCls}>{t("value")}</Label>
                <div className="relative">
                  <IndianRupee className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="number"
                    inputMode="decimal"
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="0"
                    className={`${inputCls} pl-7 tabular-nums`}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label className={labelCls}>
                  {t("expectedCloseDate")}
                  {optional}
                </Label>
                <Input
                  type="date"
                  value={expectedCloseDate}
                  onChange={(e) => setExpectedCloseDate(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label className={labelCls}>{t("stage")}</Label>
              <div role="radiogroup" aria-label={t("stage")} className="flex flex-wrap gap-1.5">
                {sortedStages.map((s) => {
                  const on = s.id === stageId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setStageId(s.id)}
                      className={`inline-flex h-8 items-center gap-1.5 rounded-[10px] border px-2.5 text-[13px] transition-colors ${
                        on
                          ? "border-foreground/20 bg-muted text-foreground"
                          : "border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span
                        aria-hidden
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label className={labelCls}>{t("assignedTo")}</Label>
              <select
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className={selectCls}
              >
                <option value="">{t("unassigned")}</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name || p.email}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid gap-1.5">
              <Label className={labelCls}>
                {t("notes")}
                {optional}
              </Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("notesPlaceholder")}
                className="min-h-[88px] rounded-[10px] border-border bg-background text-foreground"
              />
            </div>

            {deal && (
              <div className="grid gap-1.5">
                <Label className={labelCls}>{t("status")}</Label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleStatusChange("won")}
                    disabled={!!statusAction || deal.status === "won"}
                    className="h-9 flex-1 rounded-[10px] border-border bg-transparent text-foreground hover:bg-muted"
                  >
                    {statusAction === "won" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <Check className="mr-1 h-4 w-4 text-primary" />
                        {t("markAsWon")}
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleStatusChange("lost")}
                    disabled={!!statusAction || deal.status === "lost"}
                    className="h-9 flex-1 rounded-[10px] border-border bg-transparent text-foreground hover:bg-muted"
                  >
                    {statusAction === "lost" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <>
                        <X className="mr-1 h-4 w-4 text-destructive" />
                        {t("markAsLost")}
                      </>
                    )}
                  </Button>
                </div>
                {deal.status && deal.status !== "open" && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => handleStatusChange("open")}
                    disabled={!!statusAction}
                    className="w-full text-muted-foreground hover:text-foreground"
                  >
                    {t("reopenDeal")}
                  </Button>
                )}
              </div>
            )}

            {deal && (
              <div>
                <p className="mb-2 text-sm font-medium text-popover-foreground">
                  {t("documents")}
                </p>
                <DocumentsPanel target={{ type: "deal", id: deal.id, label: deal.title }} />
                <p className="mt-2 text-xs text-muted-foreground">{t("documentsHint")}</p>
              </div>
            )}

            {deal &&
              (confirmDelete ? (
                <div className="flex items-center justify-between gap-2 rounded-[10px] border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs">
                  <span className="text-foreground">{t("deletePrompt")}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleting}
                      className="rounded-md px-2 py-1 text-muted-foreground hover:bg-muted"
                    >
                      {t("cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={handleDelete}
                      disabled={deleting}
                      className="rounded-md bg-destructive px-2 py-1 font-medium text-white hover:bg-destructive/90 disabled:opacity-50"
                    >
                      {deleting ? t("deleting") : t("confirm")}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("deleteDeal")}
                </button>
              ))}
          </div>

          <div className="flex gap-2 border-t border-border px-6 py-4">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-9 flex-1 rounded-[10px] border-border bg-transparent text-foreground hover:bg-muted"
            >
              {t("cancel")}
            </Button>
            <Button
              onClick={handleSave}
              disabled={saving || !title.trim() || !contactId || !stageId}
              className="h-9 flex-1 rounded-[10px] bg-foreground text-background hover:bg-foreground/90"
            >
              {saving ? t("saving") : deal ? t("saveChanges") : t("createDeal")}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
