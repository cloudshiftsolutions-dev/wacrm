'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { BarChart3, BookOpen, Play, SlidersHorizontal, type LucideIcon } from 'lucide-react';

import { AiPlayground } from '@/components/agents/ai-playground';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { useAgentStatus } from '@/components/agents/use-agent-status';
import { AiConfig } from '@/components/settings/ai-config';
import { AiKnowledgeCard } from '@/components/settings/ai-knowledge';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';
import { cn } from '@/lib/utils';

type Tab = 'playground' | 'setup' | 'knowledge' | 'usage';

function Chip({
  children,
  dot,
  mono,
}: {
  children: React.ReactNode;
  dot?: 'on' | 'off';
  mono?: boolean;
}) {
  return (
    <span
      className={cn(
        'inline-flex h-6 items-center gap-1.5 rounded-[6px] border border-border px-2 text-xs whitespace-nowrap text-muted-foreground',
        mono && 'font-mono',
      )}
    >
      {dot ? (
        <span
          className={cn(
            'size-1.5 rounded-full',
            dot === 'on' ? 'bg-status-good' : 'bg-muted-foreground/50',
          )}
        />
      ) : null}
      {children}
    </span>
  );
}

export default function AgentsPage() {
  const t = useTranslations('Agents');
  const { accountId, accountRole } = useAuth();
  const canEdit = accountRole ? canEditSettings(accountRole) : false;
  const { status, loaded, refresh, setDocCount } = useAgentStatus();
  const [tab, setTab] = useState<Tab>('playground');
  const [landed, setLanded] = useState(false);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    if (!loaded || landed) return;
    // One-off choice once the saved agent is known.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLanded(true);
    if (!status.configured) setTab('setup');
  }, [loaded, landed, status.configured]);

  const tabs: { id: Tab; label: string; icon: LucideIcon; count?: number | null }[] = [
    { id: 'playground', label: t('tabPlayground'), icon: Play },
    { id: 'setup', label: t('tabSetup'), icon: SlidersHorizontal },
    { id: 'knowledge', label: t('tabKnowledge'), icon: BookOpen, count: status.docCount },
    ...(canEdit ? [{ id: 'usage' as const, label: t('tabUsage'), icon: BarChart3 }] : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-card dark:bg-background">
      <div className="shrink-0 px-4 pt-4 sm:px-6 sm:pt-5 lg:px-8 lg:pt-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="text-xl leading-7 font-medium tracking-[-0.01em] text-foreground sm:text-[22px]">
              {t('title')}
            </h1>
            <p className="mt-1 max-w-[640px] text-sm text-muted-foreground">{t('description')}</p>
          </div>
          {loaded ? (
            <div className="flex flex-wrap gap-2">
              {status.configured ? (
                <>
                  <Chip dot={status.isActive ? 'on' : 'off'}>
                    {status.isActive ? t('status.on') : t('status.off')}
                  </Chip>
                  <Chip dot={status.autoReply ? 'on' : 'off'}>
                    {status.autoReply ? t('status.autoReplyOn') : t('status.autoReplyOff')}
                  </Chip>
                  {status.model ? <Chip mono>{status.model}</Chip> : null}
                </>
              ) : (
                <Chip dot="off">{t('status.notSetUp')}</Chip>
              )}
            </div>
          ) : null}
        </div>

        <div
          role="tablist"
          className="mt-2 flex h-[52px] items-stretch gap-[22px] overflow-x-auto border-b border-border [scrollbar-width:none] sm:mt-3 sm:gap-7 [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map(({ id, label, icon: Icon, count }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                '-mb-px flex shrink-0 items-center gap-2 border-b-2 text-sm whitespace-nowrap transition-colors',
                tab === id
                  ? 'border-foreground text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-4" strokeWidth={1.5} />
              {label}
              {count != null ? (
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {count}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {/* Panes stay mounted so unsaved Setup edits and the test chat
          survive a tab switch. */}
      <div className={cn('min-h-0 flex-1', tab === 'playground' ? 'flex' : 'hidden')}>
        <AiPlayground status={status} loaded={loaded} onGoToSetup={() => setTab('setup')} />
      </div>
      <div className={cn('min-h-0 flex-1 overflow-y-auto', tab !== 'setup' && 'hidden')}>
        <AiConfig onSaved={refresh} />
      </div>
      <div className={cn('min-h-0 flex-1 overflow-y-auto', tab !== 'knowledge' && 'hidden')}>
        <AiKnowledgeCard
          accountId={accountId}
          canEdit={canEdit}
          hasEmbeddingsKey={status.hasEmbeddingsKey}
          onCountChange={setDocCount}
        />
      </div>
      {canEdit ? (
        <div className={cn('min-h-0 flex-1 overflow-y-auto', tab !== 'usage' && 'hidden')}>
          <AiUsageCard />
        </div>
      ) : null}
    </div>
  );
}
