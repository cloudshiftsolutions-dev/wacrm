'use client'

import Link from 'next/link'
import { CheckCircle2 } from 'lucide-react'
import { useTranslations } from 'next-intl'

import { buttonVariants } from '@/components/ui/button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  minutesBetween,
  waitTone,
  type DashboardOverview,
} from '@/lib/dashboard/overview'
import { cn } from '@/lib/utils'
import { EmptyState } from './empty-state'
import { initialsOf } from './initials'
import { Skeleton } from './skeleton'
import { useFormatDuration } from './use-format-duration'

const WAIT_CLASS = {
  critical: 'text-status-critical',
  warning: 'text-status-warning',
  normal: 'text-foreground',
} as const

const WINDOW_WARNING_MINUTES = 120
const WINDOW_MINUTES = 24 * 60

export function ReplyQueueCard({ data, now }: { data: DashboardOverview | null; now: number }) {
  const t = useTranslations('Dashboard.overview.queue')
  const formatDuration = useFormatDuration()
  const names = new Map((data?.replies.team ?? []).map((m) => [m.userId, m.name]))

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
        <CardAction>
          <Link href="/inbox?filter=waiting" className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'text-muted-foreground')}>
            {t('openInbox')}
          </Link>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col px-2">
        {!data ? (
          <div className="space-y-2 px-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : data.attention.queue.length === 0 ? (
          <EmptyState icon={CheckCircle2} title={t('empty')} hint={t('emptyHint')} className="mx-2 flex-1" />
        ) : (
          <>
            <ul className="space-y-0.5">
              {data.attention.queue.map((q, i) => {
                const waited = minutesBetween(q.waitingSince, now)
                const windowLeft = Math.max(0, (new Date(q.windowClosesAt).getTime() - now) / 60_000)
                const windowShare = Math.min(1, windowLeft / WINDOW_MINUTES)
                const closingSoon = windowLeft > 0 && windowLeft <= WINDOW_WARNING_MINUTES
                const name = q.contactName || q.contactPhone || t('unknownContact')
                const assignee = q.assignedAgentId ? names.get(q.assignedAgentId) : null
                return (
                  <li key={q.conversationId}>
                    <Link
                      href={`/inbox?c=${q.conversationId}`}
                      className={cn(
                        'grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                        i === 0 && 'bg-muted/60',
                      )}
                    >
                      <Avatar>
                        {q.avatarUrl ? <AvatarImage src={q.avatarUrl} alt="" /> : null}
                        <AvatarFallback className="text-xs">{initialsOf(name)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{name}</p>
                        <p className="truncate text-[13px] text-muted-foreground">
                          {q.handedOff ? `${t('handedOff')} · ` : null}
                          {q.preview || t('noPreview')}
                        </p>
                      </div>
                      <div className="text-right">
                        <p
                          className={cn(
                            'font-mono text-xs leading-5 tabular-nums',
                            WAIT_CLASS[waitTone(waited, data.replyTargetMinutes)],
                          )}
                        >
                          {formatDuration(waited)}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {assignee ?? (q.assignedAgentId ? t('assigned') : t('unassigned'))}
                        </p>
                      </div>
                      {/* The 24-hour window WhatsApp gives for free-form
                          replies: what's left of it, so the ones about to
                          close stand out. */}
                      <div className="col-start-2 col-end-4 mt-2 flex items-center gap-2">
                        <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-foreground/10">
                          <span
                            className={cn(
                              'block h-full rounded-full',
                              closingSoon ? 'bg-status-warning' : 'bg-muted-foreground',
                            )}
                            style={{ width: `${windowShare * 100}%` }}
                          />
                        </span>
                        <span
                          className={cn(
                            'font-mono text-[11px] whitespace-nowrap tabular-nums',
                            closingSoon ? 'text-status-warning' : 'text-muted-foreground',
                          )}
                        >
                          {t('windowShort', { time: formatDuration(windowLeft) })}
                        </span>
                      </div>
                    </Link>
                  </li>
                )
              })}
            </ul>
            <p className="mt-auto border-t border-border px-3 pt-3 text-xs text-muted-foreground">
              {t('windowCaption')}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  )
}
