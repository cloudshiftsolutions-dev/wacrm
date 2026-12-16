'use client';

import { useEffect, useState } from 'react';

import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';

export interface SettingsHintCounts {
  members: number | null;
  templatesPending: number | null;
}

/**
 * Cheap counts for the settings menu hints (team size, templates waiting
 * for Meta). Two small queries, loaded once per visit; failures just
 * leave the hint out.
 */
export function useSettingsHintCounts(): SettingsHintCounts {
  const { user, accountId } = useAuth();
  const [counts, setCounts] = useState<SettingsHintCounts>({
    members: null,
    templatesPending: null,
  });

  useEffect(() => {
    if (!user || !accountId) return;
    let cancelled = false;
    const supabase = createClient();
    (async () => {
      const [membersRes, pendingRes] = await Promise.allSettled([
        fetch('/api/account/members', { cache: 'no-store' }).then((r) => r.json()),
        supabase
          .from('message_templates')
          .select('id', { count: 'exact', head: true })
          .eq('account_id', accountId)
          .eq('status', 'PENDING'),
      ]);
      if (cancelled) return;
      setCounts({
        members:
          membersRes.status === 'fulfilled' && Array.isArray(membersRes.value?.members)
            ? membersRes.value.members.length
            : null,
        templatesPending:
          pendingRes.status === 'fulfilled' ? (pendingRes.value.count ?? null) : null,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [user, accountId]);

  return counts;
}
