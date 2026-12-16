import Link from 'next/link';
import { MessageSquare } from 'lucide-react';

import { AgentChat } from './agent-chat';
import { BroadcastScreen, InboxScreen, PipelineScreen } from './product-screens';
import { RoiCalculator } from './roi-calculator';
import { ScreenSwitcher } from './screen-switcher';
import { BRAND } from '@/lib/brand';
import './marketing.css';

/** What the agent does in one chat, in the order a customer meets it. */
const SALE = [
  ['Answers in their language', 'Tamil, Tanglish or English, the way the customer wrote.'],
  ['Builds the cart', 'Prices and stock come from your catalogue, never a guess.'],
  ['Takes the address', 'Checks the pincode is one you deliver to.'],
  ['Sends the payment link', 'Razorpay in the chat. Paid only when Razorpay says so.'],
] as const;

const GATEWAY = [
  ['No templates to approve', 'Message any customer, any time, in plain text.'],
  ['Your own number', 'Linked like WhatsApp Web. Customers keep the chat they know.'],
  ['Staff take over', 'Hand any chat to a person, and back to the agent.'],
  ['One off switch', 'Pause the agent for the whole shop in a click.'],
] as const;

const QUESTIONS = [
  [
    'Is this the official WhatsApp Business API?',
    'No. Your number is linked as a device, like WhatsApp Web, so there is no template approval. Keep broadcasts to people who know you: WhatsApp limits numbers that spam.',
  ],
  [
    'Can the AI quote a wrong price?',
    'It reads prices, sizes and stock from your catalogue in each reply, and totals come from checkout.',
  ],
  [
    'What happens when a customer complains?',
    'The agent hands the chat to your team and tells the customer a person will reply.',
  ],
  [
    'Who sees the conversations?',
    'Your team, in one inbox with roles: owner, admin, agent and viewer.',
  ],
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
          <nav aria-label="Page" className="lp-nav-links">
            <a href="#sale" className="lp-link">
              How it sells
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
        <section className="lp-hero">
          <div className="lp-container lp-hero-grid">
            <div className="lp-hero-copy">
              <h1>Your WhatsApp shop never closes.</h1>
              <p className="lp-lead">An AI agent takes orders and payments while your team watches.</p>
              <div className="lp-actions">
                <Link href="/signup" className="lp-btn lp-btn-primary">
                  Create account
                </Link>
                <a href="#roi" className="lp-btn lp-btn-outline">
                  Work out your return
                </a>
              </div>
            </div>
            <AgentChat />
          </div>
        </section>

        <section id="sale" className="lp-section-s" aria-labelledby="lp-sale">
          <div className="lp-container">
            <div className="lp-head">
              <h2 id="lp-sale">One chat, from hello to paid</h2>
            </div>
            <ol className="lp-steps lp-sale">
              {SALE.map(([title, line]) => (
                <li key={title} className="lp-step">
                  <h3>{title}</h3>
                  <p>{line}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-section" aria-labelledby="lp-team">
          <div className="lp-container">
            <div className="lp-head lp-head-split">
              <h2 id="lp-team">Your team sees every chat</h2>
              <p className="lp-lead">Step in, track the deal or message everyone who ordered last month.</p>
            </div>
            <ScreenSwitcher
              label="Product screens"
              tabs={[
                { id: 'inbox', label: 'Inbox', panel: <InboxScreen className="lp-screen-wide" /> },
                { id: 'pipeline', label: 'Pipeline', panel: <PipelineScreen className="lp-screen-wide" /> },
                { id: 'broadcasts', label: 'Broadcasts', panel: <BroadcastScreen className="lp-screen-wide" /> },
              ]}
            />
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

        <section className="lp-section" aria-labelledby="lp-gateway">
          <div className="lp-container lp-rows-grid">
            <h2 id="lp-gateway">Runs on the number you have</h2>
            <dl className="lp-rows">
              {GATEWAY.map(([title, line]) => (
                <div key={title} className="lp-row">
                  <dt>{title}</dt>
                  <dd>{line}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="questions" className="lp-section-s" aria-labelledby="lp-faq">
          <div className="lp-container lp-rows-grid">
            <h2 id="lp-faq">Questions</h2>
            <div className="lp-faq">
              {QUESTIONS.map(([q, a]) => (
                <details key={q} className="lp-faq-item">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-band lp-close" aria-labelledby="lp-close">
          <div className="lp-container">
            <h2 id="lp-close">Open for orders tonight.</h2>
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
