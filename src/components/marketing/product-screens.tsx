import {
  Clock,
  GitBranch,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  Tag,
  UserPlus,
  Zap,
} from 'lucide-react';

import { cn } from '@/lib/utils';
import './marketing.css';

/**
 * The app rebuilt with sample data, for the landing page and the auth
 * screens. Every name, message and amount here is a sample.
 *
 * Each screen is a `data-slot`: drop an <img> of the real screen in as
 * its first child and it covers the built version.
 */

function Screen({
  slot,
  label,
  className,
  children,
}: {
  slot: string;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      data-slot={slot}
      data-kind="product"
      role="img"
      aria-label={label}
      className={cn('lp-screen', className)}
    >
      {children}
    </div>
  );
}

const CONVERSATIONS = [
  { name: 'Meera', preview: 'Can someone come tomorrow morning?', time: '10:42', unread: 2, active: true },
  { name: 'Arjun', preview: 'Payment done, sharing the receipt', time: '10:31', unread: 1 },
  { name: 'Fatima', preview: 'Do you also install water purifiers?', time: '09:58' },
  { name: 'Daniel', preview: 'Thanks, that works for me', time: '09:20' },
  { name: 'Sofia', preview: 'Is the monthly plan still available?', time: 'Mon' },
  { name: 'Kiran', preview: 'Please send your price list', time: 'Mon' },
];

export function InboxScreen({ className }: { className?: string }) {
  return (
    <Screen
      slot="inbox"
      label="The shared inbox: a list of conversations beside an open chat with a customer."
      className={className}
    >
      <div className="sc-inbox" aria-hidden="true">
        <div className="sc-list">
          <div className="sc-field">
            <Search size={16} />
            Search conversations
          </div>
          {CONVERSATIONS.map((c) => (
            <div key={c.name} className="sc-conv" data-active={c.active ? '' : undefined}>
              <span className="sc-avatar">{c.name[0]}</span>
              <span className="min-w-0">
                <span className="sc-strong block">{c.name}</span>
                <span className="sc-muted sc-truncate block">{c.preview}</span>
              </span>
              <span className="sc-conv-meta">
                <span className="sc-muted sc-num">{c.time}</span>
                {c.unread ? <span className="sc-count sc-num">{c.unread}</span> : null}
              </span>
            </div>
          ))}
        </div>

        <div className="sc-thread">
          <div className="sc-thread-head">
            <div className="sc-thread-who">
              <span className="sc-avatar">M</span>
              <span className="min-w-0">
                <span className="sc-strong block">Meera</span>
                <span className="sc-muted sc-num block">+91 90000 00000</span>
              </span>
            </div>
            <div className="sc-thread-tools">
              <span className="sc-chip">
                <UserPlus size={16} />
                Kavya
              </span>
              <span className="sc-chip sc-chip-good">Open</span>
            </div>
          </div>

          <div className="sc-messages">
            <p className="sc-bubble">
              Hi, my AC is leaking water. Can someone take a look?
              <time>10:38</time>
            </p>
            <p className="sc-note">Assigned to Kavya</p>
            <p className="sc-bubble sc-bubble-out">
              Of course. We have 10 am or 4 pm free tomorrow.
              <time>10:40</time>
            </p>
            <p className="sc-bubble">
              10 am please.
              <time>10:42</time>
            </p>
          </div>

          <div className="sc-composer">
            <div className="sc-field">Write a reply</div>
            <span className="sc-action sc-action-quiet">
              <Sparkles size={16} />
              Draft
            </span>
            <span className="sc-action">
              <Send size={16} />
              Send
            </span>
          </div>
        </div>
      </div>
    </Screen>
  );
}

const STAGES = [
  {
    name: 'New lead',
    deals: [
      { title: 'AC service, 2 units', who: 'Meera', value: '₹1,200' },
      { title: 'Water purifier install', who: 'Sofia', value: '₹2,500' },
      { title: 'Kitchen plumbing', who: 'Kiran', value: '₹1,800' },
      { title: 'Fan installation', who: 'Daniel', value: '₹900' },
    ],
  },
  {
    name: 'Qualified',
    deals: [
      { title: 'Office deep clean', who: 'Arjun', value: '₹15,000' },
      { title: 'Annual maintenance plan', who: 'Daniel', value: '₹6,000' },
      { title: 'Geyser repair', who: 'Fatima', value: '₹1,500' },
    ],
  },
  {
    name: 'Proposal sent',
    deals: [
      { title: 'Apartment block contract', who: 'Fatima', value: '₹80,000' },
      { title: 'Clinic AC servicing', who: 'Meera', value: '₹20,000' },
    ],
  },
  {
    name: 'Won',
    deals: [
      { title: 'Showroom maintenance', who: 'Arjun', value: '₹30,000' },
      { title: 'Washing machine repair', who: 'Sofia', value: '₹1,100' },
    ],
  },
];

