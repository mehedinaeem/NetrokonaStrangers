export function BrandIcon({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      width="44"
      height="44"
      viewBox="0 0 48 48"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M7 8h24a10 10 0 0 1 10 10v11H25L13 40v-11H7Z"
        fill="currentColor"
      />
      <path
        d="M15 22V14l14 10V14M34 18v6"
        stroke="var(--paper)"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="35" cy="35" r="6" fill="var(--gold)" />
      <path d="m33 35 1.5 1.5 2.5-3" stroke="#174C3C" strokeWidth="1.5" />
    </svg>
  );
}
export function Brand() {
  return (
    <a href="#/" className="brand" aria-label="Netrokona Strangers — home">
      <BrandIcon />
      <span>
        netrokona
        <span className="wordmark-second">
          strangers<span className="brand-period">.</span>
        </span>
      </span>
    </a>
  );
}
