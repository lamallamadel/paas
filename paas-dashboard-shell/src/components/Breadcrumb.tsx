import type { Route } from "../types";
import { ChevronRight } from "lucide-react";

type Segment = {
  label: string;
  onClick?: () => void;
};

export function Breadcrumb({
  route,
  navigate,
}: {
  route: Route;
  navigate: (r: Route) => void;
}) {
  const segments: Segment[] = [];

  if (route.view === "project-detail") {
    segments.push({
      label: "Projects",
      onClick: () => navigate({ view: "projects" }),
    });
    segments.push({ label: route.projectName });
  }

  if (route.view === "app-detail") {
    if (route.projectName) {
      segments.push({
        label: "Projects",
        onClick: () => navigate({ view: "projects" }),
      });
      segments.push({
        label: route.projectName,
        onClick: () =>
          navigate({
            view: "project-detail",
            projectName: route.projectName!,
            tab: "",
          }),
      });
      segments.push({
        label: "Apps",
        onClick: () =>
          navigate({
            view: "project-detail",
            projectName: route.projectName!,
            tab: "apps",
          }),
      });
    } else {
      segments.push({
        label: "Apps",
        onClick: () => navigate({ view: "home" }),
      });
    }
    segments.push({ label: route.appName });
  }

  if (segments.length === 0) return null;

  return (
    <nav
      className="flex items-center gap-1.5 text-sm mb-4"
      style={{ color: "var(--color-text-muted)" }}
    >
      {segments.map((seg, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRight size={14} style={{ color: "var(--color-text-faint)" }} />}
          {seg.onClick ? (
            <button
              onClick={seg.onClick}
              className="transition-colors"
              style={{ color: "var(--color-text-muted)" }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "var(--color-text)")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "var(--color-text-muted)")}
            >
              {seg.label}
            </button>
          ) : (
            <span style={{ color: "var(--color-text)" }}>{seg.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
