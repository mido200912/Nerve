export function Logo() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="5"
        stroke="#27272A"
        strokeWidth="1.5"
        fill="#111113"
      />
      <path
        d="M5 12H8.5L10.5 7.5L13.5 16.5L15.5 12H19"
        stroke="#FAFAFA"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="12" r="1.5" fill="#10B981" />
    </svg>
  );
}
