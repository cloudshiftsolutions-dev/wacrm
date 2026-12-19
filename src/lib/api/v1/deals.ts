// ============================================================
// Shared deal logic for the public API (v1).
//
// POST /api/v1/deals creates a deal for a contact. The contact is found or
// created by phone (the same rule as POST /api/v1/contacts). The deal goes into
// the given pipeline and stage, or into the account's first pipeline at its
// first stage when none is given.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import { APP_CURRENCY } from '@/lib/currency';
import { ContactError, findOrCreateContact, resolveAuditUserId } from '@/lib/api/v1/contacts';

export interface DealInput {
  phone: string;
  name?: string;
  email?: string;
  company?: string;
  title?: string;
  notes?: string;
  value?: number;
  pipelineId?: string;
  stageId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TEXT = 2000;

/** Checks a request body and returns a typed input. Throws ContactError (400) with a message for the caller. */
export function parseDealBody(body: Record<string, unknown>): DealInput {
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (!phone) throw new ContactError("'phone' is required", 400);

  const text = (key: string, max = 255): string | undefined => {
    const v = body[key];
    if (v === undefined || v === null) return undefined;
    if (typeof v !== 'string') throw new ContactError(`'${key}' must be text`, 400);
    const t = v.trim();
    if (t.length > max) throw new ContactError(`'${key}' is too long`, 400);
    return t || undefined;
  };

  let value: number | undefined;
  if (body.value !== undefined && body.value !== null) {
    const n = Number(body.value);
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) {
      throw new ContactError("'value' must be a number from 0 to 10000000", 400);
    }
    value = n;
  }

  const id = (key: string): string | undefined => {
    const v = text(key, 64);
    if (v !== undefined && !UUID.test(v)) throw new ContactError(`'${key}' must be an id`, 400);
    return v;
  };

  return {
    phone,
    name: text('name'),
    email: text('email'),
    company: text('company'),
    title: text('title'),
    notes: text('notes', MAX_TEXT),
    value,
    pipelineId: id('pipeline_id'),
    stageId: id('stage_id'),
  };
}

/** The pipeline and stage a deal goes into. Explicit ids must belong to this account. */
export async function resolvePipelineAndStage(
  db: SupabaseClient,
  accountId: string,
  pipelineId?: string,
  stageId?: string
): Promise<{ pipelineId: string; stageId: string }> {
  let pipeline: { id: string } | null = null;
  if (pipelineId) {
    const { data } = await db
      .from('pipelines')
      .select('id')
      .eq('id', pipelineId)
      .eq('account_id', accountId)
      .maybeSingle();
    pipeline = data as { id: string } | null;
    if (!pipeline) throw new ContactError('Pipeline not found', 404);
  } else {
    const { data } = await db
      .from('pipelines')
      .select('id')
      .eq('account_id', accountId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    pipeline = data as { id: string } | null;
    if (!pipeline) throw new ContactError('This account has no pipeline yet. Create one in the app first.', 409);
  }

  if (stageId) {
    const { data } = await db
      .from('pipeline_stages')
      .select('id')
      .eq('id', stageId)
      .eq('pipeline_id', pipeline.id)
      .maybeSingle();
    if (!data) throw new ContactError('Stage not found in that pipeline', 404);
    return { pipelineId: pipeline.id, stageId };
  }

  const { data: first } = await db
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', pipeline.id)
    .order('position', { ascending: true })
    .limit(1)
    .maybeSingle();
  if (!first) throw new ContactError('The pipeline has no stages yet', 409);
  return { pipelineId: pipeline.id, stageId: (first as { id: string }).id };
}

/** Creates the deal. Returns the new deal's id and where it went. */
export async function createDeal(
  db: SupabaseClient,
  accountId: string,
  input: DealInput
): Promise<{ id: string; contact_id: string; pipeline_id: string; stage_id: string; contact_created: boolean }> {
  const auditUserId = await resolveAuditUserId(db, accountId);
  const { id: contactId, created } = await findOrCreateContact(db, accountId, auditUserId, {
    phone: input.phone,
    name: input.name,
    email: input.email,
    company: input.company,
  });
  const { pipelineId, stageId } = await resolvePipelineAndStage(db, accountId, input.pipelineId, input.stageId);

  const title = input.title ?? input.name ?? input.company ?? input.phone;
  const { data, error } = await db
    .from('deals')
    .insert({
      user_id: auditUserId,
      account_id: accountId,
      pipeline_id: pipelineId,
      stage_id: stageId,
      contact_id: contactId,
      title: title.slice(0, 255),
      value: input.value ?? 0,
      currency: APP_CURRENCY,
      notes: input.notes ?? null,
      status: 'open',
    })
    .select('id')
    .single();
  if (error || !data) {
    console.error('[api/v1/deals] insert error:', error);
    throw new ContactError('Could not create the deal', 500);
  }
  return {
    id: (data as { id: string }).id,
    contact_id: contactId,
    pipeline_id: pipelineId,
    stage_id: stageId,
    contact_created: created,
  };
}
