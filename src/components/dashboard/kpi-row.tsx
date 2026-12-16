'use client'

import { useFormatter, useTranslations } from 'next-intl'

import { formatCurrency } from '@/lib/currency'
import { compare, type DashboardOverview } from '@/lib/dashboard/overview'
import { ChangeText, KpiTile, KpiTileSkeleton, TargetBar } from './kpi-tile'
import { useFormatDuration } from './use-format-duration'

const GRID = 'grid grid-cols-1 gap-px sm:grid-cols-2 xl:grid-cols-4'

export function KpiRow({
  data,
  currency,
}: {
  data: DashboardOverview | null
  currency: string
}) {
  const t = useTranslations('Dashboard.overview.kpi')
  const tp = useTranslations('Dashboard.overview.pipeline')
  const format = useFormatter()
  const formatDuration = useFormatDuration()

  if (!data) {
    return (
      <div className={GRID}>
        {Array.from({ length: 4 }).map((_, i) => (
          <KpiTileSkeleton key={i} />
        ))}
      </div>
    )
  }

  const { kpis, replies } = data
  const vs = t(`vsPrevious.${data.days}`)

  return (
    <div className={GRID}>
      <KpiTile
        title={t('newConversations')}
        info={t('newConversationsInfo')}
        value={format.number(kpis.newConversations)}
        meta={
          <>
            <ChangeText change={compare(kpis.newConversations, kpis.newConversationsPrevious)} /> {vs}
          </>
        }
      />
      <KpiTile
        title={t('medianReply')}
        info={t('medianReplyInfo')}
        value={replies.medianHuman == null ? t('none') : formatDuration(replies.medianHuman)}
        meta={
          replies.medianHuman == null ? (
            t('target', { minutes: data.replyTargetMinutes })
          ) : (
            <>
              <ChangeText change={compare(replies.medianHuman, replies.medianHumanPrevious, true)} /> ·{' '}
              {t('target', { minutes: data.replyTargetMinutes })}
            </>
          )
        }
        footer={<TargetBar value={replies.medianHuman} target={data.replyTargetMinutes} />}
      />
      <KpiTile
        title={t('resolved')}
        info={t('resolvedInfo')}
        value={format.number(kpis.resolved)}
        meta={
          <>
            <ChangeText change={compare(kpis.resolved, kpis.resolvedPrevious)} /> {vs}
          </>
        }
      />
      <KpiTile
        title={t('dealsWon')}
        info={t('dealsWonInfo')}
        value={formatCurrency(kpis.dealsWonValue, currency)}
        meta={
          <>
            {tp('deals', { count: kpis.dealsWon })} · <ChangeText change={compare(kpis.dealsWon, kpis.dealsWonPrevious)} />{' '}
            {vs}
          </>
        }
      />
    </div>
  )
}
