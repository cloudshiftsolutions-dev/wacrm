'use client'

import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { useTranslations } from 'next-intl'

import type { DashboardOverview } from '@/lib/dashboard/overview'
import { minutesBetween } from '@/lib/dashboard/overview'
import { cn } from '@/lib/utils'
import { FailedMessagesDialog } from './failed-messages-dialog'
import { Skeleton } from './skeleton'
import { useFormatDuration } from './use-format-duration'

// What needs a person right now, as one strip. Only the count that
// needs action is coloured, so a calm day reads calm.
type Tone = 'accent' | 'critical' | 'plain' | 'quiet'

const VALUE_CLASS: Record<Tone, string> = {
  accent: 'text-primary',
  critical: 'text-status-critical',
  plain: 'text-foreground',
  quiet: 'text-muted-foreground',
}

const SEGMENT_CLASS =
  'group flex min-w-0 items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none xl:border-l xl:border-border xl:first:border-l-0'

function Segment({
  tone,
  value,
  label,
  meta,
}: {
  tone: Tone
  value: number
  label: string
  meta: ReactNode
}) {
  return (
    <>
      <span className={cn('min-w-5 text-[22px] leading-6 font-medium tabular-nums', VALUE_CLASS[tone])}>
        {value}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">{meta}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground/70 transition-colors group-hover:text-foreground"
        strokeWidth={1.75}
        aria-hidden
      />
    </>
  )
}

export function AttentionRow({
  data,
  now,
  onlineCount,
}: {
  data: DashboardOverview | null
  now: number
  onlineCount: number
}) {
  const t = useTranslations('Dashboard.overview.attention')
  const formatDuration = useFormatDuration()
  const [failedOpen, setFailedOpen] = useState(false)

  if (!data) return <Skeleton className="h-[74px] rounded-2xl" />

  const a = data.attention
  const oldest = a.oldestWaitingSince ? formatDuration(minutesBetween(a.oldestWaitingSince, now)) : null

  return (
    <div className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-2xl bg-card ring-1 ring-border xl:divide-y-0 xl:grid-cols-[1.25fr_1fr_1fr_1fr]">
      <Link href="/inbox?filter=waiting" className={SEGMENT_CLASS}>
        <Segment
          tone={a.waiting > 0 ? 'accent' : 'quiet'}
          value={a.waiting}
          label={t('waiting')}
          meta={
            oldest
              ? t('waitingMeta', { wait: oldest, count: a.waitingOverTarget })
              : t('waitingNone')
          }
        />
      </Link>
      <Link href="/inbox?filter=unassigned" className={SEGMENT_CLASS}>
        <Segment
          tone={a.unassigned > 0 ? 'plain' : 'quiet'}
          value={a.unassigned}
          label={t('unassigned')}
          meta={t('onlineNow', { count: onlineCount })}
        />
      </Link>
      <Link href="/inbox?filter=expiring" className={SEGMENT_CLASS}>
        <Segment
          tone={a.windowsClosing > 0 ? 'plain' : 'quiet'}
          value={a.windowsClosing}
          label={t('closing')}
          meta={t('closingMeta')}
        />
      </Link>
      <button type="button" className={SEGMENT_CLASS} onClick={() => setFailedOpen(true)}>
        <Segment
          tone={a.failed > 0 ? 'critical' : 'quiet'}
          value={a.failed}
          label={t('failed')}
          meta={t('failedMeta')}
        />
      </button>
      <FailedMessagesDialog
        open={failedOpen}
        onOpenChange={setFailedOpen}
        messages={a.failedMessages}
        total={a.failed}
      />
    </div>
  )
}
