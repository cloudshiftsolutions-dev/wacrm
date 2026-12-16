import { Bot, Check, CreditCard, Hand, Package, Truck, UserRound } from 'lucide-react';

/**
 * Small built pieces of the app for the landing page, with sample data.
 * Each is a picture of the product, so it is hidden from assistive tech
 * behind one label.
 */

const ORDERS = [
  { id: '1042', who: 'Kavitha', item: '2 × Chicken pickle 250g', total: '₹700', status: 'Paid', tone: 'good' },
  { id: '1041', who: 'Arjun', item: 'Mango thokku 500g', total: '₹420', status: 'Packed', tone: 'info' },
  { id: '1040', who: 'Fatima', item: 'Garlic pickle 250g', total: '₹290', status: 'Shipped', tone: 'info' },
  { id: '1039', who: 'Daniel', item: 'Mixed veg pickle 1kg', total: '₹860', status: 'Awaiting payment', tone: 'wait' },
] as const;

/** Today at a glance, floats over the hero chat. */
export function TodayCard({ className = '' }: { className?: string }) {
  return (
    <div
      data-slot="today-card"
      role="img"
      aria-label="Today's sample figures: 12 orders, ₹8,460 paid"
      className={`lp-card lp-today ${className}`}
    >
      <p className="lp-card-label">Today</p>
      <div className="lp-today-row">
        <div>
          <p className="lp-card-figure">12</p>
          <p className="lp-card-sub">orders</p>
        </div>
        <div>
          <p className="lp-card-figure">₹8,460</p>
          <p className="lp-card-sub">paid</p>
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

/** The moment Razorpay confirms, floats over the hero chat. */
export function PaidToast({ className = '' }: { className?: string }) {
  return (
    <div data-slot="paid-toast" role="img" aria-label="Sample alert: ₹700 received for order 1042" className={`lp-card lp-toast ${className}`}>
      <span className="lp-toast-icon">
        <CreditCard size={18} />
      </span>
      <div>
        <p className="lp-toast-title">₹700 received</p>
        <p className="lp-card-sub">Order 1042, Razorpay</p>
      </div>
    </div>
  );
}

/** How much of the day the agent closed on its own. */
export function AgentShareCard() {
  const share = 78;
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div data-slot="agent-share" role="img" aria-label="Sample day: the agent closed 31 of 40 chats, 9 went to staff" className="lp-card lp-share">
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
      <p className="lp-card-sub lp-share-note">closed by the agent</p>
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
  { icon: Bot, who: 'Agent', text: 'Sent the payment link for ₹700' },
  { icon: UserRound, who: 'Kavitha', text: 'Can it come on Saturday instead?' },
  { icon: Hand, who: 'Handed to Priya', text: 'Delivery date change needs a person' },
  { icon: Check, who: 'Priya', text: 'Done, Saturday it is.' },
] as const;

/** One chat moving from the agent to a person. */
export function HandoverCard() {
  return (
    <div data-slot="handover" role="img" aria-label="Sample chat history: the agent hands a delivery change to Priya" className="lp-card lp-handover">
      <div className="lp-card-head">
        <p className="lp-card-label">Activity</p>
        <span className="lp-pill lp-pill-info">Kavitha</span>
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

/** The order list: stock, payment and dispatch in one place. */
export function OrdersCard() {
  return (
    <div data-slot="orders-card" role="img" aria-label="Sample order list with paid, packed, shipped and awaiting payment orders" className="lp-card lp-orders">
      <div className="lp-card-head">
        <p className="lp-card-label">Orders</p>
        <Package size={18} aria-hidden="true" />
      </div>
      <ul className="lp-order-list">
        {ORDERS.map((o) => (
          <li key={o.id}>
            <div className="lp-order-main">
              <p className="lp-order-who">
                {o.who} <span className="lp-card-sub">#{o.id}</span>
              </p>
              <p className="lp-card-sub">{o.item}</p>
            </div>
            <p className="lp-order-total">{o.total}</p>
            <StatusPill status={o.status} tone={o.tone} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A full-width orders screen for the app tabs. */
export function OrdersScreen({ className = '' }: { className?: string }) {
  return (
    <div data-slot="orders-screen" role="img" aria-label="The orders screen with sample orders" className={`lp-screen lp-orders-screen ${className}`}>
      <div className="lp-os-head">
        <p className="lp-os-title">Orders</p>
        <div className="lp-os-filters" aria-hidden="true">
          <span className="lp-pill lp-pill-on">All</span>
          <span className="lp-pill">Awaiting payment</span>
          <span className="lp-pill">To pack</span>
          <span className="lp-pill">Shipped</span>
        </div>
      </div>
      <div className="lp-os-stats">
        <div className="lp-os-stat">
          <p className="lp-card-sub">Paid today</p>
          <p className="lp-card-figure">₹8,460</p>
        </div>
        <div className="lp-os-stat">
          <p className="lp-card-sub">To pack</p>
          <p className="lp-card-figure">5</p>
        </div>
        <div className="lp-os-stat">
          <p className="lp-card-sub">Out for delivery</p>
          <p className="lp-card-figure">
            3 <Truck size={18} aria-hidden="true" />
          </p>
        </div>
      </div>
      <table className="lp-os-table">
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Customer</th>
            <th scope="col">Items</th>
            <th scope="col">Total</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {ORDERS.map((o) => (
            <tr key={o.id}>
              <td>#{o.id}</td>
              <td>{o.who}</td>
              <td>{o.item}</td>
              <td>{o.total}</td>
              <td>
                <StatusPill status={o.status} tone={o.tone} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