export function PipelineScreen({ className }: { className?: string }) {
  return (
    <Screen
      slot="pipeline"
      label="The sales pipeline: deals as cards in four stages, from new lead to won."
      className={className}
    >
      <div className="sc-board" aria-hidden="true">
        {STAGES.map((stage) => (
          <div key={stage.name} className="sc-stage">
            <div className="sc-stage-head">
              <span className="sc-strong">{stage.name}</span>
              <span className="sc-muted sc-num">{stage.deals.length}</span>
            </div>
            {stage.deals.map((deal) => (
              <div key={deal.title} className="sc-deal">
                <span className="sc-strong">{deal.title}</span>
                <div className="sc-deal-foot">
                  <span className="sc-chip">
                    <MessageSquare size={16} />
                    {deal.who}
                  </span>
                  <span className="sc-deal-value sc-num">{deal.value}</span>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Screen>
  );
}

const RECIPIENTS = [
  { name: 'Meera', status: 'Replied', tone: 'sc-chip-good' },
  { name: 'Arjun', status: 'Read', tone: 'sc-chip-info' },
  { name: 'Fatima', status: 'Read', tone: 'sc-chip-info' },
  { name: 'Daniel', status: 'Delivered', tone: '' },
  { name: 'Sofia', status: 'Delivered', tone: '' },
];

export function BroadcastScreen({ className }: { className?: string }) {
  return (
    <Screen
      slot="broadcast"
      label="A broadcast report: the message that was sent, with counts for sent, delivered, read and replied."
      className={className}
    >
      <div className="sc-broadcast" aria-hidden="true">
        <div className="sc-preview">
          <span className="sc-strong">Summer service offer</span>
          <p className="sc-bubble sc-bubble-out">
            Hi Meera, summer AC servicing is open. Reply BOOK to pick a time.
            <time>Sat 09:00</time>
          </p>
          <span className="sc-chip">
            <Tag size={16} />
            Sent to tag: past customers
          </span>
        </div>
        <div className="sc-report">
          <dl className="sc-stats">
            {[
              ['Sent', '1,200'],
              ['Delivered', '1,150'],
              ['Read', '900'],
              ['Replied', '120'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="sc-muted">{label}</dt>
                <dd className="sc-num">{value}</dd>
              </div>
            ))}
          </dl>
          <table className="sc-table">
            <thead>
              <tr>
                <th scope="col">Recipient</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {RECIPIENTS.map((r) => (
                <tr key={r.name}>
                  <td className="sc-strong">{r.name}</td>
                  <td>
                    <span className={cn('sc-chip', r.tone)}>{r.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Screen>
  );
}

const NODES = [
  { icon: Zap, text: 'When a message contains “price”' },
  { icon: Send, text: 'Send the price list' },
  { icon: Clock, text: 'Wait 1 day' },
  { icon: GitBranch, text: 'If there is no reply' },
  { icon: UserPlus, text: 'Assign to sales and tag “follow up”' },
];

export function AutomationScreen({ className }: { className?: string }) {
  return (
    <Screen
      slot="automation"
      label="An automation: a trigger on an incoming message, followed by a reply, a wait, a condition and an assignment."
      className={className}
    >
      <div className="sc-flow" aria-hidden="true">
        <div className="sc-canvas">
          {NODES.map(({ icon: Icon, text }) => (
            <div key={text} className="sc-node">
              <Icon size={16} />
              <span className="sc-strong">{text}</span>
            </div>
          ))}
        </div>
        <div className="sc-inspector">
          <span className="sc-strong">Trigger</span>
          <label>
            Runs when
            <span className="sc-field">A message arrives</span>
          </label>
          <label>
            And it contains
            <span className="sc-field">price</span>
          </label>
          <span className="sc-chip sc-chip-good">Active</span>
        </div>
      </div>
    </Screen>
  );
}

export function AiDraftScreen({ className }: { className?: string }) {
  return (
    <Screen
      slot="ai-draft"
      label="An AI draft: a customer asks about Sunday visits, and a suggested reply is ready to send or edit."
      className={className}
    >
      <div className="sc-draft-screen" aria-hidden="true">
        <p className="sc-bubble">
          Hi, I’d like to get my AC serviced.
          <time>11:02</time>
        </p>
        <p className="sc-bubble sc-bubble-out">
          Happy to help. Which day works for you?
          <time>11:03</time>
        </p>
        <p className="sc-bubble">
          Do you work on Sundays?
          <time>11:05</time>
        </p>
        <div className="sc-draft">
          <div className="sc-draft-head">
            <span className="sc-chip">
              <Sparkles size={16} />
              Draft reply
            </span>
            <span className="sc-muted">From: Working hours</span>
          </div>
          <p className="sc-draft-text">
            Yes, we work every day, Sundays included, between 9 am and 8 pm.
          </p>
          <div className="sc-draft-actions">
            <span className="sc-action">
              <Send size={16} />
              Send
            </span>
            <span className="sc-action sc-action-quiet">Edit</span>
          </div>
        </div>
      </div>
    </Screen>
  );
}
