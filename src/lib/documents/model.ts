// Pure rules for the documents feature: names, kinds, object keys and
// request validation. No I/O here, so everything is unit-testable.

/** 100 MB — also WhatsApp's own ceiling for a document message. */
export const DOCUMENT_MAX_BYTES = 100 * 1024 * 1024
/** Signed download / share links stop working after this long. */
export const DOCUMENT_URL_TTL_SECONDS = 15 * 60
/** How long the browser has to start the direct upload. */
export const UPLOAD_URL_TTL_SECONDS = 10 * 60
export const MAX_LINKS_PER_REQUEST = 20

export const DOCUMENT_KINDS = [
  'pdf',
  'image',
  'spreadsheet',
  'document',
  'audio',
  'video',
  'other',
] as const
export type DocumentKind = (typeof DOCUMENT_KINDS)[number]

export const DOCUMENT_SOURCES = ['library', 'contact', 'deal', 'inbox'] as const
export type DocumentSource = (typeof DOCUMENT_SOURCES)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value)
}

const EXT_KIND: Record<string, DocumentKind> = {
  pdf: 'pdf',
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', heic: 'image', bmp: 'image', svg: 'image',
  xls: 'spreadsheet', xlsx: 'spreadsheet', csv: 'spreadsheet', ods: 'spreadsheet', tsv: 'spreadsheet',
  doc: 'document', docx: 'document', odt: 'document', rtf: 'document', txt: 'document', ppt: 'document', pptx: 'document', md: 'document',
  mp3: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', amr: 'audio',
  mp4: 'video', mov: 'video', webm: 'video', mkv: 'video', '3gp': 'video',
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** File kind from the extension first (users trust names), then the MIME type. */
export function documentKind(name: string, mime: string): DocumentKind {
  const byExt = EXT_KIND[extensionOf(name)]
  if (byExt) return byExt
  const m = mime.toLowerCase()
  if (m === 'application/pdf') return 'pdf'
  if (m.startsWith('image/')) return 'image'
  if (m.startsWith('audio/')) return 'audio'
  if (m.startsWith('video/')) return 'video'
  if (m.includes('spreadsheet') || m.includes('excel') || m === 'text/csv') return 'spreadsheet'
  if (m.includes('word') || m.includes('presentation') || m.startsWith('text/')) return 'document'
  return 'other'
}

const MIME = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/

/** A syntactically valid MIME type, or the generic binary type. */
export function normalizeMime(value: unknown): string {
  if (typeof value !== 'string') return 'application/octet-stream'
  const base = value.split(';')[0].trim().toLowerCase()
  return MIME.test(base) ? base : 'application/octet-stream'
}

/**
 * Display name for a file: last path segment, control characters and
 * path separators removed, at most 255 characters with the extension
 * kept. Returns null when nothing usable is left.
 */
export function cleanFileName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  let name = raw.split(/[\\/]/).pop() ?? ''
  name = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()
  if (!name || name === '.' || name === '..') return null
  if (name.length > 255) {
    const ext = extensionOf(name)
    const tail = ext && ext.length <= 10 ? `.${ext}` : ''
    name = name.slice(0, 255 - tail.length).trimEnd() + tail
  }
  return name
}

/** ASCII-only last segment for the object key; the real name lives in the row. */
function keySegment(name: string): string {
  const ext = extensionOf(name).replace(/[^a-z0-9]/g, '').slice(0, 10)
  const stem = (ext ? name.slice(0, name.lastIndexOf('.')) : name)
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .toLowerCase()
  return (stem || 'file') + (ext ? `.${ext}` : '')
}

export function accountKeyPrefix(accountId: string): string {
  return `accounts/${accountId.toLowerCase()}/`
}

/** `accounts/<account>/<document>/<safe-name>` — mirrors the CHECK in migration 072. */
export function storageKeyFor(accountId: string, documentId: string, name: string): string {
  return `${accountKeyPrefix(accountId)}${documentId.toLowerCase()}/${keySegment(name)}`
}

export function keyBelongsToAccount(key: string, accountId: string): boolean {
  return key.startsWith(accountKeyPrefix(accountId)) && !key.includes('..')
}

export type PreviewMode = 'image' | 'pdf' | 'audio' | 'video' | 'text' | 'none'

