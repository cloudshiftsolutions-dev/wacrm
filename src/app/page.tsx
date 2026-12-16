import type { Metadata } from 'next';

import { LandingPage } from '@/components/marketing/landing-page';
import { BRAND } from '@/lib/brand';

// The landing page is the one public page worth indexing; the root
// layout keeps everything else out of search results. Signed-in
// visitors never see it: the middleware sends them to /dashboard.
export const metadata: Metadata = {
  title: { absolute: `${BRAND}: every WhatsApp chat, one team inbox` },
  description:
    'A shared WhatsApp inbox for your team, with contacts, sales pipelines, broadcasts, automations and AI-drafted replies.',
  robots: { index: true, follow: true },
};

export default function RootPage() {
  return <LandingPage />;
}
