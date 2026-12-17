// Database side of documents. Every function takes the caller's
// RLS-scoped Supabase client, so account isolation is enforced by
// Postgres (migration 072), not by this file.

import type { SupabaseClient } from '@supabase/supabase-js'

import { getT } from '@/lib/i18n/translate'
import {
  likePattern,
  type DocumentKind,
  type DocumentSource,
  type ValidationCode,
} from './model'

const t = getT('Api')

export type DocumentErrorCode =
  | ValidationCode
  | 'notFound'
  | 'folderNotFound'
  | 'folderNameRequired'
  | 'folderExists'
  | 'notUploaded'
  | 'sizeMismatch'
  | 'linkTargetRequired'
  | 'messageHasNoMedia'
  | 'storageFailed'
  | 'noPreview'

const STATUS: Record<DocumentErrorCode, number> = {
  invalidRequest: 400,
  invalidName: 400,
  emptyFile: 400,
  tooLarge: 413,
  invalidTarget: 422,
  notFound: 404,
  folderNotFound: 404,
  folderNameRequired: 400,
  folderExists: 409,
  notUploaded: 409,
  sizeMismatch: 422,
  linkTargetRequired: 400,
  messageHasNoMedia: 422,
  storageFailed: 502,
  noPreview: 415,
}

export class DocumentError extends Error {
  readonly status: number
  constructor(readonly code: DocumentErrorCode) {
    super(t(`documents.${code}`))
    this.name = 'DocumentError'
    this.status = STATUS[code]
  }
}

export interface DocumentLink {
  id: string
  contact: { id: string; name: string | null; phone: string | null } | null
  deal: { id: string; title: string } | null
}

export interface DocumentRecord {
  id: string
  folder_id: string | null
  name: string
  mime_type: string
  size_bytes: number
  kind: DocumentKind
  status: 'pending' | 'ready'
  source: DocumentSource
  source_message_id: string | null
  uploaded_by: string | null
  uploaded_by_name: string | null
  created_at: string
  updated_at: string
  links: DocumentLink[]
}

const LINKS =
  'links:document_links(id, contact:contacts(id, name, phone), deal:deals(id, title))'
const COLUMNS =
  'id, folder_id, name, mime_type, size_bytes, kind, status, source, source_message_id, uploaded_by, created_at, updated_at'
const DOC_SELECT = `${COLUMNS}, ${LINKS}`

type Row = Omit<DocumentRecord, 'uploaded_by_name' | 'links'> & {
  links?: DocumentLink[] | null
  match?: unknown
}

async function withUploaderNames(db: SupabaseClient, rows: Row[]): Promise<DocumentRecord[]> {
  const ids = [...new Set(rows.map((r) => r.uploaded_by).filter((v): v is string => !!v))]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data } = await db.from('profiles').select('user_id, full_name').in('user_id', ids)
    for (const p of data ?? []) names.set(p.user_id as string, p.full_name as string)
  }
  return rows.map((row) => {
    const { links, ...r } = row
    delete r.match
    return {
      ...r,
      size_bytes: Number(r.size_bytes),
      uploaded_by_name: (r.uploaded_by && names.get(r.uploaded_by)) || null,
      links: links ?? [],
    }
  })
}

export interface ListFilters {
  contactId?: string
  dealId?: string
  /** Only files linked to at least one contact / one deal. */
  linkedTo?: 'contact' | 'deal'
  /** A folder id, or 'none' for files in no folder. */
  folderId?: string
  source?: DocumentSource
  unlinked?: boolean
  q?: string
  limit: number
  offset: number
}

