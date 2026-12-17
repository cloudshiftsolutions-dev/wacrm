import { describe, expect, it } from 'vitest'

import {
  DOCUMENT_MAX_BYTES,
  cleanFileName,
  contentDisposition,
  documentKind,
  inlineContentType,
  keyBelongsToAccount,
  likePattern,
  nameFromMediaPath,
  normalizeMime,
  parseUploadRequest,
  previewMode,
  storageKeyFor,
} from './model'

const ACCOUNT = '7f3a1c2e-0000-4000-8000-0000000000aa'
const DOC = '11111111-2222-4333-8444-555555555555'
const CONTACT = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const DEAL = 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('cleanFileName', () => {
  it('keeps only the last path segment', () => {
    expect(cleanFileName('C:\\Users\\me\\Quote.pdf')).toBe('Quote.pdf')
    expect(cleanFileName('../../etc/passwd')).toBe('passwd')
  })
  it('drops control characters and collapses whitespace', () => {
    expect(cleanFileName(' a\u0000b \n c.pdf ')).toBe('ab c.pdf')
  })
  it('rejects empty and dot names', () => {
    for (const bad of ['', '   ', '.', '..', 'dir/', 42, null]) {
      expect(cleanFileName(bad)).toBeNull()
    }
  })
  it('caps length at 255 and keeps the extension', () => {
    const name = cleanFileName(`${'x'.repeat(400)}.pdf`)!
    expect(name).toHaveLength(255)
    expect(name.endsWith('.pdf')).toBe(true)
  })
})

describe('documentKind', () => {
  it('prefers the extension, then the MIME type', () => {
    expect(documentKind('GST certificate.PDF', 'application/octet-stream')).toBe('pdf')
    expect(documentKind('rates.xlsx', '')).toBe('spreadsheet')
    expect(documentKind('scan', 'image/jpeg')).toBe('image')
    expect(documentKind('voice', 'audio/ogg')).toBe('audio')
    expect(documentKind('blob.bin', 'application/zip')).toBe('other')
  })
})

describe('normalizeMime', () => {
  it('strips parameters and falls back to binary', () => {
    expect(normalizeMime('Text/Plain; charset=utf-8')).toBe('text/plain')
    expect(normalizeMime('nonsense')).toBe('application/octet-stream')
    expect(normalizeMime('text/plain\r\nX-Evil: 1')).toBe('application/octet-stream')
    expect(normalizeMime(undefined)).toBe('application/octet-stream')
  })
})

describe('storage keys', () => {
  it('builds an ASCII key under the account prefix', () => {
    const key = storageKeyFor(ACCOUNT.toUpperCase(), DOC, 'Supply agreement – Sharma Textiles.pdf')
    expect(key).toBe(`accounts/${ACCOUNT}/${DOC}/supply-agreement-sharma-textiles.pdf`)
    expect(key).toMatch(/^[\x21-\x7e]+$/)
  })
  it('falls back to "file" when nothing ASCII is left', () => {
    expect(storageKeyFor(ACCOUNT, DOC, '見積書.pdf')).toBe(`accounts/${ACCOUNT}/${DOC}/file.pdf`)
  })
  it('only accepts keys inside the caller account', () => {
    expect(keyBelongsToAccount(storageKeyFor(ACCOUNT, DOC, 'a.pdf'), ACCOUNT)).toBe(true)
    expect(keyBelongsToAccount(storageKeyFor(DOC, DOC, 'a.pdf'), ACCOUNT)).toBe(false)
    expect(keyBelongsToAccount(`accounts/${ACCOUNT}/../other/a.pdf`, ACCOUNT)).toBe(false)
    expect(keyBelongsToAccount(`accounts/${ACCOUNT}-evil/a.pdf`, ACCOUNT)).toBe(false)
  })
})

