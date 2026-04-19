import type { Route } from "../types";
import { Home, FolderKanban, Server, ArrowLeft } from "lucide-react";

const GLOBAL_NAV = [
  { label: "Home", view: "home" as const, icon: Home },
  { label: "Projects", view: "projects" as const, icon: FolderKanban },
  { label: "Infrastructure", view: "infrastructure" as const, icon: Server },
];

const APP_TABS = [
  "Overview", "Deployments", "Observability", "Events",
  "Manifests", "Diff", "Doctor", "Settings",
];

const PROJECT_TABS = [
  "Overview", "Apps", "Services", "Status",
  "Events", "Diff", "Doctor", "Settings",
];

export function SidebarShell({
  route,
  navigate,
}: {
  route: Route;
  navigate: (r: Route) => void;
}) {
  const isProjectContext = route.view === "project-detail";
  const isAppContext = route.view === "app-detail";

  return (
    <aside
      className="hidden xl:flex xl:w-72 xl:shrink-0 xl:flex-col xl:border-r"
      style={{
        borderColor: "var(--color-border)",
        background: "var(--color-surface)",
      }}
    >
      {/* Logo */}
      <div className="border-b p-5" style={{ borderColor: "var(--color-border)" }}>
        <button
          onClick={() => navigate({ view: "home" })}
          className="flex items-center gap-2 text-lg font-semibold"
          style={{ color: "var(--color-text)" }}
        >
          <span
            className="inline-block h-3 w-3 rounded-full"
            style={{ background: "var(--color-accent)" }}
          />
          Federal PaaS Console
        </button>

        <div className="mt-3 flex flex-wrap gap-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
          <span
            className="rounded-full border px-2 py-1"
            style={{ borderColor: "var(--color-border)" }}
          >
            federated
          </span>
          <span
            className="rounded-full border px-2 py-1"
            style={{
              borderColor: "rgba(34, 197, 94, 0.3)",
              color: "rgb(134, 239, 172)",
            }}
          >
            governed-write
          </span>
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto p-4">
        {isProjectContext ? (
          <ProjectContextNav route={route} navigate={navigate} />
        ) : isAppContext ? (
          <AppContextNav route={route} navigate={navigate} />
        ) : (
          <GlobalContextNav route={route} navigate={navigate} />
        )}
      </nav>

      {/* Footer */}
      <div className="border-t p-4" style={{ borderColor: "var(--color-border)" }}>
        <div
          className="rounded-lg border p-3"
          style={{
            borderColor: "var(--color-border)",
            background: "var(--color-bg)",
          }}
        >
          <div
            className="text-xs uppercase tracking-wide"
            style={{ color: "var(--color-text-muted)" }}
          >
            Operator surface
          </div>
          <p className="mt-2 text-sm" style={{ color: "var(--color-text-muted)" }}>
            Read platform reality, understand risk, and execute governed actions.
          </p>
        </div>
      </div>
    </aside>
  );
}