export async function listDocuments(
  db: SupabaseClient,
  f: ListFilters,
): Promise<{ documents: DocumentRecord[]; total: number }> {
  // Filtering by a linked record uses a second, inner-joined embed of
  // document_links so `links` still carries every link of each file.
  const target = f.contactId
    ? (['contact_id', f.contactId] as const)
    : f.dealId
      ? (['deal_id', f.dealId] as const)
      : null
  const select =
    target || f.linkedTo ? `${DOC_SELECT}, match:document_links!inner(id)` : DOC_SELECT

  let query = db
    .from('documents')
    .select(select, { count: 'exact' })
    .eq('status', 'ready')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(f.offset, f.offset + f.limit - 1)

  if (target) query = query.eq(`match.${target[0]}`, target[1])
  else if (f.linkedTo) query = query.not(`match.${f.linkedTo}_id`, 'is', null)
  if (f.unlinked) query = query.is('links', null)
  if (f.folderId === 'none') query = query.is('folder_id', null)
  else if (f.folderId) query = query.eq('folder_id', f.folderId)
  if (f.source) query = query.eq('source', f.source)
  if (f.q) query = query.ilike('name', likePattern(f.q))

  const { data, error, count } = await query
  if (error) throw error
  return {
    documents: await withUploaderNames(db, (data ?? []) as unknown as Row[]),
    total: count ?? 0,
  }
}

export async function getDocument(db: SupabaseClient, id: string): Promise<DocumentRecord> {
  const { data, error } = await db.from('documents').select(DOC_SELECT).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new DocumentError('notFound')
  return (await withUploaderNames(db, [data as unknown as Row]))[0]
}

/** Storage location of a document. Kept out of `DocumentRecord` on purpose. */
export async function getStorageRef(
  db: SupabaseClient,
  id: string,
): Promise<{
  id: string
  account_id: string
  storage_key: string
  name: string
  mime_type: string
  kind: DocumentKind
  size_bytes: number
  status: 'pending' | 'ready'
}> {
  const { data, error } = await db
    .from('documents')
    .select('id, account_id, storage_key, name, mime_type, kind, size_bytes, status')
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (!data) throw new DocumentError('notFound')
  return { ...data, size_bytes: Number(data.size_bytes) } as never
}

export interface NewDocument {
  id: string
  accountId: string
  userId: string
  name: string
  mimeType: string
  size: number
  kind: DocumentKind
  storageKey: string
  folderId: string | null
  source: DocumentSource
  status: 'pending' | 'ready'
  sourceMessageId?: string | null
}

/** Postgres error codes that mean "the caller sent a bad reference". */
function isBadReference(error: { code?: string }): boolean {
  return error.code === '23503' || error.code === '23514'
}

export async function insertDocument(db: SupabaseClient, d: NewDocument): Promise<void> {
  const { error } = await db.from('documents').insert({
    id: d.id,
    account_id: d.accountId,
    uploaded_by: d.userId,
    name: d.name,
    mime_type: d.mimeType,
    size_bytes: d.size,
    kind: d.kind,
    storage_key: d.storageKey,
    folder_id: d.folderId,
    source: d.source,
    status: d.status,
    source_message_id: d.sourceMessageId ?? null,
  })
  if (!error) return
  if (isBadReference(error)) throw new DocumentError('folderNotFound')
  throw error
}

/**
 * Link a document to contacts and deals. Linking to a deal also links
 * the deal's contact, so the file shows on both. Already-existing
 * links are skipped. Throws `invalidTarget` when a contact or deal is
 * not visible to the caller.
 */
export async function addLinks(
  db: SupabaseClient,
  args: {
    documentId: string
    accountId: string
    userId: string
    contactIds: string[]
    dealIds: string[]
  },
): Promise<void> {
  const contactIds = new Set(args.contactIds)
  if (args.dealIds.length) {
    const { data, error } = await db.from('deals').select('id, contact_id').in('id', args.dealIds)
    if (error) throw error
    if ((data ?? []).length !== args.dealIds.length) throw new DocumentError('invalidTarget')
    for (const deal of data ?? []) if (deal.contact_id) contactIds.add(deal.contact_id as string)
  }
  if (!contactIds.size && !args.dealIds.length) return

  const { data: existing, error: existingErr } = await db
    .from('document_links')
    .select('contact_id, deal_id')
    .eq('document_id', args.documentId)
  if (existingErr) throw existingErr
  const have = new Set((existing ?? []).map((l) => (l.contact_id ?? l.deal_id) as string))

  const base = { document_id: args.documentId, account_id: args.accountId, created_by: args.userId }
  const rows = [
    ...[...contactIds].filter((id) => !have.has(id)).map((id) => ({ ...base, contact_id: id })),
    ...args.dealIds.filter((id) => !have.has(id)).map((id) => ({ ...base, deal_id: id })),
  ]
  if (!rows.length) return
  const { error } = await db.from('document_links').insert(rows)
  if (!error || error.code === '23505') return
  if (isBadReference(error)) throw new DocumentError('invalidTarget')
  throw error
}

