import type { Metadata } from 'next';

import { LandingPage } from '@/components/marketing/landing-page';
import { BRAND } from '@/lib/brand';

// The landing page is the one public page worth indexing; the root
// layout keeps everything else out of search results. Signed-in
// visitors never see it: the middleware sends them to /dashboard.
export const metadata: Metadata = {
  title: { absolute: `${BRAND}: a WhatsApp shop that never closes` },
  description:
    'An AI agent that takes WhatsApp orders and payments in Tamil, Tanglish or English, with a shared team inbox for your staff.',
  robots: { index: true, follow: true },
};

export default function RootPage() {
  return <LandingPage />;
}
