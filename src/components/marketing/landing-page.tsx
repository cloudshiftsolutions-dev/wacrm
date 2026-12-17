import Link from 'next/link';
import { BookOpen, Bot, GitBranch, Hand, Smartphone, UsersRound } from 'lucide-react';
import { BrandMark } from '@/components/brand-mark';

import { AgentChat } from './agent-chat';
import { AgentShareCard, AssignedToast, DealsCard, HandoverCard, TodayCard } from './feature-cards';
import { AutomationScreen, BroadcastScreen, InboxScreen, PipelineScreen } from './product-screens';
import { RoiCalculator } from './roi-calculator';
import { ScreenSwitcher } from './screen-switcher';
import { BRAND } from '@/lib/brand';
import './marketing.css';

/** Real capabilities, set under the hero where a template would put invented stats. */
const FACTS = [
  { icon: BookOpen, label: 'Answers from your own FAQs' },
  { icon: Smartphone, label: 'Your own WhatsApp number' },
  { icon: UsersRound, label: 'Roles for the whole team' },
] as const;

const PILLARS = [
  { icon: Bot, title: 'Answers enquiries', line: 'Replies from your FAQs and policies, at any hour.' },
  { icon: Hand, title: 'Hands over to staff', line: 'Any chat moves to a person in one tap.' },
  { icon: GitBranch, title: 'Tracks every deal', line: 'From first message to won, in one pipeline.' },
] as const;

const ROWS = [
  {
    id: 'agent',
    title: 'It answers while you sleep',
    line: 'Replies come from the FAQs and policies you add, with a limit per chat.',
    card: <AgentShareCard />,
  },
  {
    id: 'handover',
    title: 'Your team steps in when it matters',
    line: 'Complaints and odd requests go to a person, with the whole chat in view.',
    card: <HandoverCard />,
  },
  {
    id: 'deals',
    title: 'Every enquiry becomes a deal',
    line: 'Stage, value and owner on one board, beside the chat it came from.',
    card: <DealsCard />,
  },
] as const;

const QUESTIONS = [
  [
    'Is this the official WhatsApp Business API?',
    'You can use either. Connect the official WhatsApp Business API, or link your number as a device, like WhatsApp Web.',
  ],
  [
    'Where do the agent’s answers come from?',
    'From the FAQs, policies and documents you add. When it cannot answer, it hands the chat to your team.',
  ],
  [
    'What happens when a customer complains?',
    'The agent hands the chat to your team and tells the customer a person will reply.',
  ],
  ['Can I switch the agent off?', 'Yes, for one chat or for the whole account, in one click.'],
  ['Who sees the conversations?', 'Your team, in one inbox with roles: owner, admin, agent and viewer.'],
  [
    'Does it take orders and payments?',
    'Not Closer itself. Genesis, our sales agent and order system, does that and works beside Closer on the same number.',
  ],
] as const;

