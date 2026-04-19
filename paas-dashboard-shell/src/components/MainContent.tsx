import type { Route } from "../types";
import { TabBar } from "./TabBar";
import { Breadcrumb } from "./Breadcrumb";
import {
  Activity, Database, HardDrive, Globe, BarChart3,
  Box, Layers, Cpu, MemoryStick, Clock, RefreshCw,
} from "lucide-react";

// ── Mock data ──
const PROJECTS = [
  {
    name: "pilot",
    status: "running",
    namespace: "project-pilot",
    scope: "project",
    apps: [
      { name: "pilot-app", image: "nginxdemos/hello:plain-text", status: "running", replicas: 1, port: 80, host: "pilot.dev.local" },
    ],
    services: [{ name: "postgres", mode: "shared", category: "database" }],
  },
  {
    name: "ghost-registry",
    status: "running",
    namespace: "ghost-registry",
    scope: "project",
    apps: [
      { name: "ghost-registry", image: "ghost-registry:dev", status: "running", replicas: 1, port: 2368, host: "registry.dev.local" },
    ],
    services: [],
  },
  {
    name: "ghost-deployments",
    status: "running",
    namespace: "ghost-deployments",
    scope: "project",
    apps: [
      { name: "ghost-deployments", image: "ghost-marketplace:dev", status: "running", replicas: 1, port: 2368, host: "marketplace.dev.local" },
    ],
    services: [],
  },
];

const ALL_APPS = PROJECTS.flatMap((p) =>
  p.apps.map((a) => ({ ...a, project: p.name }))
);

const INFRA_MODULES = [
  { name: "Database", status: "ok", icon: Database, detail: "PostgreSQL 16.2 — 3 instances", usage: 45 },
  { name: "Cache", status: "ok", icon: HardDrive, detail: "Redis 7.2 — shared pool", usage: 22 },
  { name: "Storage", status: "ok", icon: HardDrive, detail: "Longhorn v1.6 — 3 replicas", usage: 38 },
  { name: "Edge", status: "warn", icon: Globe, detail: "Traefik 3.1 — 2 cert renewals pending", usage: 71 },
  { name: "Observability", status: "ok", icon: BarChart3, detail: "Prometheus + Loki + Grafana", usage: 55 },
];

const APP_TABS = ["Overview", "Deployments", "Observability", "Events", "Manifests", "Diff", "Doctor", "Settings"];
const PROJECT_TABS = ["Overview", "Apps", "Services", "Status", "Events", "Diff", "Doctor", "Settings"];

// ── Main content router ──
export function MainContent({
  route,
  navigate,
}: {
  route: Route;
  navigate: (r: Route) => void;
}) {
  switch (route.view) {
    case "home":
      return <HomeView navigate={navigate} />;
    case "projects":
      return <ProjectsListView navigate={navigate} />;
    case "infrastructure":
      return <InfrastructureView />;
    case "project-detail":
      return <ProjectDetailView route={route} navigate={navigate} />;
    case "app-detail":
      return <AppDetailView route={route} navigate={navigate} />;
  }
}

