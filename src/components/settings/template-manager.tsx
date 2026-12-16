'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import {
  Plus,
  Trash2,
  Loader2,
  RefreshCw,
  AlertCircle,
  X,
  Pencil,
  RotateCcw,
  Upload,
  MoreVertical,
  FileText,
  Check,
  Clock,
  Image as ImageIcon,
  Video,
  File as FileIcon,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  uploadAccountMedia,
  MEDIA_MAX_BYTES_BY_KIND,
} from '@/lib/storage/upload-media';
import {
  MEDIA_HEADER_SPECS,
  isMediaHeaderKind,
  type MediaHeaderKind,
} from '@/lib/whatsapp/media-header-types';
import { useAuth } from '@/hooks/use-auth';
import { fetchAccountTemplates } from '@/lib/settings/account-catalog';
import { canEditTemplateCategory } from '@/lib/whatsapp/template-category-edit';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useLocale, useTranslations } from 'next-intl';
import { SettingsPanelHead } from './settings-panel-head';
import {
  SettingsPanel,
  SettingsTabs,
  useSettingsView,
  settingsInputClass,
  settingsPrimaryButtonClass,
  settingsGhostButtonClass,
} from './settings-layout';
import { useOnWaAkgGateway } from '@/hooks/use-wa-akg-gateway';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type {
  MessageTemplate,
  MessageTemplateStatus,
  TemplateButton,
  TemplateSampleValues,
} from '@/types';
import { templateStatusConfig } from '@/lib/template-status';
import {
  extractVariableIndices,
  TEMPLATE_LIMITS,
} from '@/lib/whatsapp/template-validators';
import { cn } from '@/lib/utils';

const CATEGORIES = ['Marketing', 'Utility', 'Authentication'] as const;
type HeaderFormat = 'none' | 'text' | 'image' | 'video' | 'document';
const HEADER_FORMATS: HeaderFormat[] = ['none', 'text', 'image', 'video', 'document'];

const TEMPLATE_VIEWS = ['all', 'approved', 'inReview', 'rejected'] as const;
type TemplateView = (typeof TEMPLATE_VIEWS)[number];

/** Which tab (besides All) a Meta status belongs to. */
function templateViewOf(status: MessageTemplateStatus): TemplateView | null {
  if (status === 'APPROVED') return 'approved';
  if (status === 'PENDING') return 'inReview';
  if (status === 'REJECTED') return 'rejected';
  return null;
}

/** Dot colour for the outlined status chip. */
const statusDot: Record<MessageTemplateStatus, string> = {
  APPROVED: 'bg-status-good',
  PENDING: 'bg-status-warning',
  IN_APPEAL: 'bg-status-warning',
  PAUSED: 'bg-status-warning',
  REJECTED: 'bg-status-serious',
  DISABLED: 'bg-status-serious',
  DRAFT: 'bg-muted-foreground',
  PENDING_DELETION: 'bg-muted-foreground',
};

/* Dialog control styles — the settings input look, sized for a form. */
const dialogInputClass = cn(
  settingsInputClass,
  'disabled:cursor-not-allowed disabled:opacity-60',
);
const dialogSmallInputClass = cn(settingsInputClass, 'h-8 text-[13px]');
const dialogLabelClass = 'text-[13px] font-normal text-muted-foreground';
const dialogHintClass = 'text-xs leading-5 text-muted-foreground';
const selectItemClass =
  'text-popover-foreground focus:bg-muted focus:text-popover-foreground';

interface TemplateFormData {
  name: string;
  category: MessageTemplate['category'];
  language: string;
  header_format: HeaderFormat;
  header_content: string;
  header_media_url: string;
  header_sample: string;
  body_text: string;
  body_samples: string[];
  footer_text: string;
  buttons: TemplateButton[];
}

const emptyForm: TemplateFormData = {
  name: '',
  category: 'Marketing',
  language: 'en_US',
  header_format: 'none',
  header_content: '',
  header_media_url: '',
  header_sample: '',
  body_text: '',
  body_samples: [],
  footer_text: '',
  buttons: [],
};

const COMMON_LANGUAGE_CODES = [
  'en_US',
  'en_GB',
  'en',
  'es',
  'es_ES',
  'es_MX',
  'fr',
  'fr_FR',
  'de',
  'it',
  'pt_BR',
  'pt_PT',
  'nl',
  'pl',
  'ru',
  'tr',
  'lt',
];

function emptyButton(type: TemplateButton['type']): TemplateButton {
  switch (type) {
    case 'QUICK_REPLY':
      return { type: 'QUICK_REPLY', text: '' };
    case 'URL':
      return { type: 'URL', text: '', url: '' };
    case 'PHONE_NUMBER':
      return { type: 'PHONE_NUMBER', text: '', phone_number: '' };
    case 'COPY_CODE':
      return { type: 'COPY_CODE', text: '', example: '' };
  }
}

