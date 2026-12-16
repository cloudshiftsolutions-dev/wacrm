'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { Bot, FileText, Radio, Workflow, Zap, type LucideIcon } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ratio, type DashboardOverview } from '@/lib/dashboard/overview'
import { cn } from '@/lib/utils'
import { Skeleton } from './skeleton'
import { useFormatDuration } from './use-format-duration'

type Tone = 'good' | 'warning' | 'critical' | 'muted'

const DOT_CLASS: Record<Tone, string> = {
  good: 'bg-status-good',
  warning: 'bg-status-warning',
  critical: 'bg-status-critical',
  muted: 'bg-muted-foreground/50',
}

function HealthRow({
  icon: Icon,
  label,
  status,
  tone,
}: {
  icon: LucideIcon
  label: ReactNode
  status: string
  tone: Tone
}) {
  return (
    <li className="flex h-12 items-center gap-3 text-sm">
      <Icon className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 flex-1 truncate text-foreground">{label}</span>
      <span className="inline-flex shrink-0 items-center gap-2 text-[13px] text-muted-foreground">
        <span className={cn('size-1.5 rounded-full', DOT_CLASS[tone])} aria-hidden />
        {status}
      </span>
    </li>
  )
}

export function CampaignsCard({ data }: { data: DashboardOverview | null }) {
  const t = useTranslations('Dashboard.overview.campaigns')
  const format = useFormatter()
  const formatDuration = useFormatDuration()
  const percent = (v: number | null) =>
    v == null ? t('none') : format.number(v, { style: 'percent', maximumFractionDigits: 1 })

  const c = data?.campaigns
  const b = c?.latestBroadcast
  const success = c ? ratio(c.automationRuns - c.automationFailed, c.automationRuns) : null

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
        <CardAction>
          <Link href="/broadcasts" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'text-muted-foreground')}>
            {t('link')}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!data || !c ? (
          <Skeleton className="h-44 w-full" />
        ) : (
          <>
            {b ? (
              <Link
                href={`/broadcasts/${b.id}`}
                className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-3 text-sm transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <Radio className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-foreground">{b.name}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {t('sentAt', {
                      date: format.dateTime(new Date(b.at), { day: 'numeric', month: 'short' }),
                      count: b.recipients,
                    })}
                  </span>
                </span>
                <dl className="hidden shrink-0 gap-6 text-right sm:flex">
                  {[
                    { label: t('delivered'), value: format.number(b.delivered) },
                    { label: t('read'), value: percent(ratio(b.read, b.delivered)) },
                    { label: t('replied'), value: percent(ratio(b.replied, b.delivered)) },
                    { label: t('failed'), value: format.number(b.failed) },
                  ].map((s) => (
                    <div key={s.label}>
                      <dd className="text-sm text-foreground tabular-nums">{s.value}</dd>
                      <dt className="text-xs text-muted-foreground">{s.label}</dt>
                    </div>
                  ))}
                </dl>
              </Link>
            ) : (
              <p className="flex h-12 items-center gap-3 text-sm text-muted-foreground">
                <Radio className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                {t('noBroadcast')}
              </p>
            )}
            <ul className="divide-y divide-border border-t border-border">
              <HealthRow
                icon={Zap}
                label={t('automations', { count: c.automationRuns })}
                status={c.automationRuns === 0 ? t('noRuns') : t('succeeded', { percent: percent(success) })}
                tone={c.automationRuns === 0 ? 'muted' : c.automationFailed > 0 ? 'warning' : 'good'}
              />
              <HealthRow
                icon={Workflow}
                label={c.topFailingFlow ? t('flowNamed', { name: c.topFailingFlow.name }) : t('flows')}
                status={c.flowFailed > 0 ? t('flowFailed', { count: c.flowFailed }) : t('flowsOk')}
                tone={c.flowFailed > 0 ? 'warning' : 'good'}
              />
              <HealthRow
                icon={Bot}
                label={t('aiReplies', { count: data.replies.ai.replies })}
                status={
                  data.replies.ai.medianMinutes == null
                    ? t('none')
                    : t('aiMedian', { time: formatDuration(data.replies.ai.medianMinutes) })
                }
                tone={'muted'}
              />
              <HealthRow
                icon={FileText}
                label={t('templates', { count: c.templatesApproved })}
                status={c.templatesRejected > 0 ? t('templatesRejected', { count: c.templatesRejected }) : t('templatesOk')}
                tone={c.templatesRejected > 0 ? 'critical' : 'good'}
              />
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  )
}