export async function removeLink(
  db: SupabaseClient,
  documentId: string,
  target: { contactId?: string; dealId?: string },
): Promise<void> {
  let query = db.from('document_links').delete().eq('document_id', documentId)
  if (target.contactId) query = query.eq('contact_id', target.contactId)
  else if (target.dealId) query = query.eq('deal_id', target.dealId)
  else throw new DocumentError('linkTargetRequired')
  const { error } = await query
  if (error) throw error
}

export async function updateDocument(
  db: SupabaseClient,
  id: string,
  patch: { name?: string; folder_id?: string | null; status?: 'ready'; size_bytes?: number },
): Promise<void> {
  const { data, error } = await db.from('documents').update(patch).eq('id', id).select('id')
  if (error) {
    if (isBadReference(error)) throw new DocumentError('folderNotFound')
    throw error
  }
  if (!data?.length) throw new DocumentError('notFound')
}

/** Deletes the row and returns its object key so the caller can remove the bytes. */
export async function deleteDocumentRow(db: SupabaseClient, id: string): Promise<string> {
  const { data, error } = await db.from('documents').delete().eq('id', id).select('storage_key')
  if (error) throw error
  if (!data?.length) throw new DocumentError('notFound')
  return data[0].storage_key as string
}

// ---------------- folders ----------------

export interface FolderRecord {
  id: string
  name: string
  created_at: string
  file_count: number
}

export async function listFolders(db: SupabaseClient): Promise<FolderRecord[]> {
  const { data, error } = await db
    .from('document_folders')
    .select('id, name, created_at, documents(count)')
    .eq('documents.status', 'ready')
    .order('name')
  if (error) throw error
  return (data ?? []).map((f) => ({
    id: f.id as string,
    name: f.name as string,
    created_at: f.created_at as string,
    file_count: (f.documents as { count: number }[] | null)?.[0]?.count ?? 0,
  }))
}

export function cleanFolderName(raw: unknown): string {
  const name = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : ''
  if (!name || name.length > 80) throw new DocumentError('folderNameRequired')
  return name
}

export async function createFolder(
  db: SupabaseClient,
  args: { accountId: string; userId: string; name: string },
): Promise<FolderRecord> {
  const { data, error } = await db
    .from('document_folders')
    .insert({ account_id: args.accountId, created_by: args.userId, name: args.name })
    .select('id, name, created_at')
    .single()
  if (error) {
    if (error.code === '23505') throw new DocumentError('folderExists')
    throw error
  }
  return { ...(data as { id: string; name: string; created_at: string }), file_count: 0 }
}

export async function renameFolder(db: SupabaseClient, id: string, name: string): Promise<void> {
  const { data, error } = await db.from('document_folders').update({ name }).eq('id', id).select('id')
  if (error) {
    if (error.code === '23505') throw new DocumentError('folderExists')
    throw error
  }
  if (!data?.length) throw new DocumentError('folderNotFound')
}

/** Files in the folder are kept; they move to "no folder". */
export async function deleteFolder(db: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await db.from('document_folders').delete().eq('id', id).select('id')
  if (error) throw error
  if (!data?.length) throw new DocumentError('folderNotFound')
}

export async function libraryStats(db: SupabaseClient): Promise<unknown> {
  const { data, error } = await db.rpc('document_library_stats')
  if (error) throw error
  return data
}
