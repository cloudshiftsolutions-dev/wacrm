import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import messages from '@app-messages'

import { ContactReferralSourceLine } from './contact-referral-source'

function render(referralSource: unknown, receivedAt: string | null = '2026-11-01T10:00:00.000Z') {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <ContactReferralSourceLine referralSource={referralSource} receivedAt={receivedAt} />
    </NextIntlClientProvider>,
  )
}

describe('ContactReferralSourceLine', () => {
  it('shows the source, headline and date with a safe outbound link', () => {
    const html = render({
      source_type: 'ad',
      source_url: 'https://fb.me/abc',
      headline: 'Spring sale',
    })

    expect(html).toContain('Came from:')
    expect(html).toContain('Ad')
    expect(html).toContain('Spring sale')
    expect(html).toContain('Nov 1, 2026')
    expect(html).toContain('href="https://fb.me/abc"')
    expect(html).toContain('rel="noopener noreferrer nofollow"')
    expect(html).toContain('target="_blank"')
  })

  it('renders no link for an unsafe source URL', () => {
    const html = render({ source_type: 'post', source_url: 'javascript:alert(1)', headline: 'Launch' })

    expect(html).toContain('Post')
    expect(html).not.toContain('<a')
    expect(html).not.toContain('javascript:')
  })

  it('shows a Closer Signals lead: the post, when it was posted and the author', () => {
    const html = render({
      source: 'closer_signals',
      signal_id: 'sig_1',
      platform: 'linkedin',
      url: 'https://www.linkedin.com/posts/izharullah-umari-28592526b_erp-activity-1',
      author_url: 'https://www.linkedin.com/in/izharullah-umari-28592526b/',
      title: 'Software for a dry fruits trading business',
      posted_at: '2026-12-17T16:28:32.821Z',
      snippet: 'We need an ERP for our dry fruits trading business in Lahore.',
    })

    expect(html).toContain('LinkedIn post')
    expect(html).toContain('href="https://www.linkedin.com/posts/izharullah-umari-28592526b_erp-activity-1"')
    expect(html).toContain('Posted Dec 17, 2026')
    expect(html).toContain('href="https://www.linkedin.com/in/izharullah-umari-28592526b/"')
    expect(html).toContain('Author&#x27;s profile')
    expect(html).toContain('Software for a dry fruits trading business')
    expect(html).toContain('We need an ERP for our dry fruits trading business in Lahore.')
  })

  it('shows a lead filed before Signals sent the author, from what it has', () => {
    const html = render({
      source: 'closer_signals',
      signal_id: 'sig_2',
      platform: 'linkedin',
      url: 'https://www.linkedin.com/posts/a_b-activity-1',
      snippet: 'Looking for a developer.',
      author_url: 'javascript:alert(1)',
    })

    expect(html).toContain('LinkedIn post')
    expect(html).toContain('Looking for a developer.')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('profile')
  })

  it('renders nothing for a contact without a referral', () => {
    expect(render(null, null)).toBe('')
  })
})