describe('downloads', () => {
  it('serves in-place types from the extension, never from the declared type', () => {
    expect(inlineContentType('scan.PDF', 'application/octet-stream')).toBe('application/pdf')
    expect(inlineContentType('photo.jpg', 'text/html')).toBe('image/jpeg')
    // No extension (chat attachments): a safe stored type is accepted.
    expect(inlineContentType('voice-note', 'audio/ogg')).toBe('audio/ogg')
    expect(inlineContentType('voice-note', 'text/html')).toBeNull()
    // A known extension wins over a claimed safe type.
    expect(inlineContentType('page.docx', 'application/pdf')).toBeNull()
  })
  it('never shows HTML or SVG in place', () => {
    expect(inlineContentType('logo.svg', 'image/svg+xml')).toBeNull()
    expect(inlineContentType('page.html', 'text/html')).toBeNull()
    expect(previewMode('logo.svg', 'image/svg+xml')).toBe('none')
    expect(previewMode('page.html', 'text/html')).toBe('none')
  })
  it('picks a viewer per file', () => {
    expect(previewMode('a.pdf', '')).toBe('pdf')
    expect(previewMode('a.webp', '')).toBe('image')
    expect(previewMode('a.mp3', '')).toBe('audio')
    expect(previewMode('a.mp4', '')).toBe('video')
    expect(previewMode('rates.csv', 'text/csv')).toBe('text')
    expect(previewMode('notes', 'text/plain')).toBe('text')
    expect(previewMode('quote.xlsx', '')).toBe('none')
    expect(previewMode('photo.heic', 'image/heic')).toBe('none')
  })
  it('encodes names safely in Content-Disposition', () => {
    expect(contentDisposition('a"b\\c.pdf', false)).toBe(
      `attachment; filename="a_b_c.pdf"; filename*=UTF-8''a%22b%5Cc.pdf`,
    )
    expect(contentDisposition('見積 (1).pdf', true)).toBe(
      `inline; filename="__ (1).pdf"; filename*=UTF-8''%E8%A6%8B%E7%A9%8D%20%281%29.pdf`,
    )
  })
})

describe('nameFromMediaPath', () => {
  it('drops the upload timestamp prefix', () => {
    expect(nameFromMediaPath(`account-${ACCOUNT}/1765960000000-GST certificate.pdf`)).toBe(
      'GST certificate.pdf',
    )
    expect(nameFromMediaPath('account-x/', 'jpg')).toBe('attachment.jpg')
  })
})

describe('parseUploadRequest', () => {
  const ok = { name: 'Quote.xlsx', size: 1024, mime_type: 'application/vnd.ms-excel' }

  it('accepts a plain library upload', () => {
    const r = parseUploadRequest(ok)
    expect(r).toMatchObject({
      ok: true,
      value: { name: 'Quote.xlsx', kind: 'spreadsheet', source: 'library', folderId: null },
    })
  })
  it('derives the source from the links and de-duplicates ids', () => {
    const r = parseUploadRequest({ ...ok, contact_ids: [CONTACT, CONTACT.toUpperCase()] })
    expect(r.ok && r.value.source).toBe('contact')
    expect(r.ok && r.value.contactIds).toEqual([CONTACT])
    const d = parseUploadRequest({ ...ok, contact_ids: [CONTACT], deal_ids: [DEAL] })
    expect(d.ok && d.value.source).toBe('deal')
  })
  it.each([
    [null, 'invalidRequest'],
    [{ ...ok, name: '..' }, 'invalidName'],
    [{ ...ok, size: '10' }, 'invalidRequest'],
    [{ ...ok, size: -1 }, 'invalidRequest'],
    [{ ...ok, size: 1.5 }, 'invalidRequest'],
    [{ ...ok, size: 0 }, 'emptyFile'],
    [{ ...ok, size: DOCUMENT_MAX_BYTES + 1 }, 'tooLarge'],
    [{ ...ok, contact_ids: ['nope'] }, 'invalidTarget'],
    [{ ...ok, deal_ids: 'x' }, 'invalidTarget'],
    [{ ...ok, folder_id: 'x' }, 'invalidTarget'],
    [{ ...ok, contact_ids: Array.from({ length: 21 }, () => CONTACT) }, 'invalidTarget'],
  ])('rejects %j as %s', (body, code) => {
    expect(parseUploadRequest(body)).toEqual({ ok: false, code })
  })
  it('accepts exactly the size limit', () => {
    expect(parseUploadRequest({ ...ok, size: DOCUMENT_MAX_BYTES }).ok).toBe(true)
  })
})

describe('likePattern', () => {
  it('escapes LIKE wildcards', () => {
    expect(likePattern('50%_off\\')).toBe('%50\\%\\_off\\\\%')
  })
})