export function TemplateManager() {
  const t = useTranslations('Settings.templates');
  // Meta's category ids (stored as-is) → display label in the UI language.
  const categoryLabel = (category: string) =>
    t.has(`categoryLabels.${category}`) ? t(`categoryLabels.${category}`) : category;
  const supabase = createClient();
  const { user, accountId, loading: authLoading } = useAuth();
  const onGateway = useOnWaAkgGateway();
  const tViews = useTranslations('Settings.views');
  // Column headers and a few shared labels live in other namespaces.
  const tApp = useTranslations();
  const locale = useLocale();
  const [view, setView] = useSettingsView(TEMPLATE_VIEWS);
  // Row shown in the preview pane; falls back to the first visible row.
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [form, setForm] = useState<TemplateFormData>(emptyForm);
  // Non-null when the dialog is editing an existing row — switches the
  // submit handler from POST /submit to PATCH /[id] and changes the
  // dialog title + CTA. Set to the template id to pre-fill from a row.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const editingTemplate = templates.find((template) => template.id === editingId);
  const categoryLocked =
    editingTemplate !== undefined && !canEditTemplateCategory(editingTemplate.status);
  // Template selected for the confirm-delete dialog. The destructive
  // action goes through this two-step so a slip on the trash icon
  // doesn't take the template off Meta as well as locally.
  const [templateToDelete, setTemplateToDelete] =
    useState<MessageTemplate | null>(null);
  // Header-media upload (image #230; video/document #562). Uploads to the
  // account-scoped chat-media bucket and stores the URL in
  // header_media_url; the submit route turns that into a Meta
  // Resumable-Upload handle.
  const [uploadingHeader, setUploadingHeader] = useState(false);
  const headerFileRef = useRef<HTMLInputElement>(null);

  // Body variable indices — `[1, 2, 3]` for "{{1}} {{2}} {{3}}". We
  // re-run the extractor on every render to keep the sample-value rows
  // in sync with what the user typed.
  const bodyVarCount = useMemo(
    () => extractVariableIndices(form.body_text).length,
    [form.body_text],
  );
  const headerVarCount = useMemo(
    () =>
      form.header_format === 'text'
        ? extractVariableIndices(form.header_content).length
        : 0,
    [form.header_format, form.header_content],
  );

  // Resize body_samples so it always has exactly bodyVarCount entries.
  // (We mutate via setForm in an effect so React owns the state.)
  useEffect(() => {
    setForm((prev) => {
      if (prev.body_samples.length === bodyVarCount) return prev;
      const next = prev.body_samples.slice(0, bodyVarCount);
      while (next.length < bodyVarCount) next.push('');
      return { ...prev, body_samples: next };
    });
  }, [bodyVarCount]);

  useEffect(() => {
    if (authLoading) return;
    if (!user || !accountId) {
      setLoading(false);
      return;
    }
    fetchTemplates(accountId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user?.id, accountId]);

  async function fetchTemplates(acctId: string) {
    try {
      setLoading(true);
      setTemplates(await fetchAccountTemplates(supabase, acctId));
    } catch (err) {
      console.error('Failed to fetch templates:', err);
      toast.error(t('toastLoadFailed'));
    } finally {
      setLoading(false);
    }
  }

  function buildSubmitPayload() {
    const sample_values: TemplateSampleValues = {};
    if (form.body_samples.some((v) => v.trim())) {
      sample_values.body = form.body_samples.map((v) => v.trim());
    }
    if (form.header_format === 'text' && form.header_sample.trim()) {
      sample_values.header = [form.header_sample.trim()];
    }

    return {
      name: form.name.trim(),
      category: form.category,
      language: form.language.trim() || 'en_US',
      header_type: form.header_format === 'none' ? undefined : form.header_format,
      header_content:
        form.header_format === 'text' ? form.header_content.trim() : undefined,
      header_media_url:
        form.header_format !== 'none' && form.header_format !== 'text'
          ? form.header_media_url.trim() || undefined
          : undefined,
      body_text: form.body_text.trim(),
      footer_text: form.footer_text.trim() || undefined,
      buttons: form.buttons.length > 0 ? form.buttons : undefined,
      sample_values:
        Object.keys(sample_values).length > 0 ? sample_values : undefined,
    };
  }

  function openEdit(template: MessageTemplate) {
    setEditingId(template.id);
    setForm({
      name: template.name,
      category: template.category,
      language: template.language || 'en_US',
      header_format: (template.header_type ?? 'none') as HeaderFormat,
      header_content: template.header_content ?? '',
      header_media_url: template.header_media_url ?? '',
      header_sample: template.sample_values?.header?.[0] ?? '',
      body_text: template.body_text,
      body_samples: template.sample_values?.body ?? [],
      footer_text: template.footer_text ?? '',
      buttons: template.buttons ?? [],
    });
    setDialogOpen(true);
  }

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm);
    setDialogOpen(true);
  }

  async function handleSubmit() {
    // AUTHENTICATION is blocked by the persistent banner + disabled
    // submit button; this is a defensive second line of defense.
    if (form.category === 'Authentication') return;
    try {
      setSubmitting(true);
      const isEdit = editingId !== null;
      const url = isEdit
        ? `/api/whatsapp/templates/${editingId}`
        : '/api/whatsapp/templates/submit';
      const res = await fetch(url, {
        method: isEdit ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildSubmitPayload()),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error || t(isEdit ? 'editFailedHttp' : 'submitFailedHttp', { status: res.status }),
        );
      }
      // Refresh first, then close — re-opening the dialog
      // immediately should not show a stale list.
      if (accountId) await fetchTemplates(accountId);
      toast.success(
        data.dry_run
          ? isEdit
            ? t('toastSaveEditDry')
            : t('toastSaveNewDry')
          : isEdit
            ? t('toastSubmitEditSuccess')
            : t('toastSubmitNewSuccess'),
      );
      setDialogOpen(false);
      setForm(emptyForm);
      setEditingId(null);
    } catch (err) {
      console.error('Submit error:', err);
      toast.error(err instanceof Error ? err.message : t('toastSubmitFailed'));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSyncFromMeta() {
    if (!user) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/whatsapp/templates/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || t('syncFailedHttp', { status: res.status }));
      }
      toast.success(
        t('toastSyncCount', { total: data.total }) +
          (data.inserted || data.updated
            ? t('toastSyncDetails', { inserted: data.inserted, updated: data.updated })
            : ''),
      );
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        const preview = data.errors.slice(0, 3).map(
          (e: { name: string; language: string; message: string }) =>
            `${e.name} (${e.language})`,
        );
        const suffix =
          data.errors.length > 3 ? t('syncMoreSuffix', { count: data.errors.length - 3 }) : '';
        toast.error(t('toastSyncFailed', { preview: preview.join(', ') + suffix }));
      }
      if (data.truncated) {
        // Use error (not warning) so the message survives long
        // enough to read — sonner's `warning` auto-dismisses on
        // the same short timer as `success`.
        toast.error(
          t('toastSyncTruncated'),
          { duration: 10000 },
        );
      }
      if (accountId) await fetchTemplates(accountId);
    } catch (err) {
      console.error('Template sync error:', err);
      toast.error(err instanceof Error ? err.message : t('toastSyncError'));
    } finally {
      setSyncing(false);
    }
  }

  async function confirmDelete() {
    const target = templateToDelete;
    if (!target || deletingId) return;
    setDeletingId(target.id);
    try {
      // Route handler scopes the Meta delete via hsm_id (so sibling
      // language variants survive) and falls through to remove the
      // local row. Local-only rows skip the Meta call.
      const res = await fetch(`/api/whatsapp/templates/${target.id}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || t('deleteFailedHttp', { status: res.status }));
      }
      toast.success(t('toastDeleteSuccess'));
      setTemplates((prev) => prev.filter((t) => t.id !== target.id));
      setTemplateToDelete(null);
    } catch (err) {
      console.error('Delete error:', err);
      toast.error(err instanceof Error ? err.message : t('toastDeleteError'));
    } finally {
      setDeletingId(null);
    }
  }

  // The patch type unions every field across button variants. The
  // conditional rendering below ensures only fields valid for the
  // current button's `type` reach this function, so the runtime
  // assertion + per-type spread preserves discriminated-union
  // invariants without forcing every call site to thread the type
  // through generics (which TS can't infer from a partial literal).
  type ButtonPatch = {
    text?: string;
    url?: string;
    phone_number?: string;
    example?: string;
  };
  function updateButton(index: number, patch: ButtonPatch) {
    setForm((prev) => {
      const current = prev.buttons[index];
      if (!current) return prev;
      const next = [...prev.buttons];
      // Per-variant spread keeps the discriminant pinned. Switch
      // exhaustiveness is enforced by TypeScript.
      switch (current.type) {
        case 'QUICK_REPLY':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
          };
          break;
        case 'URL':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.url !== undefined && { url: patch.url }),
            ...(patch.example !== undefined && { example: patch.example }),
          };
          break;
        case 'PHONE_NUMBER':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.phone_number !== undefined && {
              phone_number: patch.phone_number,
            }),
          };
          break;
        case 'COPY_CODE':
          next[index] = {
            ...current,
            ...(patch.text !== undefined && { text: patch.text }),
            ...(patch.example !== undefined && { example: patch.example }),
          };
          break;
      }
      return { ...prev, buttons: next };
    });
  }

  function changeButtonType(index: number, type: TemplateButton['type']) {
    setForm((prev) => {
      const next = [...prev.buttons];
      next[index] = emptyButton(type);
      return { ...prev, buttons: next };
    });
  }

  function removeButton(index: number) {
    setForm((prev) => ({
      ...prev,
      buttons: prev.buttons.filter((_, i) => i !== index),
    }));
  }

  function addButton() {
    if (form.buttons.length >= TEMPLATE_LIMITS.maxButtonsTotal) return;
    setForm((prev) => ({
      ...prev,
      buttons: [...prev.buttons, emptyButton('QUICK_REPLY')],
    }));
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-6 animate-spin text-primary" />
      </div>
    );
  }

  const headerNeedsMedia =
    form.header_format !== 'none' && form.header_format !== 'text';
  const headerMediaKind: MediaHeaderKind | null = isMediaHeaderKind(
    form.header_format,
  )
    ? form.header_format
    : null;

  // Per-kind copy for the file picker. Kept as explicit key maps (not
  // `t(\`upload${kind}\`)`) so the catalogue scanner can see every key.
  const uploadLabelKey = {
    image: 'uploadImage',
    video: 'uploadVideo',
    document: 'uploadDocument',
  } as const;
  const uploadHintKey = {
    image: 'uploadHint',
    video: 'uploadHintVideo',
    document: 'uploadHintDocument',
  } as const;
  const invalidTypeKey = {
    image: 'toastInvalidImage',
    video: 'toastInvalidVideo',
    document: 'toastInvalidDocument',
  } as const;

  async function handleHeaderMediaFile(file: File, kind: MediaHeaderKind) {
    if (!MEDIA_HEADER_SPECS[kind].mimeTypes.includes(file.type)) {
      toast.error(t(invalidTypeKey[kind]));
      return;
    }
    // The upload lands in the chat-media bucket, whose 16 MB ceiling is
    // below Meta's 100 MB document cap — so this is the bucket-side
    // limit, not Meta's. A larger document can still be pasted as a link.
    const maxBytes = MEDIA_MAX_BYTES_BY_KIND[kind];
    if (file.size > maxBytes) {
      toast.error(
        t('toastMediaTooLarge', {
          size: (file.size / 1024 / 1024).toFixed(1),
          max: Math.round(maxBytes / 1024 / 1024),
        }),
      );
      return;
    }
    setUploadingHeader(true);
    try {
      const { mediaUrl } = await uploadAccountMedia('chat-media', file);
      setForm((f) => ({ ...f, header_media_url: mediaUrl }));
      toast.success(t('toastUploadSuccess'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('toastUploadFailed'));
    } finally {
      setUploadingHeader(false);
    }
  }

  if (onGateway) {
    return (
      <SettingsPanel className="animate-in fade-in-50 duration-200">
        <SettingsPanelHead title={t('title')} description={t('gatewayDescription')} />
        <div className="mt-6 rounded-[12px] border border-dashed border-border px-6 py-10 text-center">
          <p className="text-sm font-medium text-foreground">{t('gatewayTitle')}</p>
          <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">{t('gatewayHint')}</p>
        </div>
      </SettingsPanel>
    );
  }

  const counts: Record<TemplateView, number> = {
    all: templates.length,
    approved: 0,
    inReview: 0,
    rejected: 0,
  };
  for (const template of templates) {
    const v = templateViewOf(template.status || 'DRAFT');
    if (v) counts[v] += 1;
  }
  const visibleTemplates =
    view === 'all'
      ? templates
      : templates.filter((template) => templateViewOf(template.status || 'DRAFT') === view);
  const selectedTemplate =
    visibleTemplates.find((template) => template.id === selectedId) ??
    visibleTemplates[0] ??
    null;
  const selectedError =
    selectedTemplate?.rejection_reason || selectedTemplate?.submission_error || null;

  const statusLabel = (status: MessageTemplateStatus) =>
    status === 'PENDING' ? tViews('inReview') : templateStatusConfig[status].label;
  const dateFormatter = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const updatedAt = (template: MessageTemplate) => {
    const raw = template.last_submitted_at || template.created_at;
    const date = raw ? new Date(raw) : null;
    return date && !Number.isNaN(date.getTime()) ? dateFormatter.format(date) : '—';
  };

  return (
    <SettingsPanel className="animate-in fade-in-50 duration-200">
      <SettingsPanelHead
        title={t('title')}
        description={t('description')}
        action={
          <>
            <Button
              variant="ghost"
              onClick={handleSyncFromMeta}
              disabled={syncing}
              title={t('syncTitle')}
              className={settingsGhostButtonClass}
            >
              <RefreshCw
                className={cn('size-4', syncing && 'animate-spin')}
                strokeWidth={1.5}
              />
              {syncing ? t('syncing') : t('syncFromMeta')}
            </Button>
            <Button onClick={openCreate} className={settingsPrimaryButtonClass}>
              <Plus className="size-4" strokeWidth={1.5} />
              {t('newTemplate')}
            </Button>
          </>
        }
      />

      <SettingsTabs
        active={view}
        onChange={setView}
        tabs={[
          { id: 'all', label: tViews('all'), icon: FileText, count: counts.all },
          { id: 'approved', label: tViews('approved'), icon: Check, count: counts.approved },
          {
            id: 'inReview',
            label: tViews('inReview'),
            icon: Clock,
            count: counts.inReview,
            attention: counts.inReview > 0,
          },
          { id: 'rejected', label: tViews('rejected'), icon: X, count: counts.rejected },
        ]}
      />

      {templates.length === 0 ? (
        <div className="mt-6 rounded-[12px] border border-dashed border-border px-6 py-12 text-center">
          <p className="text-sm text-foreground">{t('noTemplates')}</p>
          <p className="mt-1 text-[13px] text-muted-foreground">{t('createFirst')}</p>
        </div>
      ) : (
        <div className="grid items-start gap-8 pt-6 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0">
            <div className="overflow-x-auto rounded-[12px] border border-border">
              <table className="w-full border-separate border-spacing-0 text-sm">
                <thead>
                  <tr>
                    {[
                      tApp('Settings.quickReplies.nameLabel'),
                      t('category'),
                      t('language'),
                      tApp('Broadcasts.page.table.status'),
                      tApp('Broadcasts.page.table.date'),
                    ].map((label) => (
                      <th
                        key={label}
                        scope="col"
                        className="border-b border-border bg-foreground/[0.03] px-4 py-2.5 text-left text-[13px] font-normal whitespace-nowrap text-muted-foreground"
                      >
                        {label}
                      </th>
                    ))}
                    <th
                      scope="col"
                      className="w-10 border-b border-border bg-foreground/[0.03] px-2 py-2.5"
                    >
                      <span className="sr-only">{tApp('Inbox.composer.moreActions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTemplates.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-10 text-center text-[13px] text-muted-foreground"
                      >
                        {t('noTemplates')}
                      </td>
                    </tr>
                  ) : (
                    visibleTemplates.map((template) => {
                      const statusKey = template.status || 'DRAFT';
                      const selected = selectedTemplate?.id === template.id;
                      const canEdit = statusKey === 'APPROVED';
                      const canResubmit = statusKey === 'REJECTED' || statusKey === 'PAUSED';
                      return (
                        <tr
                          key={template.id}
                          tabIndex={0}
                          aria-selected={selected}
                          onClick={() => setSelectedId(template.id)}
                          onKeyDown={(e) => {
                            if (e.target !== e.currentTarget) return;
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedId(template.id);
                            }
                          }}
                          className={cn(
                            'group cursor-pointer outline-none transition-colors [&:last-child>td]:border-b-0 focus-visible:bg-muted/60',
                            selected ? 'bg-muted/60' : 'hover:bg-foreground/[0.02]',
                          )}
                        >
                          <td className="max-w-[240px] truncate border-b border-border/70 px-4 py-3 text-foreground">
                            {template.name}
                          </td>
                          <td className="border-b border-border/70 px-4 py-3 whitespace-nowrap text-foreground">
                            {categoryLabel(template.category)}
                          </td>
                          <td className="border-b border-border/70 px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">
                            {template.language || '—'}
                          </td>
                          <td className="border-b border-border/70 px-4 py-3">
                            <span className="inline-flex h-[22px] items-center gap-1.5 rounded-md border border-border px-2 text-xs whitespace-nowrap text-muted-foreground">
                              <span
                                aria-hidden
                                className={cn('size-1.5 rounded-full', statusDot[statusKey])}
                              />
                              {statusLabel(statusKey)}
                            </span>
                          </td>
                          <td className="border-b border-border/70 px-4 py-3 font-mono text-xs whitespace-nowrap text-muted-foreground">
                            {updatedAt(template)}
                          </td>
                          <td
                            className="w-10 border-b border-border/70 px-2 py-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {deletingId === template.id ? (
                              <Loader2 className="ml-auto size-4 animate-spin text-muted-foreground" />
                            ) : (
                              <DropdownMenu>
                                <DropdownMenuTrigger
                                  aria-label={tApp('Inbox.composer.moreActions')}
                                  className="grid size-7 place-items-center rounded-[8px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-[popup-open]:bg-muted data-[popup-open]:text-foreground"
                                >
                                  <MoreVertical className="size-4" strokeWidth={1.5} />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="min-w-40">
                                  {canEdit && (
                                    <DropdownMenuItem
                                      onClick={() => openEdit(template)}
                                      title={t('editTitle')}
                                      aria-label={t('editLabel')}
                                    >
                                      <Pencil className="size-4" strokeWidth={1.5} />
                                      {t('edit')}
                                    </DropdownMenuItem>
                                  )}
                                  {canResubmit && (
                                    <DropdownMenuItem
                                      onClick={() => openEdit(template)}
                                      title={t('resubmitTitle')}
                                      aria-label={t('resubmitLabel')}
                                    >
                                      <RotateCcw className="size-4" strokeWidth={1.5} />
                                      {t('resubmit')}
                                    </DropdownMenuItem>
                                  )}
                                  <DropdownMenuItem
                                    variant="destructive"
                                    onClick={() => setTemplateToDelete(template)}
                                    aria-label={
                                      template.meta_template_id
                                        ? t('deleteMetaLocallyAria')
                                        : t('deleteLocallyAria')
                                    }
                                    title={
                                      template.meta_template_id
                                        ? t('deleteMetaLocallyTitle')
                                        : t('deleteLocallyTitle')
                                    }
                                  >
                                    <Trash2 className="size-4" strokeWidth={1.5} />
                                    {t('delete')}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {selectedError && (
              <p className="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                <AlertCircle
                  className="mt-px size-3.5 shrink-0 text-status-serious"
                  strokeWidth={1.5}
                />
                <span>{selectedError}</span>
              </p>
            )}
          </div>

          {selectedTemplate && (
            <TemplatePreview
              template={selectedTemplate}
              caption={`${tApp('Interactive.preview')} · ${selectedTemplate.name}`}
              time={formatTime(
                selectedTemplate.last_submitted_at || selectedTemplate.created_at,
                locale,
              )}
              qualityTitle={t('qualityScoreTitle')}
            />
          )}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) {
            setEditingId(null);
            setForm(emptyForm);
          }
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto rounded-[12px] border-border bg-popover sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-medium text-popover-foreground">
              {editingId ? t('dialogEditTitle') : t('dialogNewTitle')}
            </DialogTitle>
            <DialogDescription className="text-[13px] text-muted-foreground">
              {editingId
                ? t('dialogEditDesc')
                : t('dialogNewDesc')}
            </DialogDescription>
          </DialogHeader>

          {form.category === 'Authentication' && (
            <div className="flex items-start gap-2 rounded-[8px] border border-status-warning/25 bg-warn-soft px-3 py-2 text-xs leading-5 text-status-warning">
              <AlertCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
              <p>{t.rich('authWarning', { bold: (chunks) => <strong>{chunks}</strong> })}</p>
            </div>
          )}

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label className={dialogLabelClass}>{t('templateName')}</Label>
              <Input
                placeholder={t('namePlaceholder')}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={editingId !== null}
                className={dialogInputClass}
              />
              <p className={dialogHintClass}>
                {editingId
                  ? t('nameFixed')
                  : t('nameHint')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label className={dialogLabelClass}>{t('category')}</Label>
                <Select
                  value={form.category}
                  onValueChange={(val) =>
                    setForm({
                      ...form,
                      category: val as MessageTemplate['category'],
                    })
                  }
                  disabled={categoryLocked}
                >
                  <SelectTrigger className={cn(settingsInputClass, 'w-full')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-border bg-popover">
                    {CATEGORIES.map((cat) => (
                      <SelectItem
                        key={cat}
                        value={cat}
                        className={selectItemClass}
                      >
                        {categoryLabel(cat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {categoryLocked && (
                  <p className={dialogHintClass}>
                    {t('categoryFixed')}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label className={dialogLabelClass}>{t('language')}</Label>
                <Input
                  list="template-language-codes"
                  placeholder="en_US"
                  value={form.language}
                  onChange={(e) =>
                    setForm({ ...form, language: e.target.value })
                  }
                  disabled={editingId !== null}
                  className={dialogInputClass}
                />
                <datalist id="template-language-codes">
                  {COMMON_LANGUAGE_CODES.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
                <p className={dialogHintClass}>
                  {editingId ? (
                    t('langFixed')
                  ) : (
                    <span>{t.rich('langHint', { code: (chunks) => <code>{chunks}</code> })}</span>
                  )}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label className={dialogLabelClass}>{t('header')}</Label>
              <Select
                value={form.header_format}
                onValueChange={(val) =>
                  // Preserve header_content, header_media_url, and
                  // header_sample across format switches. The submit
                  // payload builder only reads the field that matches
                  // the active format, so an orphan value on a hidden
                  // field is harmless — and keeping it lets the user
                  // switch formats to compare without losing typing.
                  setForm({
                    ...form,
                    header_format: (val || 'none') as HeaderFormat,
                  })
                }
              >
                <SelectTrigger className={cn(settingsInputClass, 'w-full')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-popover">
                  {HEADER_FORMATS.map((type) => (
                    <SelectItem
                      key={type}
                      value={type}
                      className={selectItemClass}
                    >
                      {type === 'none'
                        ? t('headerNone')
                        : type === 'text'
                          ? t('headerText')
                          : type === 'image'
                            ? t('headerImage')
                            : type === 'video'
                              ? t('headerVideo')
                              : t('headerDocument')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {form.header_format === 'text' && (
                <div className="space-y-2 mt-2">
                  <Input
                    id="template-header-text"
                    aria-label={t('headerTextLabel')}
                    placeholder={t.raw('headerTextPlaceholder')}
                    value={form.header_content}
                    onChange={(e) =>
                      setForm({ ...form, header_content: e.target.value })
                    }
                    maxLength={TEMPLATE_LIMITS.headerTextMaxLength}
                    className={settingsInputClass}
                  />
                  {headerVarCount > 0 && (
                    <Input
                      id="template-header-sample"
                      aria-label={t('headerSampleAria')}
                      placeholder={t.raw('headerSamplePlaceholder')}
                      value={form.header_sample}
                      onChange={(e) =>
                        setForm({ ...form, header_sample: e.target.value })
                      }
                      className={settingsInputClass}
                    />
                  )}
                </div>
              )}

              {headerNeedsMedia && (
                <div className="space-y-2 mt-2">
                  {headerMediaKind && (
                    <div className="flex items-center gap-2">
                      <input
                        ref={headerFileRef}
                        type="file"
                        accept={MEDIA_HEADER_SPECS[headerMediaKind].mimeTypes.join(',')}
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleHeaderMediaFile(f, headerMediaKind);
                          e.target.value = '';
                        }}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={uploadingHeader}
                        onClick={() => headerFileRef.current?.click()}
                        className={cn(settingsGhostButtonClass, 'h-8')}
                      >
                        {uploadingHeader ? (
                          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                        ) : (
                          <Upload className="size-4" strokeWidth={1.5} />
                        )}
                        {t(uploadLabelKey[headerMediaKind])}
                      </Button>
                      <span className={dialogHintClass}>
                        {t(uploadHintKey[headerMediaKind])}
                      </span>
                    </div>
                  )}
                  <Input
                    placeholder={t('mediaUrlPlaceholder', { format: form.header_format })}
                    value={form.header_media_url}
                    onChange={(e) =>
                      setForm({ ...form, header_media_url: e.target.value })
                    }
                    className={settingsInputClass}
                  />
                  {form.header_format === 'image' && form.header_media_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={form.header_media_url}
                      alt={t('headerSampleAlt')}
                      className="max-h-28 rounded-[8px] border border-border object-contain"
                    />
                  )}
                  <p className={dialogHintClass}>
                    {form.header_format === 'image'
                      ? t('imageHint')
                      : t('mediaHint')}
                    {form.header_format === 'video' &&
                      t('videoHint')}
                    {form.header_format === 'document' &&
                      t('documentHint')}
                  </p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label className={dialogLabelClass}>{t('bodyText')}</Label>
              <Textarea
                placeholder={t.raw('bodyPlaceholder')}
                value={form.body_text}
                onChange={(e) =>
                  setForm({ ...form, body_text: e.target.value })
                }
                rows={4}
                maxLength={TEMPLATE_LIMITS.bodyMaxLength}
                className={cn(settingsInputClass, 'h-auto min-h-24 resize-none py-2')}
              />
              <p className={dialogHintClass}>
                {t.raw('bodyHint')}
              </p>

              {bodyVarCount > 0 && (
                <div className="space-y-1.5 pt-1">
                  <Label className="text-xs font-normal text-muted-foreground">
                    {t('sampleValues')}
                  </Label>
                  {form.body_samples.map((val, i) => {
                    const inputId = `template-body-sample-${i}`;
                    return (
                      <Input
                        key={i}
                        id={inputId}
                        aria-label={t('sampleAria', { var: `{{${i + 1}}}` })}
                        placeholder={t('samplePlaceholder', { var: `{{${i + 1}}}` })}
                        value={val}
                        onChange={(e) => {
                          const next = [...form.body_samples];
                          next[i] = e.target.value;
                          setForm({ ...form, body_samples: next });
                        }}
                        className={settingsInputClass}
                      />
                    );
                  })}
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label className={dialogLabelClass}>{t('footer')}</Label>
              <Input
                placeholder={t('footerPlaceholder')}
                value={form.footer_text}
                onChange={(e) =>
                  setForm({ ...form, footer_text: e.target.value })
                }
                maxLength={TEMPLATE_LIMITS.footerMaxLength}
                className={settingsInputClass}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className={dialogLabelClass}>{t('buttons')}</Label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={addButton}
                  disabled={form.buttons.length >= TEMPLATE_LIMITS.maxButtonsTotal}
                  className={cn(settingsGhostButtonClass, 'h-7 px-2 text-xs')}
                >
                  <Plus className="size-3.5" strokeWidth={1.5} />
                  {t('addButton')}
                </Button>
              </div>
              {form.buttons.length === 0 ? (
                <p className={dialogHintClass}>
                  {t('buttonsLimit', { max: TEMPLATE_LIMITS.maxButtonsTotal })}
                </p>
              ) : (
                <div className="space-y-2">
                  {form.buttons.map((btn, i) => (
                    <div
                      key={i}
                      className="space-y-2 rounded-[8px] border border-border bg-foreground/[0.02] p-2"
                    >
                      <div className="flex items-center gap-2">
                        <Select
                          value={btn.type}
                          onValueChange={(val) => {
                            // Same null guard as the Header Select
                            // (per PR 148): @base-ui Select fires
                            // onValueChange(null) on deselect.
                            if (!val) return;
                            changeButtonType(i, val as TemplateButton['type']);
                          }}
                        >
                          <SelectTrigger className={cn(dialogSmallInputClass, 'w-40')}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent className="border-border bg-popover">
                            <SelectItem
                              value="QUICK_REPLY"
                              className={selectItemClass}
                            >
                              {t('btnQuickReply')}
                            </SelectItem>
                            <SelectItem
                              value="URL"
                              className={selectItemClass}
                            >
                              {t('btnUrl')}
                            </SelectItem>
                            <SelectItem
                              value="PHONE_NUMBER"
                              className={selectItemClass}
                            >
                              {t('btnPhone')}
                            </SelectItem>
                            <SelectItem
                              value="COPY_CODE"
                              className={selectItemClass}
                            >
                              {t('btnCopyCode')}
                            </SelectItem>
                          </SelectContent>
                        </Select>
                        <Input
                          placeholder={t('btnLabelPlaceholder')}
                          value={btn.text}
                          maxLength={TEMPLATE_LIMITS.buttonTextMaxLength}
                          onChange={(e) =>
                            updateButton(i, { text: e.target.value })
                          }
                          className={cn(dialogSmallInputClass, 'flex-1')}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => removeButton(i)}
                          className="size-7 rounded-[8px] text-muted-foreground hover:bg-muted hover:text-status-serious"
                        >
                          <X className="size-4" strokeWidth={1.5} />
                        </Button>
                      </div>
                      {btn.type === 'URL' && (
                        <div className="space-y-1 pl-1">
                          <Input
                            placeholder={t.raw('urlPlaceholder')}
                            value={btn.url}
                            onChange={(e) =>
                              updateButton(i, { url: e.target.value })
                            }
                            className={dialogSmallInputClass}
                          />
                          {extractVariableIndices(btn.url).length > 0 && (
                            <Input
                              placeholder={t.raw('urlSamplePlaceholder')}
                              value={btn.example ?? ''}
                              onChange={(e) =>
                                updateButton(i, { example: e.target.value })
                              }
                              className={dialogSmallInputClass}
                            />
                          )}
                        </div>
                      )}
                      {btn.type === 'PHONE_NUMBER' && (
                        <Input
                          placeholder={t('phonePlaceholder')}
                          value={btn.phone_number}
                          onChange={(e) =>
                            updateButton(i, { phone_number: e.target.value })
                          }
                          className={dialogSmallInputClass}
                        />
                      )}
                      {btn.type === 'COPY_CODE' && (
                        <Input
                          placeholder={t('codePlaceholder')}
                          value={btn.example}
                          onChange={(e) =>
                            updateButton(i, { example: e.target.value })
                          }
                          className={dialogSmallInputClass}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="border-border bg-popover">
            <Button
              variant="ghost"
              onClick={() => setDialogOpen(false)}
              className={settingsGhostButtonClass}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={submitting || form.category === 'Authentication'}
              className={settingsPrimaryButtonClass}
            >
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {editingId ? t('saving') : t('submitting')}
                </>
              ) : editingId ? (
                t('saveResubmit')
              ) : (
                t('submitApproval')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm-delete dialog. Surfacing the meta_template_id case
          separately so users understand a real Meta delete is happening,
          not just a local cleanup. */}
      <Dialog
        open={templateToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setTemplateToDelete(null);
        }}
      >
        <DialogContent className="rounded-[12px] border-border bg-popover sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-[15px] font-medium text-popover-foreground">{t('deleteDialogTitle')}</DialogTitle>
            <DialogDescription className="text-[13px] text-muted-foreground">
              {templateToDelete?.meta_template_id
                ? t('deleteMetaDesc', { name: templateToDelete.name })
                : t('deleteLocalDesc', { name: templateToDelete?.name || '' })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="border-border bg-popover">
            <Button
              variant="ghost"
              onClick={() => setTemplateToDelete(null)}
              disabled={deletingId !== null}
              className={settingsGhostButtonClass}
            >
              {t('cancel')}
            </Button>
            <Button
              onClick={confirmDelete}
              disabled={deletingId !== null}
              className="h-9 rounded-[8px] bg-status-critical px-3 text-white hover:bg-status-critical/90"
            >
              {deletingId !== null ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  {t('deleting')}
                </>
              ) : (
                t('delete')
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsPanel>
  );
}

/* ------------------------------------------------------------------ */
/* WhatsApp-style preview of the selected template                     */
/* ------------------------------------------------------------------ */

function formatTime(raw: string | undefined, locale: string): string {
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
}

/** Swap {{n}} placeholders for their sample values, when there are any. */
function fillSamples(text: string, samples: string[] | undefined): string {
  if (!samples || samples.length === 0) return text;
  return text.replace(/\{\{(\d+)\}\}/g, (match, n: string) => {
    const value = samples[Number(n) - 1]?.trim();
    return value ? value : match;
  });
}

/** WhatsApp's *bold* markup, rendered the way the phone shows it. */
function renderWhatsAppText(text: string): ReactNode[] {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    part.length > 2 && part.startsWith('*') && part.endsWith('*') ? (
      <span key={i} className="font-medium">
        {part.slice(1, -1)}
      </span>
    ) : (
      part
    ),
  );
}

const qualityTone: Record<NonNullable<MessageTemplate['quality_score']>, string> = {
  GREEN: 'bg-status-good',
  YELLOW: 'bg-status-warning',
  RED: 'bg-status-serious',
};

function TemplatePreview({
  template,
  caption,
  time,
  qualityTitle,
}: {
  template: MessageTemplate;
  caption: string;
  time: string;
  qualityTitle: string;
}) {
  const HeaderMediaIcon =
    template.header_type === 'video'
      ? Video
      : template.header_type === 'document'
        ? FileIcon
        : ImageIcon;
  const buttons = template.buttons ?? [];
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-center gap-2">
        <p className="min-w-0 truncate text-xs text-muted-foreground">{caption}</p>
        {template.quality_score && (
          <span
            title={qualityTitle}
            className="ml-auto inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-md border border-border px-2 font-mono text-[11px] text-muted-foreground"
          >
            <span
              aria-hidden
              className={cn('size-1.5 rounded-full', qualityTone[template.quality_score])}
            />
            {template.quality_score}
          </span>
        )}
      </div>
      <div className="rounded-[12px] bg-[#efeae2] p-4 dark:bg-[#0b141a]">
        <div className="max-w-[300px] rounded-[8px] bg-white px-3 pt-2.5 pb-2.5 text-[13px] leading-[19px] text-[#111b21] shadow-[0_1px_0.5px_rgba(11,20,26,0.13)] dark:bg-[#1f2c34] dark:text-[#e9edef] dark:shadow-none">
          {template.header_type === 'text' && template.header_content ? (
            <p className="mb-1 font-medium">
              {fillSamples(template.header_content, template.sample_values?.header)}
            </p>
          ) : null}
          {template.header_type && template.header_type !== 'text' ? (
            template.header_type === 'image' && template.header_media_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={template.header_media_url}
                alt=""
                className="-mx-1 mb-2 max-h-40 w-[calc(100%+0.5rem)] rounded-md object-cover"
              />
            ) : (
              <div className="-mx-1 mb-2 grid h-24 place-items-center rounded-md bg-black/5 text-[#667781] dark:bg-white/5 dark:text-[#8696a0]">
                <HeaderMediaIcon className="size-4" strokeWidth={1.5} />
              </div>
            )
          ) : null}
          <p className="break-words whitespace-pre-wrap">
            {renderWhatsAppText(fillSamples(template.body_text, template.sample_values?.body))}
          </p>
          {template.footer_text ? (
            <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">{template.footer_text}</p>
          ) : null}
          {time ? (
            <span className="mt-1 block text-right text-[11px] text-[#667781] dark:text-[#8696a0]">
              {time}
            </span>
          ) : null}
          {buttons.map((button, i) => (
            <div
              key={i}
              className={cn(
                '-mx-3 border-t border-black/10 px-2 py-2 text-center text-[#027eb5] dark:border-white/[0.08] dark:text-[#53bdeb]',
                i === 0 && 'mt-2',
                i === buttons.length - 1 && '-mb-2.5',
              )}
            >
              {button.text || '…'}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
