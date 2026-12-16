'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Bot, Play, Settings2, BarChart3 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiConfig } from '@/components/settings/ai-config';
import { useAuth } from '@/hooks/use-auth';
import { canEditSettings } from '@/lib/auth/roles';

type Tab = 'playground' | 'setup' | 'usage';

export default function AgentsPage() {
  const t = useTranslations('Agents');
  const { accountRole } = useAuth();
  const canViewUsage = accountRole ? canEditSettings(accountRole) : false;
  const [tab, setTab] = useState<Tab>('playground');
  const [decided, setDecided] = useState(false);

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config');
        const data = await res.json().catch(() => ({}));
        if (!cancelled) setTab(data?.configured ? 'playground' : 'setup');
      } catch {
        if (!cancelled) setTab('setup');
      } finally {
        if (!cancelled) setDecided(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-7xl">
      {decided ? (
        <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <Bot className="size-6" />
              </span>
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                  {t('title')}
                </h1>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {t('description')}
                </p>
              </div>
            </div>
            <TabsList>
              <TabsTrigger value="playground">
                <Play className="mr-1.5 h-4 w-4" /> {t('tabPlayground')}
              </TabsTrigger>
              <TabsTrigger value="setup">
                <Settings2 className="mr-1.5 h-4 w-4" /> {t('tabSetup')}
              </TabsTrigger>
              {canViewUsage && (
                <TabsTrigger value="usage">
                  <BarChart3 className="mr-1.5 h-4 w-4" /> {t('tabUsage')}
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          <TabsContent value="playground" className="mt-6">
            <AiPlayground onGoToSetup={() => setTab('setup')} />
          </TabsContent>

          <TabsContent value="setup" className="mt-6">
            <AiConfig onOpenPlayground={() => setTab('playground')} />
          </TabsContent>

          {canViewUsage && (
            <TabsContent value="usage" className="mt-6">
              <AiUsageCard />
            </TabsContent>
          )}
        </Tabs>
      ) : (
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Bot className="size-6" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {t('title')}
          </h1>
        </div>
      )}
    </div>
  );
}
