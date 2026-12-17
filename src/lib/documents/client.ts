// Browser-side access to the documents API. Safe to import from client
// components: only types come from the server-side store module.

import { useSyncExternalStore } from 'react';

import type { DocumentKind, DocumentSource } from './model';
import type { DocumentRecord, FolderRecord } from './store';

export type { DocumentRecord, FolderRecord, DocumentLink } from './store';

export interface LibraryStats {
  total_files: number;
  total_bytes: number;
  by_kind: { kind: DocumentKind; files: number; bytes: number }[];
  on_contacts: number;
  on_deals: number;
  from_chats: number;
  unlinked: number;
}

export interface ListParams {
  contactId?: string;
  dealId?: string;
  folderId?: string;
  source?: DocumentSource;
  linkedTo?: 'contact' | 'deal';
  unlinked?: boolean;
  q?: string;
  limit?: number;
  offset?: number;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const documentsApi = {
  list(p: ListParams = {}) {
    const q = new URLSearchParams();
    if (p.contactId) q.set('contact_id', p.contactId);
    if (p.dealId) q.set('deal_id', p.dealId);
    if (p.folderId) q.set('folder_id', p.folderId);
    if (p.source) q.set('source', p.source);
    if (p.linkedTo) q.set('linked_to', p.linkedTo);
    if (p.unlinked) q.set('unlinked', '1');
    if (p.q) q.set('q', p.q);
    if (p.limit) q.set('limit', String(p.limit));
    if (p.offset) q.set('offset', String(p.offset));
    return api<{ documents: DocumentRecord[]; total: number }>(`/api/documents?${q}`);
  },
  get: (id: string) =>
    api<{ document: DocumentRecord & { storage_key: string } }>(`/api/documents/${id}`),
  update: (id: string, patch: { name?: string; folder_id?: string | null }) =>
    api<{ document: DocumentRecord }>(`/api/documents/${id}`, json('PATCH', patch)),
  remove: (id: string) => api<{ ok: true }>(`/api/documents/${id}`, { method: 'DELETE' }),
  link: (id: string, targets: { contact_ids?: string[]; deal_ids?: string[] }) =>
    api<{ document: DocumentRecord }>(`/api/documents/${id}/links`, json('POST', targets)),
  unlink: (id: string, target: { contactId?: string; dealId?: string }) =>
    api<{ document: DocumentRecord }>(
      `/api/documents/${id}/links?${
        target.contactId ? `contact_id=${target.contactId}` : `deal_id=${target.dealId}`
      }`,
      { method: 'DELETE' },
    ),
  folders: () => api<{ folders: FolderRecord[] }>('/api/documents/folders'),
  createFolder: (name: string) =>
    api<{ folder: FolderRecord }>('/api/documents/folders', json('POST', { name })),
  deleteFolder: (id: string) =>
    api<{ ok: true }>(`/api/documents/folders/${id}`, { method: 'DELETE' }),
  stats: () => api<{ stats: LibraryStats }>('/api/documents/stats'),
  saveFromMessage: (messageId: string) =>
    api<{ document: DocumentRecord }>(
      '/api/documents/from-message',
      json('POST', { message_id: messageId }),
    ),
  text: (id: string) => api<{ text: string; truncated: boolean }>(`/api/documents/${id}/text`),
  /** A link that works for 15 minutes, for sharing outside the app. */
  signedLink: (id: string) =>
    api<{ url: string; expires_in: number }>(`/api/documents/${id}/download?format=json`),
};

/** Same-origin URL that redirects to the file. Usable as an href or img src. */
export function downloadHref(id: string, inline = false): string {
  return `/api/documents/${id}/download${inline ? '?inline=1' : ''}`;
}

function putWithProgress(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`Upload failed (${xhr.status})`));
    xhr.onerror = () => reject(new Error('Upload failed'));
    xhr.send(file);
  });
}

/**
 * Upload one file: ask the server for a signed URL, send the bytes
 * straight to storage, then confirm. A failed transfer removes the
 * half-made document again.
 */
export async function uploadDocument(
  file: File,
  opts: { folderId?: string | null; contactIds?: string[]; dealIds?: string[] },
  onProgress: (fraction: number) => void = () => {},
): Promise<DocumentRecord> {
  const started = await api<{
    document: DocumentRecord;
    upload: { url: string; headers: Record<string, string> };
  }>(
    '/api/documents',
    json('POST', {
      name: file.name,
      size: file.size,
      mime_type: file.type || undefined,
      folder_id: opts.folderId ?? null,
      contact_ids: opts.contactIds ?? [],
      deal_ids: opts.dealIds ?? [],
    }),
  );
  const id = started.document.id;
  try {
    await putWithProgress(started.upload.url, started.upload.headers, file, onProgress);
    const done = await api<{ document: DocumentRecord }>(`/api/documents/${id}/complete`, {
      method: 'POST',
    });
    return done.document;
  } catch (err) {
    await documentsApi.remove(id).catch(() => {});
    throw err;
  }
}

// ---- change signal: every open list refetches after a write anywhere ----

let version = 0;
const listeners = new Set<() => void>();

export function notifyDocumentsChanged(): void {
  version += 1;
  listeners.forEach((l) => l());
}

export function useDocumentsVersion(): number {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
}
