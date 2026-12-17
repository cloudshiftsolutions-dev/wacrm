import { Bot, Check, GitBranch, Hand, UserRound } from 'lucide-react';

/**
 * Small built pieces of the app for the landing page, with sample data.
 * Each is a picture of the product, so it is hidden from assistive tech
 * behind one label.
 */

const DEALS = [
  { who: 'Meera', item: 'AC service, 2 units', total: '₹1,200', status: 'Won', tone: 'good' },
  { who: 'Arjun', item: 'Annual maintenance plan', total: '₹6,000', status: 'Quote sent', tone: 'info' },
  { who: 'Fatima', item: 'Water purifier install', total: '₹2,500', status: 'New', tone: 'info' },
  { who: 'Daniel', item: 'Office deep clean', total: '₹15,000', status: 'Follow up', tone: 'wait' },
] as const;

/** Today at a glance, floats over the hero chat. */
export function TodayCard({ className = '' }: { className?: string }) {
  return (
    <div
      data-slot="today-card"
      role="img"
      aria-label="Today's sample figures: 18 chats, 6 new deals"
      className={`lp-card lp-today ${className}`}
    >
      <p className="lp-card-label">Today</p>
      <div className="lp-today-row">
        <div>
          <p className="lp-card-figure">18</p>
          <p className="lp-card-sub">chats</p>
        </div>
        <div>
          <p className="lp-card-figure">6</p>
          <p className="lp-card-sub">new deals</p>
        </div>
      </div>
      <div className="lp-bars" aria-hidden="true">
        {[30, 45, 25, 60, 50, 80, 95].map((h, i) => (
          <span key={i} style={{ '--h': `${h}%` } as React.CSSProperties} />
        ))}
      </div>
    </div>
  );
}

/** A chat landing with a teammate, floats over the hero chat. */
export function AssignedToast({ className = '' }: { className?: string }) {
  return (
    <div data-slot="assigned-toast" role="img" aria-label="Sample alert: a chat was assigned to Priya" className={`lp-card lp-toast ${className}`}>
      <span className="lp-toast-icon">
        <UserRound size={18} />
      </span>
      <div>
        <p className="lp-toast-title">Assigned to Priya</p>
        <p className="lp-card-sub">Meera, AC repair</p>
      </div>
    </div>
  );
}

/** How much of the day the agent answered on its own. */
export function AgentShareCard() {
  const share = 78;
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div data-slot="agent-share" role="img" aria-label="Sample day: the agent answered 31 of 40 chats, 9 went to staff" className="lp-card lp-share">
      <div className="lp-card-head">
        <p className="lp-card-label">Chats today</p>
        <Bot size={18} aria-hidden="true" />
      </div>
      <div className="lp-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle cx="60" cy="60" r={r} className="lp-ring-track" />
          <circle
            cx="60"
            cy="60"
            r={r}
            className="lp-ring-fill"
            strokeDasharray={`${(c * share) / 100} ${c}`}
            transform="rotate(-90 60 60)"
          />
        </svg>
        <p className="lp-ring-value">{share}%</p>
      </div>
      <p className="lp-card-sub lp-share-note">answered by the agent</p>
      <dl className="lp-share-split">
        <div>
          <dt>Agent</dt>
          <dd>31</dd>
        </div>
        <div>
          <dt>Staff</dt>
          <dd>9</dd>
        </div>
      </dl>
    </div>
  );
}

const HANDOVER = [
  { icon: Bot, who: 'Agent', text: 'Answered the price of a service visit' },
  { icon: UserRound, who: 'Meera', text: 'Can someone come tomorrow morning?' },
  { icon: Hand, who: 'Handed to Priya', text: 'Fixing a time needs a person' },
  { icon: Check, who: 'Priya', text: 'Done, 10 am tomorrow.' },
] as const;

/** One chat moving from the agent to a person. */
export function HandoverCard() {
  return (
    <div data-slot="handover" role="img" aria-label="Sample chat history: the agent hands a booking request to Priya" className="lp-card lp-handover">
      <div className="lp-card-head">
        <p className="lp-card-label">Activity</p>
        <span className="lp-pill lp-pill-info">Meera</span>
      </div>
      <ol className="lp-timeline">
        {HANDOVER.map(({ icon: Icon, who, text }) => (
          <li key={who}>
            <span className="lp-timeline-dot">
              <Icon size={14} />
            </span>
            <div>
              <p className="lp-timeline-who">{who}</p>
              <p className="lp-card-sub">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

function StatusPill({ status, tone }: { status: string; tone: string }) {
  return <span className={`lp-pill lp-pill-${tone}`}>{status}</span>;
}

/** The deal list: every enquiry with its value and stage. */
export function DealsCard() {
  return (
    <div data-slot="deals-card" role="img" aria-label="Sample deal list with won, quote sent, new and follow-up deals" className="lp-card lp-orders">
      <div className="lp-card-head">
        <p className="lp-card-label">Deals</p>
        <GitBranch size={18} aria-hidden="true" />
      </div>
      <ul className="lp-order-list">
        {DEALS.map((d) => (
          <li key={d.who}>
            <div className="lp-order-main">
              <p className="lp-order-who">{d.who}</p>
              <p className="lp-card-sub">{d.item}</p>
            </div>
            <p className="lp-order-total">{d.total}</p>
            <StatusPill status={d.status} tone={d.tone} />
          </li>
        ))}
      </ul>
    </div>
  );
}
