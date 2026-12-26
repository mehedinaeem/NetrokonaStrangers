import type { CSSProperties } from 'react';
const paths = {
  back: 'M20 12H4m6-6-6 6 6 6',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  moon: 'M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z',
  sun: 'M12 3V1m0 22v-2M3 12H1m22 0h-2M5.6 5.6 1.4 1.4m10 10 1.4 1.4M5.6 18.4 1.4-1.4m10-10 1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  lock: 'M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5Zm7 5v2',
  close: 'm6 6 12 12M6 18 18 6',
  flag: 'M5 22V3c5-5 9 5 14 0v11c-5 5-9-5-14 0',
  smile: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM8 9h.01M16 9h.01M8 14q4 5 8 0',
  next: 'm4 5 9 7-9 7ZM19 5v14',
  exit: 'M10 4H4v16h6m4-13 5 5-5 5m-6-5h12',
  tea: 'M4 8h12v8a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5Zm12 1h2a3 3 0 0 1 0 6h-2M7 2v3m5-3v3',
  shield: 'm12 2 8 4v6c0 5-8 10-8 10S4 17 4 12V6Zm-4 10 3 3 5-6',
  wifi: 'M2 8q10-9 20 0M5 12q7-6 14 0m-11 4q4-3 8 0m-4 4h.01',
} as const;
export function Icon({
  name,
  size = 20,
  style,
}: {
  name: keyof typeof paths;
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      <path d={paths[name]} />
    </svg>
  );
}