// ── Home ──
function HomeView({ navigate }: { navigate: (r: Route) => void }) {
  const metrics = [
    { label: "Projects", value: "3", color: "var(--color-primary)" },
    { label: "Total Apps", value: "5", color: "var(--color-blue)" },
    { label: "Running", value: "5", color: "var(--color-success)" },
    { label: "Services", value: "1", color: "var(--color-warning)" },
    { label: "Errors", value: "0", color: "var(--color-error)" },
  ];

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-semibold" style={{ color: "var(--color-text)" }}>
          Platform Overview
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--color-text-muted)" }}>
          Federated control plane at a glance
        </p>
      </div>

      {/* Health strip */}
      <Card className="mb-6">
        <div className="flex items-center gap-4">
          <span className="text-xs uppercase tracking-wide" style={{ color: "var(--color-text-muted)" }}>
            Platform Health
          </span>
          <div className="flex items-center gap-2">
            {INFRA_MODULES.map((m) => (
              <div key={m.name} className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    background: m.status === "ok" ? "var(--color-success)" : "var(--color-warning)",
                  }}
                />
                {m.name}
              </div>
            ))}
          </div>
        </div>
      </Card>

      {/* Metrics row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-6">
        {metrics.map((m) => (
          <Card key={m.label}>
            <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {m.label}
            </div>
            <div className="text-2xl font-semibold mt-1" style={{ color: m.color }}>
              {m.value}
            </div>
          </Card>
        ))}
      </div>

      {/* Project cards */}
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-sm font-semibold" style={{ color: "var(--color-text)" }}>
          Projects
        </h2>
        <button
          onClick={() => navigate({ view: "projects" })}
          className="text-xs transition-colors"
          style={{ color: "var(--color-primary)" }}
        >
          View all
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
        {PROJECTS.map((p) => (
          <ProjectCard key={p.name} project={p} navigate={navigate} />
        ))}
      </div>

      {/* Quick links */}
      <div className="flex flex-wrap gap-2">
        {[
          { label: "All Projects", action: () => navigate({ view: "projects" }) },
          { label: "Infrastructure", action: () => navigate({ view: "infrastructure" }) },
        ].map((link) => (
          <button
            key={link.label}
            onClick={link.action}
            className="rounded-lg border px-3 py-2 text-sm transition-colors"
            style={{
              borderColor: "var(--color-border)",
              color: "var(--color-text-muted)",
              background: "transparent",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = "var(--color-surface-hover)";
              e.currentTarget.style.color = "var(--color-text)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "transparent";
              e.currentTarget.style.color = "var(--color-text-muted)";
            }}
          >
            {link.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ── Projects list ──
function ProjectsListView({ navigate }: { navigate: (r: Route) => void }) {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: "var(--color-text)" }}>
            Projects
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--color-text-muted)" }}>
            {PROJECTS.length} projects deployed
          </p>
        </div>
        <button
          className="rounded-lg px-3 py-2 text-sm font-medium transition-colors"
          style={{
            background: "var(--color-primary)",
            color: "var(--color-text-inverse)",
          }}
        >
          Create project
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {PROJECTS.map((p) => (
          <ProjectCard key={p.name} project={p} navigate={navigate} />
        ))}
      </div>
    </div>
  );
}

// ── Project detail ──
function ProjectDetailView({
  route,
  navigate,
}: {
  route: Route & { view: "project-detail" };
  navigate: (r: Route) => void;
}) {
  const project = PROJECTS.find((p) => p.name === route.projectName) || PROJECTS[0];
  const tab = route.tab || "";

  return (
    <div>
      <Breadcrumb route={route} navigate={navigate} />

      {/* Header */}
      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-xl font-semibold" style={{ color: "var(--color-text)" }}>
          {project.name}
        </h1>
        <StatusBadge status={project.status} />
      </div>

      <TabBar
        tabs={PROJECT_TABS}
        activeTab={tab}
        onTabChange={(t) =>
          navigate({ view: "project-detail", projectName: project.name, tab: t })
        }
      />

      {tab === "" || tab === "overview" ? (
        <ProjectOverview project={project} navigate={navigate} />
      ) : tab === "apps" ? (
        <ProjectAppsTab project={project} navigate={navigate} />
      ) : tab === "services" ? (
        <ProjectServicesTab project={project} />
      ) : (
        <PlaceholderTab name={tab} />
      )}
    </div>
  );
}