/** How long a text preview may be. Longer files are cut and marked. */
export const TEXT_PREVIEW_MAX_BYTES = 256 * 1024

/**
 * Content types the viewer may show in place, by extension. The type
 * served comes from this table, never from what the uploader declared,
 * so a file cannot pass itself off as something a browser would run.
 * No HTML, no SVG.
 */
const INLINE_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
}
const INLINE_BY_MIME = new Set(Object.values(INLINE_TYPES))
const TEXT_EXTENSIONS = new Set(['txt', 'csv', 'tsv', 'md', 'json', 'log'])

/** The content type to serve a file with when shown in place, or null to force a download. */
export function inlineContentType(name: string, mime: string): string | null {
  const byExt = INLINE_TYPES[extensionOf(name)]
  if (byExt) return byExt
  // No recognised extension (chat attachments often have none): trust
  // the stored type only when it is one of the safe ones above.
  return !EXT_KIND[extensionOf(name)] && INLINE_BY_MIME.has(mime) ? mime : null
}

/** Which viewer, if any, can show this file inside the app. */
export function previewMode(name: string, mime: string): PreviewMode {
  const type = inlineContentType(name, mime)
  if (type === 'application/pdf') return 'pdf'
  if (type?.startsWith('image/')) return 'image'
  if (type?.startsWith('audio/')) return 'audio'
  if (type?.startsWith('video/')) return 'video'
  const ext = extensionOf(name)
  if (TEXT_EXTENSIONS.has(ext) || (!ext && mime === 'text/plain')) return 'text'
  return 'none'
}

export function contentDisposition(name: string, inline: boolean): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  const utf8 = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${utf8}`
}

/** Name for a saved chat attachment: basename without the upload timestamp prefix. */
export function nameFromMediaPath(path: string, fallbackExt = ''): string {
  const base = (path.split('/').pop() ?? '').replace(/^\d{10,}-/, '')
  return cleanFileName(base) ?? `attachment${fallbackExt ? `.${fallbackExt}` : ''}`
}

export type ValidationCode =
  | 'invalidRequest'
  | 'invalidName'
  | 'emptyFile'
  | 'tooLarge'
  | 'invalidTarget'

export interface UploadRequest {
  name: string
  size: number
  mimeType: string
  kind: DocumentKind
  folderId: string | null
  contactIds: string[]
  dealIds: string[]
  source: DocumentSource
}

function uuidList(value: unknown): string[] | null {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > MAX_LINKS_PER_REQUEST) return null
  if (!value.every(isUuid)) return null
  return [...new Set(value.map((v) => v.toLowerCase()))]
}

export function parseLinkTargets(
  body: unknown,
): { contactIds: string[]; dealIds: string[] } | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const contactIds = uuidList(b.contact_ids)
  const dealIds = uuidList(b.deal_ids)
  if (!contactIds || !dealIds) return null
  return { contactIds, dealIds }
}

export function parseUploadRequest(
  body: unknown,
): { ok: true; value: UploadRequest } | { ok: false; code: ValidationCode } {
  if (!body || typeof body !== 'object') return { ok: false, code: 'invalidRequest' }
  const b = body as Record<string, unknown>
  const name = cleanFileName(b.name)
  if (!name) return { ok: false, code: 'invalidName' }
  const size = b.size
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) {
    return { ok: false, code: 'invalidRequest' }
  }
  if (size === 0) return { ok: false, code: 'emptyFile' }
  if (size > DOCUMENT_MAX_BYTES) return { ok: false, code: 'tooLarge' }
  const targets = parseLinkTargets(b)
  if (!targets) return { ok: false, code: 'invalidTarget' }
  let folderId: string | null = null
  if (b.folder_id !== undefined && b.folder_id !== null && b.folder_id !== '') {
    if (!isUuid(b.folder_id)) return { ok: false, code: 'invalidTarget' }
    folderId = b.folder_id
  }
  const mimeType = normalizeMime(b.mime_type)
  return {
    ok: true,
    value: {
      name,
      size,
      mimeType,
      kind: documentKind(name, mimeType),
      folderId,
      ...targets,
      source: targets.dealIds.length ? 'deal' : targets.contactIds.length ? 'contact' : 'library',
    },
  }
}

/** Escape a user search term for a PostgREST `ilike` pattern. */
export function likePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
}