function GlobalContextNav({
  route,
  navigate,
}: {
  route: Route;
  navigate: (r: Route) => void;
}) {
  return (
    <div>
      <div
        className="mb-3 text-xs uppercase tracking-wide"
        style={{ color: "var(--color-text-muted)" }}
      >
        Navigation
      </div>
      <div className="space-y-1">
        {GLOBAL_NAV.map((item) => {
          const active = route.view === item.view;
          return (
            <button
              key={item.view}
              onClick={() => navigate({ view: item.view })}
              className="flex items-center gap-2.5 w-full text-left rounded-lg px-3 py-2 text-sm transition-colors"
              style={{
                background: active ? "rgba(124, 58, 237, 0.15)" : "transparent",
                color: active ? "var(--color-accent)" : "var(--color-text-muted)",
              }}
              onMouseEnter={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "var(--color-surface-hover)";
                  e.currentTarget.style.color = "var(--color-text)";
                }
              }}
              onMouseLeave={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "transparent";
                  e.currentTarget.style.color = "var(--color-text-muted)";
                }
              }}
            >
              <item.icon size={16} />
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProjectContextNav({
  route,
  navigate,
}: {
  route: Route;
  navigate: (r: Route) => void;
}) {
  if (route.view !== "project-detail") return null;
  const { projectName, tab } = route;

  return (
    <div>
      <button
        onClick={() => navigate({ view: "projects" })}
        className="flex items-center gap-1 text-sm transition-colors mb-4"
        style={{ color: "var(--color-text-muted)" }}
        onMouseEnter={(e) => (e.currentTarget.style.color = "var(--color-text)")}
        onMouseLeave={(e) => (e.currentTarget.style.color = "var(--color-text-muted)")}
      >
        <ArrowLeft size={14} /> Back to Projects
      </button>

      <div className="mb-1 px-3">
        <div className="text-xs uppercase tracking-wide" style={{ color: "var(--color-text-muted)" }}>
          Project
        </div>
        <div className="mt-1 font-semibold text-sm truncate flex items-center gap-2" style={{ color: "var(--color-text)" }}>
          <span
            className="inline-block h-2 w-2 rounded-full animate-pulse"
            style={{ background: "var(--color-success)" }}
          />
          {projectName}
        </div>
      </div>

      <div className="mt-4 space-y-1">
        {PROJECT_TABS.map((t) => {
          const tabKey = t.toLowerCase();
          const active = tab === tabKey || (tab === "" && t === "Overview");
          return (
            <button
              key={t}
              onClick={() => navigate({ view: "project-detail", projectName, tab: tabKey === "overview" ? "" : tabKey })}
              className="block w-full text-left rounded-lg px-3 py-2 text-sm transition-colors"
              style={{
                background: active ? "rgba(124, 58, 237, 0.15)" : "transparent",
                color: active ? "var(--color-accent)" : "var(--color-text-muted)",
              }}
              onMouseEnter={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "var(--color-surface-hover)";
                  e.currentTarget.style.color = "var(--color-text)";
                }
              }}
              onMouseLeave={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "transparent";
                  e.currentTarget.style.color = "var(--color-text-muted)";
                }
              }}
            >
              {t}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AppContextNav({
  route,
  navigate,
}: {
  route: Route;
  navigate: (r: Route) => void;
}) {
  if (route.view !== "app-detail") return null;
  const { appName, projectName, tab } = route;

  return (
    <div>
      <button
        onClick={() =>
          projectName
            ? navigate({ view: "project-detail", projectName, tab: "apps" })
            : navigate({ view: "projects" })
        }
        className="flex items-center gap-1 text-sm transition-colors mb-4"
        style={{ color: "var(--color-text-muted)" }}
        onMouseEnter={(e) => (e.currentTarget.style.color = "var(--color-text)")}
        onMouseLeave={(e) => (e.currentTarget.style.color = "var(--color-text-muted)")}
      >
        <ArrowLeft size={14} /> {projectName ? `Back to ${projectName}` : "Back to Projects"}
      </button>

      <div className="mb-4 px-3">
        <div className="text-xs uppercase tracking-wide" style={{ color: "var(--color-text-muted)" }}>
          Application
        </div>
        <div className="mt-1 font-semibold text-sm truncate" style={{ color: "var(--color-text)" }}>
          {appName}
        </div>
      </div>

      <div className="space-y-1">
        {APP_TABS.map((t) => {
          const tabKey = t.toLowerCase();
          const active = tab === tabKey || (tab === "" && t === "Overview");
          return (
            <button
              key={t}
              onClick={() => navigate({ view: "app-detail", appName, projectName, tab: tabKey === "overview" ? "" : tabKey })}
              className="block w-full text-left rounded-lg px-3 py-2 text-sm transition-colors"
              style={{
                background: active ? "rgba(124, 58, 237, 0.15)" : "transparent",
                color: active ? "var(--color-accent)" : "var(--color-text-muted)",
              }}
              onMouseEnter={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "var(--color-surface-hover)";
                  e.currentTarget.style.color = "var(--color-text)";
                }
              }}
              onMouseLeave={(e) => {
                if (!active) {
                  e.currentTarget.style.background = "transparent";
                  e.currentTarget.style.color = "var(--color-text-muted)";
                }
              }}
            >
              {t}
            </button>
          );
        })}
      </div>
    </div>
  );
}
