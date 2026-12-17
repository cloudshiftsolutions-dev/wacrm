// Creates the documents bucket if needed and proves the whole storage
// path works: presigned upload, size enforcement, stat, presigned
// download, delete. Run with `npm run documents:storage-check`.
//
// Only ever touches objects under `_storage-check/` in S3_DOCUMENTS_BUCKET.

import {
  deleteObject,
  ensureBucket,
  presignDownload,
  presignUpload,
  readObjectText,
  statObject,
} from '../src/lib/documents/s3.ts'

const key = `_storage-check/${Date.now()}.txt`
const body = new TextEncoder().encode('wacrm documents storage check\n')
let failed = false

function step(ok: boolean, label: string, detail = ''): void {
  if (!ok) failed = true
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`)
}

try {
  step(true, 'bucket', await ensureBucket())

  const uploadUrl = await presignUpload(key, {
    contentType: 'text/plain',
    contentLength: body.byteLength,
    expiresIn: 60,
  })

  const oversize = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain' },
    body: new Uint8Array(body.byteLength + 10),
  })
  step(oversize.status === 403, 'upload of the wrong size is refused', `HTTP ${oversize.status}`)

  const wrongType = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/html' },
    body,
  })
  step(wrongType.status === 403, 'upload of the wrong type is refused', `HTTP ${wrongType.status}`)

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'text/plain' },
    body,
  })
  step(put.ok, 'presigned upload', `HTTP ${put.status}`)

  const stat = await statObject(key)
  step(stat?.size === body.byteLength, 'stat', `${stat?.size} bytes, ${stat?.contentType}`)

  const anonymous = await fetch(uploadUrl.split('?')[0])
  step(anonymous.status === 403, 'object is private without a signature', `HTTP ${anonymous.status}`)

  const downloadUrl = await presignDownload(key, {
    expiresIn: 60,
    contentDisposition: 'attachment; filename="check.txt"',
  })
  const get = await fetch(downloadUrl)
  const text = await get.text()
  step(
    get.ok && text.length === body.byteLength,
    'presigned download',
    `HTTP ${get.status}, ${get.headers.get('content-disposition')}`,
  )

  // The in-app viewer: a file served in place, inside a frame.
  const inlineUrl = await presignDownload(key, {
    expiresIn: 60,
    contentDisposition: 'inline; filename="check.txt"',
    contentType: 'application/pdf',
  })
  const inline = await fetch(inlineUrl)
  await inline.arrayBuffer()
  const frameBlock =
    inline.headers.get('x-frame-options') ??
    (/frame-ancestors/i.test(inline.headers.get('content-security-policy') ?? '')
      ? 'CSP frame-ancestors'
      : null)
  step(
    inline.headers.get('content-type') === 'application/pdf' &&
      (inline.headers.get('content-disposition') ?? '').startsWith('inline') &&
      !frameBlock,
    'file can be viewed in place',
    frameBlock ? `blocked by ${frameBlock}` : `${inline.headers.get('content-type')}`,
  )

  const head = await readObjectText(key, 10)
  step(head?.text.length === 10 && head.truncated === true, 'text preview is cut at the limit')

  const preflight = await fetch(uploadUrl, {
    method: 'OPTIONS',
    headers: {
      Origin: process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000',
      'Access-Control-Request-Method': 'PUT',
      'Access-Control-Request-Headers': 'content-type',
    },
  })
  step(
    !!preflight.headers.get('access-control-allow-origin'),
    'browser uploads allowed (CORS)',
    `allow-origin: ${preflight.headers.get('access-control-allow-origin') ?? 'none'}`,
  )
} catch (err) {
  step(false, 'storage check', err instanceof Error ? `${err.name}: ${err.message}` : String(err))
} finally {
  try {
    await deleteObject(key)
    step((await statObject(key)) === null, 'cleanup')
  } catch (err) {
    step(false, 'cleanup', err instanceof Error ? err.message : String(err))
  }
}

process.exit(failed ? 1 : 0)
