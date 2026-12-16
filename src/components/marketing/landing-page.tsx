import Link from 'next/link';
import { MessageSquare } from 'lucide-react';

import {
  AiDraftScreen,
  AutomationScreen,
  BroadcastScreen,
  InboxScreen,
  PipelineScreen,
} from './product-screens';
import { ScreenSwitcher } from './screen-switcher';
import { BRAND } from '@/lib/brand';
import './marketing.css';

const AROUND = [
  ['Contacts', 'Tags, custom fields and CSV import, with duplicates caught.'],
  ['Team roles', 'Owner, admin, agent and viewer. Invite teammates by link.'],
  ['Dashboard', 'Reply times, daily volume and pipeline value as they change.'],
  ['API', 'A REST API with scoped keys you can revoke.'],
  ['Languages', 'The interface comes in English, Spanish, Portuguese and Korean.'],
] as const;

const STEPS = [
  ['Connect your number', 'Link your WhatsApp number in Settings.'],
  ['Bring your contacts', 'Import a CSV, or add people as they message you.'],
  ['Invite your team', 'Send a link and pick each person’s role.'],
] as const;

function Brand() {
  return (
    <Link href="/" className="lp-brand" aria-label={`${BRAND} home`}>
      <span className="lp-brand-mark" aria-hidden="true">
        <MessageSquare size={16} />
      </span>
      {BRAND}
    </Link>
  );
}

export function LandingPage() {
  return (
    <div className="lp lp-page">
      <a href="#main" className="lp-skip">
        Skip to content
      </a>

      <header className="lp-nav">
        <div className="lp-container">
          <Brand />
          <nav aria-label="Account" className="lp-nav-actions">
            <Link href="/login" className="lp-link">
              Sign in
            </Link>
            <Link href="/signup" className="lp-btn lp-btn-primary lp-btn-sm">
              Create account
            </Link>
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="lp-hero">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <h1>Every WhatsApp chat, one team inbox.</h1>
              <p className="lp-lead">
                Assign conversations, track deals and send broadcasts from one WhatsApp number.
              </p>
              <div className="lp-actions">
                <Link href="/signup" className="lp-btn lp-btn-primary">
                  Create account
                </Link>
                <Link href="/login" className="lp-btn lp-btn-outline">
                  Sign in
                </Link>
              </div>
            </div>
            <InboxScreen className="lp-screen-tall" />
          </div>
        </section>

        <section className="lp-section-s" aria-labelledby="lp-work">
          <div className="lp-container">
            <div className="lp-head lp-head-split">
              <h2 id="lp-work">From first message to closed deal</h2>
              <p className="lp-lead">
                Deals, broadcasts and automations sit beside the conversation they came from.
              </p>
            </div>
            <ScreenSwitcher
              label="Product screens"
              tabs={[
                {
                  id: 'pipeline',
                  label: 'Pipeline',
                  panel: <PipelineScreen className="lp-screen-wide" />,
                },
                {
                  id: 'broadcasts',
                  label: 'Broadcasts',
                  panel: <BroadcastScreen className="lp-screen-wide" />,
                },
                {
                  id: 'automations',
                  label: 'Automations',
                  panel: <AutomationScreen className="lp-screen-wide" />,
                },
              ]}
            />
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-ai">
          <div className="lp-container lp-split">
            <div className="lp-split-copy">
              <h2 id="lp-ai">Replies drafted from your own answers</h2>
              <p className="lp-lead">
                Add your FAQs and policies. The assistant drafts a reply and an agent sends it.
              </p>
              <dl className="lp-facts">
                <div>
                  <dt>Your key</dt>
                  <dd>It runs on your own OpenAI or Anthropic key.</dd>
                </div>
                <div>
                  <dt>Auto-reply</dt>
                  <dd>Optional, capped per conversation, with a handoff to a person.</dd>
                </div>
              </dl>
            </div>
            <AiDraftScreen />
          </div>
        </section>

        <section className="lp-section-l" aria-labelledby="lp-around">
          <div className="lp-container lp-rows-grid">
            <h2 id="lp-around">Around every conversation</h2>
            <dl className="lp-rows">
              {AROUND.map(([title, line]) => (
                <div key={title} className="lp-row">
                  <dt>{title}</dt>
                  <dd>{line}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-start">
          <div className="lp-container">
            <div className="lp-head">
              <h2 id="lp-start">Three steps to a working inbox</h2>
            </div>
            <ol className="lp-steps">
              {STEPS.map(([title, line]) => (
                <li key={title} className="lp-step">
                  <h3>{title}</h3>
                  <p>{line}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-band" aria-labelledby="lp-close">
          <div className="lp-container">
            <h2 id="lp-close">Put your team in one inbox.</h2>
            <Link href="/signup" className="lp-btn lp-btn-primary">
              Create account
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-container">
          <span className="lp-wordmark" aria-hidden="true">
            {BRAND}
          </span>
          <div className="lp-footer-row">
            <ul className="lp-footer-links">
              <li>
                <Link href="/login" className="lp-link">
                  Sign in
                </Link>
              </li>
              <li>
                <Link href="/signup" className="lp-link">
                  Create account
                </Link>
              </li>
              <li>
                <Link href="/forgot-password" className="lp-link">
                  Reset password
                </Link>
              </li>
            </ul>
            <span>
              © {new Date().getFullYear()} {BRAND}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
