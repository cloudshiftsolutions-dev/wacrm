"use client";

import { useState, useEffect, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { formatCurrency } from "@/lib/currency";
import { canSendMessages } from "@/lib/auth/roles";
import { cn } from "@/lib/utils";
import type { Contact, Deal, ContactNote, Tag } from "@/types";
import {
  Phone,
  Mail,
  Copy,
  Check,
  User,
  Tag as TagIcon,
  IndianRupee,
  StickyNote,
  Plus,
  X,
  ChevronUp,
  FolderOpen,
} from "lucide-react";
import { DocumentsPanel } from "@/components/documents/documents-panel";
import { WhatsAppBadge } from "./whatsapp-badge";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ScrollArea } from "@/components/ui/scroll-area";
import { format } from "date-fns";
import { useLocale, useTranslations } from "next-intl";
import { getDateLocale } from "@/i18n/date-locale";
import { contactHandle } from "@/lib/whatsapp/wa-identity";
import { addContactTag, deleteContactTag } from "@/lib/contacts/tag-api";

interface ContactSidebarProps {
  contact: Contact | null;
  /** Hides the panel (the same toggle as in the thread header). */
  onClose?: () => void;
}

/** A titled block of the panel that folds away, like the mockup's About. */
function PanelSection({
  title,
  icon,
  action,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="border-t border-border px-5 py-4 first:border-t-0">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm font-semibold text-foreground"
        >
          {icon}
          <span className="truncate">{title}</span>
        </button>
        {action}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-hidden
          tabIndex={-1}
          className="text-muted-foreground hover:text-foreground"
        >
          <ChevronUp
            className={cn("h-4 w-4 transition-transform", !open && "rotate-180")}
          />
        </button>
      </div>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-0.5 break-words text-sm text-foreground">{children}</div>
    </div>
  );
}

const ROUND_ACTION =
  "flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-xs transition-colors hover:bg-muted";

