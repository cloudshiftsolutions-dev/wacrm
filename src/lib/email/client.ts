'use client';

import { useCallback, useEffect, useState } from 'react';

import type { EmailConfigStatus, EmailRecord, SendEmailInput } from './types';

// Browser-side calls to the email routes, plus the two small hooks the
// screens share. Errors carry the server's message so a toast can show
// the mail server's own reason.

export class EmailApiError extends Error {
  readonly code: string | null;
  /** The failed attempt, when the server recorded one. */
  readonly email: EmailRecord | null;

  constructor(message: string, code: string | null = null, email: EmailRecord | null = null) {
    super(message);
    this.name = 'EmailApiError';
    this.code = code;
    this.email = email;
  }
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  return (await res.json().catch(() => ({}))) as Record<string, unknown>;
}

export type EmailStatusFilter = 'sent' | 'failed';

export interface EmailListParams {
  contactId?: string;
  q?: string;
  status?: EmailStatusFilter;
  hasAttachments?: boolean;
  before?: string;
}

export interface EmailDraftInput {
  instruction: string;
  contact_id?: string;
  subject?: string;
  body?: string;
}

export interface EmailListResult {
  emails: EmailRecord[];
  next_before: string | null;
}

export const emailApi = {
  async config(): Promise<EmailConfigStatus> {
    const res = await fetch('/api/email/config', { cache: 'no-store' });
    const data = await readJson(res);
    if (!res.ok) throw new EmailApiError(String(data.error ?? ''));
    return data as unknown as EmailConfigStatus;
  },

  async list(params: EmailListParams = {}): Promise<EmailListResult> {
    const query = new URLSearchParams();
    if (params.contactId) query.set('contact_id', params.contactId);
    if (params.q) query.set('q', params.q);
    if (params.status) query.set('status', params.status);
    if (params.hasAttachments) query.set('has_attachments', '1');
    if (params.before) query.set('before', params.before);
    const suffix = query.size > 0 ? `?${query.toString()}` : '';
    const res = await fetch(`/api/email${suffix}`, { cache: 'no-store' });
    const data = await readJson(res);
    if (!res.ok) throw new EmailApiError(String(data.error ?? ''));
    return data as unknown as EmailListResult;
  },

  async send(input: SendEmailInput): Promise<{ email: EmailRecord | null; logged: boolean }> {
    const res = await fetch('/api/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok) {
      throw new EmailApiError(
        String(data.error ?? ''),
        typeof data.code === 'string' ? data.code : null,
        (data.email as EmailRecord | null | undefined) ?? null,
      );
    }
    return {
      email: (data.email as EmailRecord | null | undefined) ?? null,
      logged: data.logged !== false,
    };
  },

  /** Ask the account's AI to write an email. Sends nothing. */
  async draft(input: EmailDraftInput): Promise<{ subject: string; body: string }> {
    const res = await fetch('/api/email/draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await readJson(res);
    if (!res.ok) {
      throw new EmailApiError(
        String(data.error ?? ''),
        typeof data.code === 'string' ? data.code : null,
      );
    }
    return { subject: String(data.subject ?? ''), body: String(data.body ?? '') };
  },
};

/** `null` while loading; `configured: false` when the request fails. */
export function useEmailConfigStatus(enabled = true): EmailConfigStatus | null {
  const [status, setStatus] = useState<EmailConfigStatus | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    emailApi
      .config()
      .then((data) => {
        if (!cancelled) setStatus(data);
      })
      .catch(() => {
        if (!cancelled) setStatus({ configured: false });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return status;
}

export interface EmailListState {
  emails: EmailRecord[];
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  loadMore: () => void;
  /** Put a just-sent (or just-failed) email at the top without a refetch. */
  prepend: (email: EmailRecord) => void;
}

export function useEmailList(
  params: { contactId?: string; q?: string; status?: EmailStatusFilter; hasAttachments?: boolean },
  enabled = true,
): EmailListState {
  const { contactId, q, status, hasAttachments } = params;
  const key = `${contactId ?? ''}|${q ?? ''}|${status ?? ''}|${hasAttachments ? 1 : 0}`;
  const [state, setState] = useState<{
    key: string;
    emails: EmailRecord[];
    next: string | null;
    loading: boolean;
    failed: boolean;
  }>({ key, emails: [], next: null, loading: true, failed: false });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    emailApi
      .list({ contactId, q, status, hasAttachments })
      .then((result) => {
        if (cancelled) return;
        setState({
          key,
          emails: result.emails,
          next: result.next_before,
          loading: false,
          failed: false,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setState({ key, emails: [], next: null, loading: false, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [contactId, q, status, hasAttachments, key, enabled]);

  // Results for an older query are stale the moment the query changes.
  const current = state.key === key;
  const next = current ? state.next : null;

  const loadMore = useCallback(() => {
    if (!next) return;
    emailApi
      .list({ contactId, q, status, hasAttachments, before: next })
      .then((result) => {
        setState((prev) =>
          prev.key === key
            ? { ...prev, emails: [...prev.emails, ...result.emails], next: result.next_before }
            : prev,
        );
      })
      .catch(() => {});
  }, [contactId, q, status, hasAttachments, key, next]);

  const prepend = useCallback(
    (email: EmailRecord) => {
      setState((prev) =>
        prev.key === key
          ? { ...prev, emails: [email, ...prev.emails.filter((e) => e.id !== email.id)] }
          : prev,
      );
    },
    [key],
  );

  return {
    emails: current ? state.emails : [],
    loading: enabled && (!current || state.loading),
    failed: current && state.failed,
    hasMore: !!next,
    loadMore,
    prepend,
  };
}
