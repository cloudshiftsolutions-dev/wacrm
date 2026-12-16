/**
 * The Closer mark: a chat bubble with a tick, the sale closed in the chat.
 * Fixed brand colours on purpose, so the logo reads the same in every
 * theme and mode. Source art: the 128px mark in the brand handoff.
 */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="128" height="128" rx="30" fill="#0d0d0d" />
      <path
        d="M24 38a14 14 0 0 1 14-14h52a14 14 0 0 1 14 14v34a14 14 0 0 1-14 14H54l-20 16V86h4a14 14 0 0 1-14-14z"
        fill="#d6f84c"
      />
      <path
        d="M45 56l12 11 26-26"
        fill="none"
        stroke="#0d0d0d"
        strokeWidth="9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
