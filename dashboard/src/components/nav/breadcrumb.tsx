import Link from "next/link";

export interface BreadcrumbSegment {
  label: string;
  href?: string;
}

export function Breadcrumb({ segments }: { segments: BreadcrumbSegment[] }) {
  return (
    <div className="flex items-center gap-2 text-sm text-[var(--color-text-muted)] mb-4">
      {segments.map((segment, index) => (
        <span key={segment.label} className="flex items-center gap-2">
          {index > 0 && <span>/</span>}
          {segment.href ? (
            <Link
              href={segment.href}
              className="hover:text-[var(--color-text)] transition-colors"
            >
              {segment.label}
            </Link>
          ) : (
            <span className="text-[var(--color-text)]">{segment.label}</span>
          )}
        </span>
      ))}
    </div>
  );
}
