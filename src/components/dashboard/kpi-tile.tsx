'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Change } from '@/lib/dashboard/overview'
import { cn } from '@/lib/utils'
import { Skeleton } from './skeleton'

const TONE_CLASS = {
  good: 'text-status-good',
  bad: 'text-status-serious',
  neutral: 'text-muted-foreground',
} as const

/** "+12%", "−8%", "New" or "No change", coloured by whether it got better. */
export function ChangeText({ change }: { change: Change }) {
  const t = useTranslations('Dashboard.overview.kpi')
  const label =
    change.percent == null
      ? change.trend === 'flat'
        ? t('noComparison')
        : t('new')
      : change.percent === 0
        ? t('noComparison')
        : `${change.percent > 0 ? '+' : '−'}${Math.abs(change.percent)}%`
  const srLabel =
    change.tone === 'good' ? t('better') : change.tone === 'bad' ? t('worse') : t('unchanged')
  return (
    <span className={cn('tabular-nums', TONE_CLASS[change.tone])}>
      {label}
      <span className="sr-only"> {srLabel}</span>
    </span>
  )
}

export function KpiTile({
  title,
  info,
  value,
  unit,
  meta,
  footer,
}: {
  title: string
  info: string
  value: ReactNode
  unit?: ReactNode
  /** One line under the figure: what the number compares to. */
  meta: ReactNode
  footer?: ReactNode
}) {
  return (
    <div className="flex flex-col rounded-2xl bg-card p-5 ring-1 ring-border">
      <Tooltip>
        <TooltipTrigger
          className="w-fit truncate text-left text-sm text-muted-foreground decoration-muted-foreground/40 decoration-dotted underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-none"
          aria-label={`${title}. ${info}`}
        >
          {title}
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{info}</TooltipContent>
      </Tooltip>
      <p className="mt-3 text-[30px] leading-8 font-medium tracking-[-0.01em] text-foreground tabular-nums">
        {value}
        {unit ? <span className="ml-1.5 text-[15px] font-normal tracking-normal text-muted-foreground">{unit}</span> : null}
      </p>
      <p className="mt-2 truncate text-[13px] text-muted-foreground">{meta}</p>
      {footer}
    </div>
  )
}

export function KpiTileSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-card p-5 ring-1 ring-border">
      <Skeleton className="h-4 w-28" />
      <Skeleton className="h-8 w-20" />
      <Skeleton className="h-4 w-36" />
    </div>
  )
}

/** Where the median reply sits against the team's target (the tick). */
export function TargetBar({ value, target }: { value: number | null; target: number }) {
  const t = useTranslations('Dashboard.overview.kpi')
  const max = target * 2
  const fill = value == null ? 0 : Math.min(100, (value / max) * 100)
  const onTarget = value != null && value <= target
  return (
    <div className="relative mt-3 h-1 rounded-full bg-muted" role="img" aria-label={t('target', { minutes: target })}>
      <div
        className={cn('absolute inset-y-0 left-0 rounded-full', onTarget ? 'bg-muted-foreground' : 'bg-status-serious')}
        style={{ width: `${fill}%` }}
      />
      <div className="absolute -top-1 left-1/2 h-3 w-px bg-muted-foreground" />
    </div>
  )
}
