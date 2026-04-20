export function LogoMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-label="Federal PaaS"
    >
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <rect x="18" y="2" width="12" height="12" rx="2" fill="currentColor" fillOpacity="0.15" />
      <rect x="2" y="18" width="12" height="12" rx="2" fill="currentColor" fillOpacity="0.15" />
      <rect x="18" y="18" width="12" height="12" rx="2" />
      <line x1="14" y1="8" x2="18" y2="8" />
      <line x1="24" y1="14" x2="24" y2="18" />
      <line x1="14" y1="24" x2="18" y2="24" />
      <line x1="8" y1="14" x2="8" y2="18" />
    </svg>
  );
}