export function ContactSidebar({ contact, onClose }: ContactSidebarProps) {
  const tSidebar = useTranslations("Inbox.sidebar");
  const dateLocale = getDateLocale(useLocale());
  const tThread = useTranslations("Inbox.messageThread");

  const { accountId, accountRole, defaultCurrency } = useAuth();
  const canManageContactTags = accountRole ? canSendMessages(accountRole) : false;
  const [copied, setCopied] = useState(false);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [notes, setNotes] = useState<ContactNote[]>([]);
  const [tags, setTags] = useState<(Tag & { contact_tag_id: string })[]>([]);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [savingTags, setSavingTags] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [addingNote, setAddingNote] = useState(false);

  const fetchContactData = useCallback(async () => {
    if (!contact) return;

    const supabase = createClient();

    // Fetch deals, notes, and tags in parallel
    const [dealsRes, notesRes, tagsRes, allTagsRes] = await Promise.all([
      supabase
        .from("deals")
        .select("*, stage:pipeline_stages(*)")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_notes")
        .select("*")
        .eq("contact_id", contact.id)
        .order("created_at", { ascending: false }),
      supabase
        .from("contact_tags")
        .select("id, tag_id, tags(*)")
        .eq("contact_id", contact.id),
      supabase.from("tags").select("*").order("name"),
    ]);

    if (dealsRes.data) setDeals(dealsRes.data);
    if (notesRes.data) setNotes(notesRes.data);
    if (allTagsRes.data) setAllTags(allTagsRes.data as Tag[]);
    if (tagsRes.data) {
      const mapped = tagsRes.data
        .filter((ct: Record<string, unknown>) => ct.tags)
        .map((ct: Record<string, unknown>) => ({
          ...(ct.tags as Tag),
          contact_tag_id: ct.id as string,
        }));
      setTags(mapped);
    }
  }, [contact]);

  // Load on contact change. setContactData/setTags run inside async
  // Supabase callbacks, not synchronously in the effect body.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchContactData();
  }, [fetchContactData]);

  const handleToggleTag = useCallback(async (tagId: string) => {
    if (!contact || savingTags) return;
    const assignedTag = tags.find((tag) => tag.id === tagId);
    setSavingTags(true);
    try {
      if (assignedTag) await deleteContactTag(contact.id, tagId);
      else await addContactTag(contact.id, tagId);
      await fetchContactData();
    } catch (error) {
      console.error("Failed to update contact tags from inbox:", error);
      toast.error(
        error instanceof Error ? error.message : tSidebar("tagUpdateFailed"),
      );
    } finally {
      setSavingTags(false);
    }
  }, [contact, fetchContactData, savingTags, tags, tSidebar]);

  const handleCopyPhone = useCallback(async () => {
    // Copies whatever the row displays — a BSUID-only contact has no
    // phone number to copy, but its @username still identifies them.
    const handle = contact ? contactHandle(contact) : '';
    if (!handle) return;
    await navigator.clipboard.writeText(handle);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    // Dep is the whole `contact` object (not `contact?.phone`) so the
    // React Compiler's inference agrees with the manual dep list —
    // fixes the `preserve-manual-memoization` lint error.
  }, [contact]);

  const handleAddNote = useCallback(async () => {
    if (!contact || !newNote.trim()) return;
    if (!accountId) return;
    setAddingNote(true);

    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;

    const { data, error } = await supabase
      .from("contact_notes")
      .insert({
        contact_id: contact.id,
        account_id: accountId,
        user_id: user?.id,
        note_text: newNote.trim(),
      })
      .select()
      .single();

    if (!error && data) {
      setNotes((prev) => [data, ...prev]);
      setNewNote("");
    }
    setAddingNote(false);
  }, [contact, newNote, accountId]);

  if (!contact) {
    return (
      <div className="flex h-full w-80 items-center justify-center bg-card">
        <p className="text-sm text-muted-foreground">{tThread("selectConversation")}</p>
      </div>
    );
  }

  const displayName = contact.name || contactHandle(contact);
  const initials = displayName.charAt(0).toUpperCase();

  const handle = contactHandle(contact);
  const phoneDigits = contact.phone?.replace(/[^\d+]/g, "") ?? "";

  return (
    <div className="flex h-full w-80 flex-col bg-card">
      <ScrollArea className="min-h-0 flex-1">
        {/* Who this is, with quick actions */}
        <div className="relative m-3 rounded-2xl bg-muted/50 px-4 pb-5 pt-6">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={tThread("hideContactPanel")}
              title={tThread("hideContact")}
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <div className="flex flex-col items-center text-center">
            <div className="relative">
              <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full bg-primary-soft text-2xl font-semibold text-primary ring-4 ring-card">
                {contact.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={contact.avatar_url}
                    alt={displayName}
                    className="h-20 w-20 object-cover"
                  />
                ) : (
                  initials
                )}
              </div>
              <WhatsAppBadge size="md" className="absolute bottom-0.5 right-0.5" />
            </div>
            <h3 className="mt-3 text-base font-semibold text-foreground">
              {displayName}
            </h3>
            <button
              type="button"
              onClick={handleCopyPhone}
              title={tSidebar("copy")}
              className="mt-0.5 inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <span className="truncate">{handle}</span>
              {copied ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
              ) : (
                <Copy className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>

            <div className="mt-4 flex items-center gap-3">
              {phoneDigits && (
                <a
                  href={`tel:${phoneDigits}`}
                  aria-label={tSidebar("call")}
                  title={tSidebar("call")}
                  className={ROUND_ACTION}
                >
                  <Phone className="h-4 w-4" />
                </a>
              )}
              {contact.email && (
                <a
                  href={`mailto:${contact.email}`}
                  aria-label={tSidebar("email")}
                  title={tSidebar("email")}
                  className={ROUND_ACTION}
                >
                  <Mail className="h-4 w-4" />
                </a>
              )}
              <a
                href={`/contacts/${contact.id}`}
                aria-label={tSidebar("openContact")}
                title={tSidebar("openContact")}
                className={ROUND_ACTION}
              >
                <User className="h-4 w-4" />
              </a>
            </div>
          </div>
        </div>

        <PanelSection title={tSidebar("about")}>
          <div className="space-y-3">
            <Field label={tSidebar("fullName")}>{contact.name || "—"}</Field>
            {contact.company && (
              <Field label={tSidebar("company")}>{contact.company}</Field>
            )}
            <Field label={tSidebar("phone")}>{handle || "—"}</Field>
            {contact.email && (
              <Field label={tSidebar("email")}>{contact.email}</Field>
            )}
            <Field label={tSidebar("contactSince")}>
              {format(new Date(contact.created_at), "PP", { locale: dateLocale })}
            </Field>
          </div>
        </PanelSection>

        <PanelSection
          title={tSidebar("tags")}
          icon={<TagIcon className="h-4 w-4 text-muted-foreground" />}
          action={
            <>
            {canManageContactTags && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  disabled={savingTags}
                  style={{ cursor: savingTags ? "not-allowed" : "pointer" }}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                >
                  <Plus className="h-3 w-3" />
                  {tSidebar("addTags")}
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 border-border bg-popover">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">
                      {tSidebar("availableTags")}
                    </DropdownMenuLabel>
                    {allTags.length === 0 ? (
                      <DropdownMenuItem disabled className="text-xs text-muted-foreground">
                        {tSidebar("noAvailableTags")}
                      </DropdownMenuItem>
                    ) : (
                      allTags.map((tag) => (
                        <DropdownMenuCheckboxItem
                          key={tag.id}
                          checked={tags.some((assigned) => assigned.id === tag.id)}
                          onCheckedChange={() => void handleToggleTag(tag.id)}
                          disabled={savingTags}
                          style={{ cursor: savingTags ? "default" : "pointer" }}
                          className="text-sm text-popover-foreground"
                        >
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: tag.color }}
                          />
                          <span className="truncate">{tag.name}</span>
                        </DropdownMenuCheckboxItem>
                      ))
                    )}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            </>
          }
        >
        <div className="flex flex-wrap gap-1">
          {tags.length === 0 ? (
            <p className="text-xs text-muted-foreground">{tSidebar("noTags")}</p>
          ) : (
            tags.map((tag) => (
              <span
                key={tag.contact_tag_id}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium"
                style={{
                  backgroundColor: `${tag.color}20`,
                  color: tag.color,
                }}
              >
                <span>{tag.name}</span>
                {canManageContactTags && (
                  <button
                    type="button"
                    aria-label={tSidebar("removeTag", { tag: tag.name })}
                    title={tSidebar("removeTag", { tag: tag.name })}
                    onClick={() => void handleToggleTag(tag.id)}
                    disabled={savingTags}
                    style={{ cursor: savingTags ? "default" : "pointer" }}
                    className="rounded-full opacity-70 transition-opacity hover:opacity-100 disabled:opacity-40"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))
          )}
        </div>
        </PanelSection>

        <PanelSection
          title={tSidebar("deals")}
          icon={<IndianRupee className="h-4 w-4 text-muted-foreground" />}
        >
        <div className="space-y-2">
          {deals.length === 0 ? (
            <p className="text-xs text-muted-foreground">{tSidebar("noDeals")}</p>
          ) : (
            deals.map((deal) => (
              <div
                key={deal.id}
                className="rounded-xl border border-border px-3 py-2.5"
              >
                <p className="text-sm font-medium text-foreground">
                  {deal.title}
                </p>
                <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    {formatCurrency(deal.value, deal.currency || defaultCurrency)}
                  </span>
                  {deal.stage && (
                    <span
                      className="rounded-full px-1.5 py-0.5 text-[10px]"
                      style={{
                        backgroundColor: `${deal.stage.color}20`,
                        color: deal.stage.color,
                      }}
                    >
                      {deal.stage.name}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
        </PanelSection>

        <PanelSection
          title={tSidebar("documents")}
          icon={<FolderOpen className="h-4 w-4 text-muted-foreground" />}
        >
          <DocumentsPanel
            target={{ type: "contact", id: contact.id, label: displayName }}
            limit={5}
          />
        </PanelSection>

        <PanelSection
          title={tSidebar("notes")}
          icon={<StickyNote className="h-4 w-4 text-muted-foreground" />}
        >
        <div>
          <div className="flex gap-2">
            <textarea
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder={tSidebar("addNotePlaceholder")}
              rows={2}
              className="flex-1 resize-none rounded-lg border border-border bg-muted px-3 py-2 text-xs text-foreground placeholder-muted-foreground outline-none focus:border-primary/50"
            />
            <Button
              size="sm"
              className="h-auto bg-primary px-2 hover:bg-primary/90"
              onClick={handleAddNote}
              disabled={!newNote.trim() || addingNote}
            >
              <Plus className="h-3 w-3" />
            </Button>
          </div>

          <div className="mt-2 space-y-2">
            {notes.map((note) => (
              <div
                key={note.id}
                className="rounded-xl border border-border px-3 py-2.5"
              >
                <p className="whitespace-pre-wrap text-xs text-muted-foreground">
                  {note.note_text}
                </p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {format(new Date(note.created_at), "PP HH:mm", { locale: dateLocale })}
                </p>
              </div>
            ))}
          </div>
        </div>
        </PanelSection>
      </ScrollArea>
    </div>
  );
}
