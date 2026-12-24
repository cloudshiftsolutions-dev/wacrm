// ============================================================
// Closer Signals event bodies — parsed once, at the boundary.
//
// The inbound routes hand the raw JSON to these parsers and work with
// the typed result. A body that does not fit is a 400 with a message
// that names the field, never a half-read object.
//
// Only the fields this app uses are read. The signals service sends
// more (score, criteria, profile…) and may add to it; unknown fields
// are ignored so a new field there is not a breaking change here.
// ============================================================

export const LEAD_QUALIFIED = 'lead.qualified';
export const LEAD_UPDATED = 'lead.updated';
export const LEAD_ERASED = 'lead.erased';

const MAX_ID = 200;
const MAX_NAME = 200;
const MAX_EMAIL = 320;
const MAX_PHONE = 40;
const MAX_URL = 2048;
const MAX_TEXT = 2000;
const MAX_TITLE = 300;
const MAX_OUTCOME = 40;

export interface LeadQualified {
  /** The signal id. Travels with the contact into its deals. */
  signalId: string;
  /** The post's author — the contact's name. */
  author: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  /** Where the post is, for whoever opens the contact. */
  url: string | null;
  /** The author's public profile, where a rep can reach them. */
  authorUrl: string | null;
  /** The post's title or first line. */
  title: string | null;
  /** When the post was published, as an ISO time. */
  postedAt: string | null;
  /** The platform the post is on, e.g. `linkedin`. */
  platform: string | null;
  snippet: string | null;
  /** The qualification outcome, e.g. `hot`. */
  outcome: string | null;
  /** The score, 0 to 1. */
  score: number | null;
}

export interface LeadUpdated {
  signalId: string;
  outcome: string | null;
  score: number | null;
  /** When Signals rescored it. Only the newest rescore is kept. */
  rescoredAt: string;
}

export interface LeadErased {
  signalId: string;
}

export interface AttachSignal {
  signalId: string;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
}

function optionalHttpUrl(value: unknown): string | null {
  const text = optionalText(value, MAX_URL);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function optionalTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

function optionalScore(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return value >= 0 && value <= 1 ? value : null;
}

function signalIdOf(body: Record<string, unknown>): string | null {
  const signalId = typeof body.id === 'string' ? body.id.trim() : '';
  return signalId && signalId.length <= MAX_ID ? signalId : null;
}

/** The `event` name of a body, or null when it has none. */
export function eventName(body: unknown): string | null {
  if (!isRecord(body)) return null;
  return optionalText(body.event, MAX_ID);
}

export function parseLeadQualified(body: unknown): Parsed<LeadQualified> {
  if (!isRecord(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const signalId = signalIdOf(body);
  if (!signalId) {
    return { ok: false, message: "'id' is required (the signal id)" };
  }
  const author = typeof body.author === 'string' ? body.author.trim() : '';
  if (!author) {
    return { ok: false, message: "'author' is required" };
  }
  const extracted = isRecord(body.extracted) ? body.extracted : {};

  return {
    ok: true,
    value: {
      signalId,
      author: author.slice(0, MAX_NAME),
      email: optionalText(extracted.email, MAX_EMAIL),
      phone: optionalText(extracted.phone, MAX_PHONE),
      company: optionalText(extracted.company, MAX_NAME),
      url: optionalText(body.url, MAX_URL),
      authorUrl: optionalHttpUrl(body.author_url),
      title: optionalText(body.title, MAX_TITLE),
      postedAt: optionalTime(body.published_at),
      platform: optionalText(body.source, MAX_NAME),
      snippet: optionalText(body.snippet, MAX_TEXT),
      outcome: optionalText(body.outcome, MAX_OUTCOME),
      score: optionalScore(body.score),
    },
  };
}

export function parseLeadUpdated(body: unknown): Parsed<LeadUpdated> {
  if (!isRecord(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const signalId = signalIdOf(body);
  if (!signalId) {
    return { ok: false, message: "'id' is required (the signal id)" };
  }
  const rescoredAt =
    typeof body.updated_at === 'string' ? Date.parse(body.updated_at) : NaN;
  if (Number.isNaN(rescoredAt)) {
    return { ok: false, message: "'updated_at' must be an ISO time" };
  }
  return {
    ok: true,
    value: {
      signalId,
      outcome: optionalText(body.outcome, MAX_OUTCOME),
      score: optionalScore(body.score),
      rescoredAt: new Date(rescoredAt).toISOString(),
    },
  };
}

export function parseLeadErased(body: unknown): Parsed<LeadErased> {
  if (!isRecord(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const signalId = signalIdOf(body);
  if (!signalId) {
    return { ok: false, message: "'id' is required (the signal id)" };
  }
  return { ok: true, value: { signalId } };
}

export function parseAttachSignal(body: unknown): Parsed<AttachSignal> {
  if (!isRecord(body)) {
    return { ok: false, message: 'Request body must be a JSON object' };
  }
  const signalId =
    typeof body.signal_id === 'string' ? body.signal_id.trim() : '';
  if (!signalId || signalId.length > MAX_ID) {
    return { ok: false, message: "'signal_id' is required" };
  }
  // A deal's source is decided when the deal is created, from its
  // contact. Nothing outside the database may declare one later.
  if (body.kind !== 'influenced') {
    return { ok: false, message: "'kind' must be 'influenced'" };
  }
  return { ok: true, value: { signalId } };
}

/**
 * What is stored on the new contact's `referral_source`, so whoever
 * opens it can see which post it came from. Null fields are dropped.
 */
export function referralOf(lead: LeadQualified): Record<string, string> {
  const referral: Record<string, string> = {
    source: 'closer_signals',
    signal_id: lead.signalId,
  };
  if (lead.platform) referral.platform = lead.platform;
  if (lead.url) referral.url = lead.url;
  if (lead.authorUrl) referral.author_url = lead.authorUrl;
  if (lead.title) referral.title = lead.title;
  if (lead.postedAt) referral.posted_at = lead.postedAt;
  if (lead.snippet) referral.snippet = lead.snippet;
  return referral;
}
