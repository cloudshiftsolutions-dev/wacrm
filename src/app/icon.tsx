import { ImageResponse } from "next/og";

// The Closer mark as the favicon: a lime chat bubble with a tick on an
// ink square. Matches src/components/brand-mark.tsx.

export const runtime = "edge";
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <svg width="32" height="32" viewBox="0 0 128 128">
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
    ),
    { ...size },
  );
}
