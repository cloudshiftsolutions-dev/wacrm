import { Check, CheckCheck, CreditCard, Sparkles } from 'lucide-react';

/**
 * The hero's signature: the sales agent taking one order on WhatsApp, in
 * Tanglish, from question to paid. Sample conversation; the shop, items
 * and amounts are samples. A `data-slot`, so a real screenshot can cover
 * it later. The messages arrive one by one in CSS only (no script), and
 * are simply all shown under reduced motion.
 */
const MESSAGES: { from: 'in' | 'out'; text: string; time: string }[] = [
  { from: 'in', text: 'Vanakkam! Chicken pickle 250g irukka?', time: '21:47' },
  { from: 'out', text: 'Irukku! Chicken pickle 250g, ₹320. Evlo venum?', time: '21:47' },
  { from: 'in', text: 'Rendu podunga. Address pazhaya address dhaan.', time: '21:48' },
  {
    from: 'out',
    text: '2 × Chicken pickle 250g. Subtotal ₹640, delivery ₹60, total ₹700. Indha link-la pay pannunga.',
    time: '21:48',
  },
];

export function AgentChat() {
  return (
    <div
      data-slot="agent-chat"
      data-kind="product"
      role="img"
      aria-label="A WhatsApp chat in which the AI agent answers a customer in Tanglish, builds a cart of two pickles, sends a ₹700 payment link and confirms the order once it is paid."
      className="lp-screen lp-chat"
    >
      <div className="lp-chat-head" aria-hidden="true">
        <span className="lp-chat-avatar">K</span>
        <span className="lp-chat-who">
          <span className="lp-chat-name">Kavitha</span>
          <span className="lp-chat-status">
            <Sparkles size={12} />
            AI agent replying
          </span>
        </span>
      </div>

      <ol className="lp-chat-log" aria-hidden="true">
        {MESSAGES.map((m, i) => (
          <li key={i} className={`lp-msg lp-msg-${m.from}`} style={{ '--i': i } as React.CSSProperties}>
            <p>{m.text}</p>
            <time>
              {m.time}
              {m.from === 'out' ? <CheckCheck size={14} /> : null}
            </time>
          </li>
        ))}
        <li className="lp-msg lp-msg-out lp-msg-pay" style={{ '--i': 4 } as React.CSSProperties}>
          <span className="lp-pay">
            <CreditCard size={16} />
            Pay ₹700 with Razorpay
          </span>
        </li>
        <li className="lp-chat-event" style={{ '--i': 5 } as React.CSSProperties}>
          <Check size={14} />
          Paid. Order 1042 confirmed.
        </li>
      </ol>
    </div>
  );
}
