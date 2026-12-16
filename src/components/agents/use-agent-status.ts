'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '@/hooks/use-auth';
import { fetchAccountMembers, memberLabel } from '@/lib/account/members';

export interface AgentStatus {
  configured: boolean;
  model: string | null;
  isActive: boolean;
  autoReply: boolean;
  maxReplies: number | null;
  /** Display name of the hand-off teammate; null = the unassigned queue. */
  handoffName: string | null;
  hasEmbeddingsKey: boolean;
  /** Knowledge documents; null until known. */
  docCount: number | null;
}

const EMPTY: AgentStatus = {
  configured: false,
  model: null,
  isActive: false,
  autoReply: false,
  maxReplies: null,
  handoffName: null,
  hasEmbeddingsKey: false,
  docCount: null,
};

/**
 * Read-only summary of the saved agent for the page header and the
 * playground side panel. `refresh` re-reads it after Setup saves.
 */
export function useAgentStatus() {
  const { accountId } = useAuth();
  const [status, setStatus] = useState<AgentStatus>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    const [cfgRes, docsRes, members] = await Promise.allSettled([
      fetch('/api/ai/config').then((r) => r.json()),
      fetch('/api/ai/knowledge').then((r) => (r.ok ? r.json() : null)),
      fetchAccountMembers(),
    ]);
    if (mine !== seq.current) return;
    const cfg = cfgRes.status === 'fulfilled' ? cfgRes.value : null;
    const docs = docsRes.status === 'fulfilled' ? docsRes.value : null;
    const people = members.status === 'fulfilled' ? members.value : [];
    const handoff = cfg?.handoff_agent_id
      ? people.find((m) => m.user_id === cfg.handoff_agent_id)
      : undefined;
    setStatus({
      configured: Boolean(cfg?.configured),
      model: cfg?.configured ? (cfg.model ?? null) : null,
      isActive: Boolean(cfg?.configured && cfg.is_active),
      autoReply: Boolean(cfg?.configured && cfg.auto_reply_enabled),
      maxReplies: cfg?.configured ? (cfg.auto_reply_max_per_conversation ?? null) : null,
      handoffName: handoff ? memberLabel(handoff) : null,
      hasEmbeddingsKey: Boolean(cfg?.configured && cfg.has_embeddings_key),
      docCount: Array.isArray(docs?.documents) ? docs.documents.length : null,
    });
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!accountId) return;
    // Loads once per account; setters run after the awaits above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [accountId, refresh]);

  const setDocCount = useCallback(
    (docCount: number) => setStatus((s) => (s.docCount === docCount ? s : { ...s, docCount })),
    [],
  );

  return { status, loaded, refresh, setDocCount };
}
