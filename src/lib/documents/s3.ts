// S3 / MinIO access for documents. Server-only: reads the secret key
// from the environment and must never be imported by client code.
//
// The bucket is private. Browsers never see credentials — they get
// short-lived presigned URLs for one object at a time.

import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export class DocumentStorageConfigError extends Error {
  constructor(missing: string[]) {
    super(`Document storage is not configured: missing ${missing.join(', ')}`)
    this.name = 'DocumentStorageConfigError'
  }
}

interface StorageConfig {
  endpoint: string
  region: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
}

export function readStorageConfig(env: NodeJS.ProcessEnv = process.env): StorageConfig {
  const required = {
    S3_ENDPOINT: env.S3_ENDPOINT,
    S3_ACCESS_KEY_ID: env.S3_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.S3_SECRET_ACCESS_KEY,
    S3_DOCUMENTS_BUCKET: env.S3_DOCUMENTS_BUCKET,
  }
  const missing = Object.entries(required)
    .filter(([, v]) => !v?.trim())
    .map(([k]) => k)
  if (missing.length) throw new DocumentStorageConfigError(missing)
  return {
    endpoint: required.S3_ENDPOINT!.trim().replace(/\/+$/, ''),
    region: env.S3_REGION?.trim() || 'us-east-1',
    bucket: required.S3_DOCUMENTS_BUCKET!.trim(),
    accessKeyId: required.S3_ACCESS_KEY_ID!.trim(),
    secretAccessKey: required.S3_SECRET_ACCESS_KEY!,
  }
}

let cached: { client: S3Client; bucket: string } | null = null

function storage(): { client: S3Client; bucket: string } {
  if (!cached) {
    const cfg = readStorageConfig()
    cached = {
      bucket: cfg.bucket,
      client: new S3Client({
        endpoint: cfg.endpoint,
        region: cfg.region,
        // MinIO serves buckets on the path, not as subdomains.
        forcePathStyle: true,
        credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
        // Without these the SDK adds CRC32 checksum parameters to presigned
        // PUT URLs, which a plain browser upload cannot satisfy.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
      }),
    }
  }
  return cached
}

/** Test hook. */
export function __resetDocumentStorage(): void {
  cached = null
}

function isNotFound(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } }
  return e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404
}

/**
 * URL the browser PUTs the file to. Content-Length and Content-Type are
 * part of the signature, so the upload must be exactly the declared
 * size and type — a larger body is rejected by the bucket.
 */
export async function presignUpload(
  key: string,
  opts: { contentType: string; contentLength: number; expiresIn: number },
): Promise<string> {
  const { client, bucket } = storage()
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: opts.contentType,
      ContentLength: opts.contentLength,
    }),
    {
      expiresIn: opts.expiresIn,
      signableHeaders: new Set(['content-length', 'content-type']),
      unhoistableHeaders: new Set(['content-length', 'content-type']),
    },
  )
}

export async function presignDownload(
  key: string,
  opts: { expiresIn: number; contentDisposition: string; contentType?: string },
): Promise<string> {
  const { client, bucket } = storage()
  return getSignedUrl(
    client,
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ResponseContentDisposition: opts.contentDisposition,
      ResponseContentType: opts.contentType,
    }),
    { expiresIn: opts.expiresIn },
  )
}

/** Size and type of a stored object, or null when it does not exist. */
export async function statObject(
  key: string,
): Promise<{ size: number; contentType: string | null } | null> {
  const { client, bucket } = storage()
  try {
    const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
    return { size: head.ContentLength ?? 0, contentType: head.ContentType ?? null }
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
}

export async function putObject(key: string, body: Uint8Array, contentType: string): Promise<void> {
  const { client, bucket } = storage()
  await client.send(
    new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
  )
}

/** The first `maxBytes` of an object as UTF-8 text, and whether more follows. */
export async function readObjectText(
  key: string,
  maxBytes: number,
): Promise<{ text: string; truncated: boolean } | null> {
  const { client, bucket } = storage()
  try {
    const res = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${maxBytes - 1}` }),
    )
    const bytes = (await res.Body?.transformToByteArray()) ?? new Uint8Array()
    // Content-Range is "bytes 0-N/total"; without it the whole object fit.
    const total = Number(res.ContentRange?.split('/')[1])
    return {
      text: new TextDecoder('utf-8').decode(bytes),
      truncated: Number.isFinite(total) && total > bytes.byteLength,
    }
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
}

/**
 * The whole object, for attaching to an email. Returns null when the
 * object is missing, and 'too_large' without reading it when the stored
 * size is over `maxBytes`.
 */
export async function readObjectBytes(
  key: string,
  maxBytes: number,
): Promise<Uint8Array | 'too_large' | null> {
  const { client, bucket } = storage()
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
    if ((res.ContentLength ?? 0) > maxBytes) {
      // Stop the download instead of leaving the socket to time out.
      ;(res.Body as { destroy?: () => void } | undefined)?.destroy?.()
      return 'too_large'
    }
    const bytes = (await res.Body?.transformToByteArray()) ?? new Uint8Array()
    return bytes.byteLength > maxBytes ? 'too_large' : bytes
  } catch (err) {
    if (isNotFound(err)) return null
    throw err
  }
}

/** Deleting a missing object is not an error in S3. */
export async function deleteObject(key: string): Promise<void> {
  const { client, bucket } = storage()
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
}

/** Create the documents bucket if it is missing. Used by the setup script. */
export async function ensureBucket(): Promise<'exists' | 'created'> {
  const { client, bucket } = storage()
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }))
    return 'exists'
  } catch (err) {
    if (!isNotFound(err)) throw err
  }
  await client.send(new CreateBucketCommand({ Bucket: bucket }))
  return 'created'
}
