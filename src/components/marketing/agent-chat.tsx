import { Check, CheckCheck, Sparkles, UserRound } from 'lucide-react';

/**
 * The hero's signature: the AI agent answering one enquiry on WhatsApp
 * from the business's own FAQs, then passing the chat to a teammate.
 * Sample conversation; the business, names and price are samples. A
 * `data-slot`, so a real screenshot can cover it later. The messages
 * arrive one by one in CSS only (no script), and are simply all shown
 * under reduced motion.
 */
const MESSAGES: { from: 'in' | 'out'; text: string; time: string }[] = [
  { from: 'in', text: 'Hi, my AC is leaking water. Do you repair split ACs?', time: '21:47' },
  { from: 'out', text: 'Yes, we do. A leak is usually a blocked drain line. A service visit is ₹600.', time: '21:47' },
  { from: 'in', text: 'Can someone come tomorrow morning?', time: '21:48' },
  {
    from: 'out',
    text: 'I’ll pass this to Priya from our team to fix the time. She’ll message you here.',
    time: '21:48',
  },
];

export function AgentChat() {
  return (
    <div
      data-slot="agent-chat"
      data-kind="product"
      role="img"
      aria-label="A WhatsApp chat in which the AI agent answers a customer's question about AC repair, gives the price of a service visit, then hands the chat to a teammate to fix a time."
      className="lp-screen lp-chat"
    >
      <div className="lp-chat-head" aria-hidden="true">
        <span className="lp-chat-avatar">M</span>
        <span className="lp-chat-who">
          <span className="lp-chat-name">Meera</span>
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
            <UserRound size={16} />
            Handed to Priya
          </span>
        </li>
        <li className="lp-chat-event" style={{ '--i': 5 } as React.CSSProperties}>
          <Check size={14} />
          Priya took over the chat.
        </li>
      </ol>
    </div>
  );
}
