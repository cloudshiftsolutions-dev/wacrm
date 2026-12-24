'use client';

import type { ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { ExternalLink, Megaphone } from 'lucide-react';
import {
  parseReferral,
  safeReferralUrl,
  type ContactReferralSource,
} from '@/lib/contacts/referral-source';

const PLATFORMS: Record<string, string> = {
  linkedin: 'LinkedIn',
  reddit: 'Reddit',
  hackernews: 'Hacker News',
  bluesky: 'Bluesky',
};

function OutboundLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground hover:text-primary"
    >
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

/**
 * A lead from Closer Signals: the post, who wrote it and when, so a rep
 * can reach the author where they posted.
 */
function SignalSource({ referral }: { referral: ContactReferralSource }) {
  const t = useTranslations('Contacts.detailView.referral');
  const format = useFormatter();
  const platform = referral.platform
    ? (PLATFORMS[referral.platform] ?? referral.platform)
    : null;
  const postLabel = platform ? t('signalPost', { platform }) : t('post');
  const postUrl = safeReferralUrl(referral.source_url);
  const profileUrl = safeReferralUrl(referral.author_url);
  const posted = referral.posted_at ? new Date(referral.posted_at) : null;

  return (
    <div className="mt-1.5 space-y-1.5 text-xs text-muted-foreground">
      <p className="flex min-w-0 flex-wrap items-center gap-1">
        <Megaphone className="size-3 shrink-0" />
        <span className="shrink-0">{t('cameFrom')}</span>
        {postUrl ? (
          <OutboundLink href={postUrl}>{postLabel}</OutboundLink>
        ) : (
          <span className="shrink-0 font-medium text-foreground">{postLabel}</span>
        )}
        {posted && !Number.isNaN(posted.getTime()) && (
          <span className="shrink-0">
            · {t('postedOn', { date: format.dateTime(posted, { dateStyle: 'medium' }) })}
          </span>
        )}
        {profileUrl && (
          <>
            <span aria-hidden>·</span>
            <OutboundLink href={profileUrl}>{t('authorProfile')}</OutboundLink>
          </>
        )}
      </p>
      {(referral.headline || referral.body) && (
        <blockquote className="border-l-2 pl-2">
          {referral.headline && (
            <p className="font-medium text-foreground">{referral.headline}</p>
          )}
          {referral.body && (
            <p className="line-clamp-6 whitespace-pre-line" title={referral.body}>
              {referral.body}
            </p>
          )}
        </blockquote>
      )}
    </div>
  );
}

interface ContactReferralSourceProps {
  referralSource: unknown;
  receivedAt?: string | null;
}

export function ContactReferralSourceLine({
  referralSource,
  receivedAt,
}: ContactReferralSourceProps) {
  const t = useTranslations('Contacts.detailView.referral');
  const format = useFormatter();
  const referral = parseReferral(referralSource);
  if (!referral) return null;
  if (referral.source_type === 'signal') return <SignalSource referral={referral} />;

  const sourceLabel =
    referral.source_type === 'ad'
      ? t('ad')
      : referral.source_type === 'post'
        ? t('post')
        : t('other');
  const sourceUrl = safeReferralUrl(referral.source_url);
  const receivedDate = receivedAt ? new Date(receivedAt) : null;
  const parts = [
    referral.headline,
    receivedDate && !Number.isNaN(receivedDate.getTime())
      ? format.dateTime(receivedDate, { dateStyle: 'medium' })
      : null,
  ].filter((part): part is string => Boolean(part));

  return (
    <p className="mt-1.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <Megaphone className="size-3 shrink-0" />
      <span className="shrink-0">{t('cameFrom')}</span>
      {sourceUrl ? (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex shrink-0 items-center gap-0.5 font-medium text-foreground hover:text-primary"
        >
          {sourceLabel}
          <ExternalLink className="size-3" />
        </a>
      ) : (
        <span className="shrink-0 font-medium text-foreground">{sourceLabel}</span>
      )}
      {parts.length > 0 && (
        <span className="truncate" title={parts.join(' · ')}>
          · {parts.join(' · ')}
        </span>
      )}
    </p>
  );
}