function Brand() {
  return (
    <Link href="/" className="lp-brand" aria-label={`${BRAND} home`}>
      <BrandMark size={32} />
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
          <nav aria-label="Page" className="lp-nav-links">
            <a href="#features" className="lp-link">
              Features
            </a>
            <a href="#roi" className="lp-link">
              Your return
            </a>
            <a href="#questions" className="lp-link">
              Questions
            </a>
          </nav>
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
        <section className="lp-hero lp-hero-v3">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <h1>Every WhatsApp enquiry gets an answer.</h1>
              <p className="lp-lead">An AI agent replies from your FAQs. Your team closes the deal.</p>
              <div className="lp-actions">
                <Link href="/signup" className="lp-btn lp-btn-primary">
                  Create account
                </Link>
                <a href="#roi" className="lp-btn lp-btn-outline">
                  Work out your return
                </a>
              </div>
              <ul className="lp-facts-v3">
                {FACTS.map(({ icon: Icon, label }) => (
                  <li key={label}>
                    <Icon size={18} aria-hidden="true" />
                    {label}
                  </li>
                ))}
              </ul>
            </div>
            <div className="lp-stage lp-hero-stage">
              <AgentChat />
              <TodayCard className="lp-float lp-float-a" />
              <AssignedToast className="lp-float lp-float-b" />
            </div>
          </div>
        </section>

        <section id="features" className="lp-section" aria-labelledby="lp-app">
          <div className="lp-container">
            <div className="lp-head lp-head-center">
              <h2 id="lp-app">The agent and your team, in one app</h2>
              <p className="lp-lead">Chats, deals, broadcasts and automations, from one WhatsApp number.</p>
            </div>
            <div className="lp-stage lp-app-stage">
              <ScreenSwitcher
                label="App screens"
                tabs={[
                  { id: 'inbox', label: 'Inbox', panel: <InboxScreen className="lp-screen-wide" /> },
                  { id: 'pipeline', label: 'Pipeline', panel: <PipelineScreen className="lp-screen-wide" /> },
                  { id: 'broadcasts', label: 'Broadcasts', panel: <BroadcastScreen className="lp-screen-wide" /> },
                  { id: 'automations', label: 'Automations', panel: <AutomationScreen className="lp-screen-wide" /> },
                ]}
              />
            </div>
            <ul className="lp-pillars">
              {PILLARS.map(({ icon: Icon, title, line }) => (
                <li key={title}>
                  <h3>
                    <Icon size={20} aria-hidden="true" />
                    {title}
                  </h3>
                  <p>{line}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {ROWS.map((row, i) => (
          <section key={row.id} className="lp-section-s" aria-labelledby={`lp-row-${row.id}`}>
            <div className={`lp-container lp-feature${i % 2 ? ' lp-feature-flip' : ''}`}>
              <div className="lp-feature-copy">
                <h2 id={`lp-row-${row.id}`}>{row.title}</h2>
                <p className="lp-lead">{row.line}</p>
                <Link href="/signup" className="lp-btn lp-btn-outline lp-btn-sm">
                  Create account
                </Link>
              </div>
              <div className="lp-stage lp-feature-stage">{row.card}</div>
            </div>
          </section>
        ))}

        <section className="lp-section-s" aria-labelledby="lp-strip">
          <div className="lp-container">
            <div className="lp-strip">
              <h2 id="lp-strip">See what it is worth for your business.</h2>
              <a href="#roi" className="lp-btn lp-btn-outline lp-btn-sm">
                Work it out
              </a>
            </div>
          </div>
        </section>

        <section id="roi" className="lp-band lp-roi-band" aria-labelledby="lp-roi">
          <div className="lp-container">
            <div className="lp-head lp-head-split">
              <h2 id="lp-roi">What it is worth to you</h2>
              <p className="lp-lead">Put in your own numbers. The sum updates as you type.</p>
            </div>
            <RoiCalculator />
          </div>
        </section>

        <section id="questions" className="lp-section" aria-labelledby="lp-faq">
          <div className="lp-container">
            <div className="lp-head">
              <h2 id="lp-faq">Questions, answered</h2>
            </div>
            <div className="lp-faq-grid">
              <aside className="lp-ask">
                <p className="lp-ask-title">Try it on your own number.</p>
                <p className="lp-ask-line">Connect it and watch the first chat come in.</p>
                <Link href="/signup" className="lp-btn lp-btn-primary">
                  Create account
                </Link>
              </aside>
              <div className="lp-faq">
                {QUESTIONS.map(([q, a]) => (
                  <details key={q} className="lp-faq-item">
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="lp-section-s lp-finale" aria-labelledby="lp-close">
          <div className="lp-container">
            <div className="lp-head lp-head-center">
              <h2 id="lp-close">Answer your next enquiry tonight.</h2>
              <div className="lp-actions">
                <Link href="/signup" className="lp-btn lp-btn-primary">
                  Create account
                </Link>
                <Link href="/login" className="lp-btn lp-btn-outline">
                  Sign in
                </Link>
              </div>
            </div>
            <div className="lp-stage lp-finale-stage">
              <PipelineScreen className="lp-finale-screen" />
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer lp-footer-v3">
        <div className="lp-container">
          <div className="lp-footer-cols">
            <div className="lp-footer-brand">
              <Brand />
              <p>An AI agent and team inbox for businesses on WhatsApp.</p>
            </div>
            <nav aria-label="Product" className="lp-footer-col">
              <p>Product</p>
              <a href="#features" className="lp-link">
                Features
              </a>
              <a href="#roi" className="lp-link">
                Your return
              </a>
              <a href="#questions" className="lp-link">
                Questions
              </a>
            </nav>
            <nav aria-label="Account links" className="lp-footer-col">
              <p>Account</p>
              <Link href="/login" className="lp-link">
                Sign in
              </Link>
              <Link href="/signup" className="lp-link">
                Create account
              </Link>
              <Link href="/forgot-password" className="lp-link">
                Reset password
              </Link>
            </nav>
          </div>
          <div className="lp-footer-row">
            <span>
              © {new Date().getFullYear()} {BRAND}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