function ProjectOverview({
  project,
  navigate,
}: {
  project: (typeof PROJECTS)[0];
  navigate: (r: Route) => void;
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Identity */}
      <Card>
        <CardTitle>Identity</CardTitle>
        <KVList
          items={[
            ["Namespace", project.namespace],
            ["Scope", project.scope],
            ["Status", project.status],
            ["Apps", String(project.apps.length)],
            ["Services", String(project.services.length)],
          ]}
        />
      </Card>

      {/* Apps */}
      <Card>
        <CardTitle>Applications</CardTitle>
        <div className="space-y-2 mt-3">
          {project.apps.map((app) => (
            <button
              key={app.name}
              onClick={() =>
                navigate({
                  view: "app-detail",
                  appName: app.name,
                  projectName: project.name,
                  tab: "",
                })
              }
              className="flex items-center justify-between w-full rounded-lg border px-3 py-2 text-sm transition-colors"
              style={{
                borderColor: "var(--color-border)",
                color: "var(--color-text)",
                background: "transparent",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-hover)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              <span className="flex items-center gap-2">
                <Box size={14} style={{ color: "var(--color-primary)" }} />
                {app.name}
              </span>
              <StatusBadge status={app.status} />
            </button>
          ))}
        </div>
      </Card>

      {/* Services */}
      {project.services.length > 0 && (
        <Card>
          <CardTitle>Services</CardTitle>
          <div className="space-y-2 mt-3">
            {project.services.map((svc) => (
              <div
                key={svc.name}
                className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
                style={{ borderColor: "var(--color-border)" }}
              >
                <span className="flex items-center gap-2" style={{ color: "var(--color-text)" }}>
                  <Database size={14} style={{ color: "var(--color-warning)" }} />
                  {svc.name}
                </span>
                <span
                  className="rounded-full border px-2 py-0.5 text-xs"
                  style={{ borderColor: "var(--color-border)", color: "var(--color-text-muted)" }}
                >
                  {svc.mode}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Deployments */}
      <Card>
        <CardTitle>Deployments</CardTitle>
        <div className="space-y-3 mt-3">
          {project.apps.map((app) => (
            <div key={app.name}>
              <div className="flex items-center justify-between text-sm mb-1">
                <span style={{ color: "var(--color-text)" }}>{app.name}</span>
                <span className="font-mono text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {app.replicas}/{app.replicas}
                </span>
              </div>
              <div className="h-1.5 rounded-full" style={{ background: "var(--color-surface-hover)" }}>
                <div
                  className="h-full rounded-full"
                  style={{ background: "var(--color-success)", width: "100%" }}
                />
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function ProjectAppsTab({
  project,
  navigate,
}: {
  project: (typeof PROJECTS)[0];
  navigate: (r: Route) => void;
}) {
  return (
    <div className="space-y-3">
      {project.apps.map((app) => (
        <button
          key={app.name}
          onClick={() =>
            navigate({
              view: "app-detail",
              appName: app.name,
              projectName: project.name,
              tab: "",
            })
          }
          className="flex items-center justify-between w-full rounded-lg border px-4 py-3 text-sm transition-colors text-left"
          style={{
            borderColor: "var(--color-border)",
            background: "var(--color-surface)",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-hover)")}
          onMouseLeave={(e) => (e.currentTarget.style.background = "var(--color-surface)")}
        >
          <div>
            <div className="font-medium" style={{ color: "var(--color-text)" }}>
              {app.name}
            </div>
            <div className="text-xs mt-0.5 font-mono" style={{ color: "var(--color-text-muted)" }}>
              {app.image}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {app.replicas} replica{app.replicas > 1 ? "s" : ""}
            </span>
            <StatusBadge status={app.status} />
          </div>
        </button>
      ))}
    </div>
  );
}

function ProjectServicesTab({ project }: { project: (typeof PROJECTS)[0] }) {
  if (project.services.length === 0) {
    return (
      <Card>
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          No services configured for this project.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {project.services.map((svc) => (
        <Card key={svc.name}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Database size={16} style={{ color: "var(--color-warning)" }} />
              <span className="font-medium" style={{ color: "var(--color-text)" }}>
                {svc.name}
              </span>
            </div>
            <span
              className="rounded-full border px-2 py-0.5 text-xs"
              style={{ borderColor: "var(--color-border)", color: "var(--color-text-muted)" }}
            >
              {svc.mode}
            </span>
          </div>
          <div className="mt-3">
            <KVList
              items={[
                ["Category", svc.category],
                ["Mode", svc.mode],
                ["Host", `${svc.name}.platform-shared.svc`],
                ["Port", "5432"],
              ]}
            />
          </div>
        </Card>
      ))}
    </div>
  );
}

// ── App detail ──
function AppDetailView({
  route,
  navigate,
}: {
  route: Route & { view: "app-detail" };
  navigate: (r: Route) => void;
}) {
  const app = ALL_APPS.find((a) => a.name === route.appName) || ALL_APPS[0];
  const tab = route.tab || "";

  return (
    <div>
      <Breadcrumb route={route} navigate={navigate} />

      <div className="mb-4 flex items-center gap-3">
        <h1 className="text-xl font-semibold" style={{ color: "var(--color-text)" }}>
          {app.name}
        </h1>
        <StatusBadge status={app.status} />
      </div>

      <TabBar
        tabs={APP_TABS}
        activeTab={tab}
        onTabChange={(t) =>
          navigate({
            view: "app-detail",
            appName: app.name,
            projectName: route.projectName,
            tab: t,
          })
        }
      />

      {tab === "" || tab === "overview" ? (
        <AppOverview app={app} />
      ) : tab === "deployments" ? (
        <AppDeploymentsTab app={app} />
      ) : tab === "observability" ? (
        <AppObservabilityTab app={app} />
      ) : (
        <PlaceholderTab name={tab} />
      )}
    </div>
  );
}

function AppOverview({ app }: { app: (typeof ALL_APPS)[0] }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card>
        <CardTitle>Identity</CardTitle>
        <KVList
          items={[
            ["Image", app.image],
            ["Replicas", String(app.replicas)],
            ["Status", app.status],
            ["Project", app.project],
          ]}
        />
      </Card>

      <Card>
        <CardTitle>Network</CardTitle>
        <KVList
          items={[
            ["Port", String(app.port)],
            ["Host", app.host],
            ["Health Path", "/"],
            ["Ingress", "traefik"],
          ]}
        />
      </Card>

      <Card>
        <CardTitle>Pods</CardTitle>
        <div className="mt-3">
          <div
            className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm"
            style={{ borderColor: "var(--color-border)" }}
          >
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ background: "var(--color-success)" }}
              />
              <span className="font-mono text-xs" style={{ color: "var(--color-text)" }}>
                {app.name}-59df9d-55krm
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs" style={{ color: "var(--color-text-muted)" }}>
              <span>Running</span>
              <span>1/1</span>
              <span>0 restarts</span>
            </div>
          </div>
        </div>
      </Card>

      <Card>
        <CardTitle>Quick Info</CardTitle>
        <div className="grid grid-cols-2 gap-3 mt-3">
          {[
            { icon: Cpu, label: "CPU", value: "12m" },
            { icon: MemoryStick, label: "Memory", value: "45Mi" },
            { icon: Clock, label: "Uptime", value: "3d 12h" },
            { icon: RefreshCw, label: "Restarts", value: "0" },
          ].map(({ icon: Icon, label, value }) => (
            <div
              key={label}
              className="rounded-lg border px-3 py-2"
              style={{ borderColor: "var(--color-border)" }}
            >
              <div className="flex items-center gap-1.5 text-xs" style={{ color: "var(--color-text-muted)" }}>
                <Icon size={12} />
                {label}
              </div>
              <div className="text-lg font-semibold mt-0.5 font-mono" style={{ color: "var(--color-text)" }}>
                {value}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function AppDeploymentsTab({ app }: { app: (typeof ALL_APPS)[0] }) {
  return (
    <Card>
      <CardTitle>Deployment</CardTitle>
      <div className="mt-3 space-y-3">
        <div
          className="flex items-center justify-between rounded-lg border px-3 py-3 text-sm"
          style={{ borderColor: "var(--color-border)" }}
        >
          <div>
            <div className="font-medium" style={{ color: "var(--color-text)" }}>
              {app.name}
            </div>
            <div className="font-mono text-xs mt-0.5" style={{ color: "var(--color-text-muted)" }}>
              {app.image}
            </div>
          </div>
          <div className="flex items-center gap-4 text-xs" style={{ color: "var(--color-text-muted)" }}>
            <span>Replicas: {app.replicas}/{app.replicas}</span>
            <span>Generation: 12</span>
            <StatusBadge status={app.status} />
          </div>
        </div>
      </div>
    </Card>
  );
}

function AppObservabilityTab({ app }: { app: (typeof ALL_APPS)[0] }) {
  return (
    <div className="space-y-4">
      {/* Metrics cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "CPU Usage", value: "12m", max: "100m", pct: 12, color: "var(--color-success)" },
          { label: "Memory", value: "45Mi", max: "128Mi", pct: 35, color: "var(--color-success)" },
          { label: "Restarts", value: "0", max: "", pct: 0, color: "var(--color-success)" },
          { label: "Uptime", value: "3d 12h", max: "", pct: 100, color: "var(--color-primary)" },
        ].map((m) => (
          <Card key={m.label}>
            <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {m.label}
            </div>
            <div className="text-xl font-semibold mt-1 font-mono" style={{ color: "var(--color-text)" }}>
              {m.value}
            </div>
            {m.max && (
              <>
                <div className="text-[10px] mt-0.5" style={{ color: "var(--color-text-faint)" }}>
                  of {m.max}
                </div>
                <div
                  className="h-1 rounded-full mt-2"
                  style={{ background: "var(--color-surface-hover)" }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{ background: m.color, width: `${m.pct}%` }}
                  />
                </div>
              </>
            )}
          </Card>
        ))}
      </div>

      {/* Health check */}
      <Card>
        <CardTitle>Health Check</CardTitle>
        <div className="flex items-center gap-3 mt-3">
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm font-medium"
            style={{
              borderColor: "rgba(34, 197, 94, 0.3)",
              color: "var(--color-success)",
              background: "var(--color-success-highlight)",
            }}
          >
            <Activity size={14} />
            Healthy
          </span>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Endpoint: {app.host}/ — Response: 200 OK — 12ms
          </span>
        </div>
      </Card>

      {/* Resource allocation */}
      <Card>
        <CardTitle>Resource Allocation</CardTitle>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-3">
          {[
            { label: "CPU", requested: "50m", limit: "100m", actual: "12m", reqPct: 50, limPct: 100, actPct: 12 },
            { label: "Memory", requested: "64Mi", limit: "128Mi", actual: "45Mi", reqPct: 50, limPct: 100, actPct: 35 },
          ].map((r) => (
            <div key={r.label}>
              <div className="text-sm font-medium mb-2" style={{ color: "var(--color-text)" }}>
                {r.label}
              </div>
              {[
                { label: "Requested", value: r.requested, pct: r.reqPct, color: "var(--color-blue)" },
                { label: "Limit", value: r.limit, pct: r.limPct, color: "var(--color-warning)" },
                { label: "Actual", value: r.actual, pct: r.actPct, color: "var(--color-success)" },
              ].map((bar) => (
                <div key={bar.label} className="mb-2">
                  <div className="flex items-center justify-between text-xs mb-0.5">
                    <span style={{ color: "var(--color-text-muted)" }}>{bar.label}</span>
                    <span className="font-mono" style={{ color: "var(--color-text-muted)" }}>
                      {bar.value}
                    </span>
                  </div>
                  <div className="h-2 rounded-full" style={{ background: "var(--color-surface-hover)" }}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ background: bar.color, width: `${bar.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      </Card>

      {/* Mock log lines */}
      <Card>
        <CardTitle>Live Logs</CardTitle>
        <div
          className="mt-3 rounded-lg border p-3 font-mono text-xs leading-relaxed overflow-x-auto"
          style={{
            borderColor: "var(--color-border)",
            background: "var(--color-bg)",
            color: "var(--color-text-muted)",
          }}
        >
          {[
            '10.42.2.1 - - [19/Apr/2026:14:41:10 +0000] "GET / HTTP/1.1" 200 155 "-" "kube-probe/1.34"',
            '10.42.2.1 - - [19/Apr/2026:14:41:20 +0000] "GET / HTTP/1.1" 200 155 "-" "kube-probe/1.34"',
            '10.42.2.1 - - [19/Apr/2026:14:41:30 +0000] "GET / HTTP/1.1" 200 155 "-" "kube-probe/1.34"',
            '10.42.2.1 - - [19/Apr/2026:14:41:40 +0000] "GET / HTTP/1.1" 200 155 "-" "kube-probe/1.34"',
            '10.42.2.1 - - [19/Apr/2026:14:41:50 +0000] "GET / HTTP/1.1" 200 155 "-" "kube-probe/1.34"',
          ].map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      </Card>
    </div>
  );
}

// ── Infrastructure ──
function InfrastructureView() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-semibold" style={{ color: "var(--color-text)" }}>
          Infrastructure
        </h1>
        <p className="text-sm mt-1" style={{ color: "var(--color-text-muted)" }}>
          Platform modules and cluster health
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {INFRA_MODULES.map((mod) => (
          <Card key={mod.name}>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <mod.icon size={16} style={{ color: "var(--color-primary)" }} />
                <span className="text-sm font-medium" style={{ color: "var(--color-text)" }}>
                  {mod.name}
                </span>
              </div>
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  background: mod.status === "ok" ? "var(--color-success)" : "var(--color-warning)",
                }}
              />
            </div>
            <p className="text-xs mb-3" style={{ color: "var(--color-text-muted)" }}>
              {mod.detail}
            </p>
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span style={{ color: "var(--color-text-muted)" }}>Usage</span>
                <span className="font-mono" style={{ color: "var(--color-text-muted)" }}>
                  {mod.usage}%
                </span>
              </div>
              <div className="h-1.5 rounded-full" style={{ background: "var(--color-surface-hover)" }}>
                <div
                  className="h-full rounded-full"
                  style={{
                    background:
                      mod.usage > 70
                        ? "var(--color-warning)"
                        : "var(--color-success)",
                    width: `${mod.usage}%`,
                  }}
                />
              </div>
            </div>
          </Card>
        ))}

        {/* Cluster card */}
        <Card>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Layers size={16} style={{ color: "var(--color-primary)" }} />
              <span className="text-sm font-medium" style={{ color: "var(--color-text)" }}>
                Cluster
              </span>
            </div>
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: "var(--color-success)" }}
            />
          </div>
          <KVList
            items={[
              ["Distribution", "K3s v1.34"],
              ["Nodes", "3 (1 control + 2 workers)"],
              ["Region", "fsn1-dc14 (Hetzner)"],
              ["Pods", String(ALL_APPS.length)],
            ]}
          />
        </Card>
      </div>
    </div>
  );
}

// ── Shared components ──
function PlaceholderTab({ name }: { name: string }) {
  return (
    <Card>
      <div className="flex items-center gap-2">
        <div
          className="h-8 w-8 rounded-lg flex items-center justify-center"
          style={{ background: "var(--color-surface-hover)" }}
        >
          <Activity size={16} style={{ color: "var(--color-text-muted)" }} />
        </div>
        <div>
          <div className="text-sm font-medium capitalize" style={{ color: "var(--color-text)" }}>
            {name}
          </div>
          <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Content for the {name} tab will appear here
          </div>
        </div>
      </div>
    </Card>
  );
}

function ProjectCard({
  project,
  navigate,
}: {
  project: (typeof PROJECTS)[0];
  navigate: (r: Route) => void;
}) {
  return (
    <button
      onClick={() =>
        navigate({ view: "project-detail", projectName: project.name, tab: "" })
      }
      className="text-left rounded-lg border transition-colors"
      style={{
        borderColor: "var(--color-border)",
        background: "var(--color-surface)",
        borderLeftWidth: "3px",
        borderLeftColor:
          project.status === "running"
            ? "var(--color-success)"
            : "var(--color-warning)",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-hover)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "var(--color-surface)")}
    >
      <div className="p-4">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-semibold" style={{ color: "var(--color-text)" }}>
            {project.name}
          </span>
          <span
            className="inline-block h-2 w-2 rounded-full animate-pulse"
            style={{
              background:
                project.status === "running"
                  ? "var(--color-success)"
                  : "var(--color-warning)",
            }}
          />
        </div>

        <div className="text-xs font-mono mb-3" style={{ color: "var(--color-text-muted)" }}>
          {project.namespace}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {project.apps.map((a) => (
            <span
              key={a.name}
              className="rounded border px-1.5 py-0.5 text-[10px] font-mono"
              style={{
                borderColor: "var(--color-border)",
                color: "var(--color-text-muted)",
              }}
            >
              {a.name}
            </span>
          ))}
          {project.services.map((s) => (
            <span
              key={s.name}
              className="rounded border px-1.5 py-0.5 text-[10px]"
              style={{
                borderColor: "rgba(234, 179, 8, 0.3)",
                color: "var(--color-warning)",
              }}
            >
              {s.name}
            </span>
          ))}
        </div>
      </div>
    </button>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, { bg: string; text: string; border: string }> = {
    running: {
      bg: "rgba(34, 197, 94, 0.15)",
      text: "rgb(74, 222, 128)",
      border: "rgba(34, 197, 94, 0.3)",
    },
    pending: {
      bg: "rgba(234, 179, 8, 0.15)",
      text: "rgb(253, 224, 71)",
      border: "rgba(234, 179, 8, 0.3)",
    },
    error: {
      bg: "rgba(239, 68, 68, 0.15)",
      text: "rgb(248, 113, 113)",
      border: "rgba(239, 68, 68, 0.3)",
    },
  };
  const c = colors[status] || colors.running;

  return (
    <span
      className="rounded-full border px-2 py-0.5 text-xs font-medium"
      style={{ background: c.bg, color: c.text, borderColor: c.border }}
    >
      {status}
    </span>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`rounded-lg border p-4 ${className}`}
      style={{
        borderColor: "var(--color-border)",
        background: "var(--color-surface)",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      {children}
    </div>
  );
}

function CardTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3
      className="text-sm font-semibold"
      style={{ color: "var(--color-text)" }}
    >
      {children}
    </h3>
  );
}

function KVList({ items }: { items: [string, string][] }) {
  return (
    <div className="mt-3 space-y-1.5">
      {items.map(([key, value]) => (
        <div key={key} className="flex items-center justify-between text-sm">
          <span style={{ color: "var(--color-text-muted)" }}>{key}</span>
          <span className="font-mono text-xs" style={{ color: "var(--color-text)" }}>
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}
