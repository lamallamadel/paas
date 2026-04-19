import type { Route } from "../types";
import { Sun, Moon, Menu, X, LogOut } from "lucide-react";

const NAV_ITEMS = [
  { label: "Home", view: "home" as const },
  { label: "Projects", view: "projects" as const },
  { label: "Infrastructure", view: "infrastructure" as const },
];

export function HeaderShell({
  route,
  theme,
  mobileMenuOpen,
  navigate,
  toggleTheme,
  toggleMobileMenu,
}: {
  route: Route;
  theme: "dark" | "light";
  mobileMenuOpen: boolean;
  navigate: (r: Route) => void;
  toggleTheme: () => void;
  toggleMobileMenu: () => void;
}) {
  const isActive = (view: string) => route.view === view;

  return (
    <header
      className="border-b backdrop-blur"
      style={{
        borderColor: "var(--color-border)",
        background: "color-mix(in srgb, var(--color-surface) 95%, transparent)",
      }}
    >
      <div className="mx-auto max-w-7xl px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          {/* Left: Logo + badges */}
          <div className="min-w-0">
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

            <div
              className="mt-1 flex flex-wrap items-center gap-2 text-xs"
              style={{ color: "var(--color-text-muted)" }}
            >
              <Badge>Federated Control Plane</Badge>
              <Badge>env: dev</Badge>
              <span
                className="rounded-full border px-2 py-0.5"
                style={{
                  borderColor: "rgba(34, 197, 94, 0.3)",
                  color: "rgb(134, 239, 172)",
                }}
              >
                mode: governed-write
              </span>
              <Badge>auth: keycloak</Badge>
            </div>
          </div>

          {/* Right: Desktop nav */}
          <div className="hidden md:flex items-center gap-3">
            <nav className="flex items-center gap-4 text-sm" style={{ color: "var(--color-text-muted)" }}>
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.view}
                  onClick={() => navigate({ view: item.view })}
                  className="transition-colors hover:opacity-100"
                  style={{
                    color: isActive(item.view) ? "var(--color-text)" : "var(--color-text-muted)",
                  }}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            <div className="h-6 w-px" style={{ background: "var(--color-border)" }} />

            <button
              onClick={toggleTheme}
              className="flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors"
              style={{
                borderColor: "var(--color-border)",
                color: "var(--color-text-muted)",
                background: "transparent",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-surface-hover)")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              {theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}
              {theme === "dark" ? "Dark" : "Light"}
            </button>

            {/* Auth status */}
            <div className="flex items-center gap-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
              <div
                className="flex items-center justify-center h-7 w-7 rounded-full text-[10px] font-semibold"
                style={{
                  background: "var(--color-accent)",
                  color: "#fff",
                }}
              >
                FA
              </div>
              <div className="hidden lg:block">
                <div className="text-xs font-medium" style={{ color: "var(--color-text)" }}>
                  Fed Admin
                </div>
                <div className="text-[10px]" style={{ color: "var(--color-text-muted)" }}>
                  platform-operator
                </div>
              </div>
            </div>
          </div>

          {/* Mobile hamburger */}
          <button
            onClick={toggleMobileMenu}
            className="rounded-lg border px-3 py-2 text-sm md:hidden"
            style={{
              borderColor: "var(--color-border)",
              color: "var(--color-text-muted)",
              background: "transparent",
            }}
          >
            {mobileMenuOpen ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>

        {/* Mobile dropdown */}
        {mobileMenuOpen && (
          <div
            className="mt-3 space-y-3 rounded-lg border p-3 md:hidden"
            style={{
              borderColor: "var(--color-border)",
              background: "var(--color-bg)",
            }}
          >
            <nav className="flex flex-col gap-1 text-sm">
              {NAV_ITEMS.map((item) => (
                <button
                  key={item.view}
                  onClick={() => navigate({ view: item.view })}
                  className="text-left rounded px-3 py-2 transition-colors"
                  style={{
                    color: isActive(item.view) ? "var(--color-text)" : "var(--color-text-muted)",
                    background: isActive(item.view) ? "var(--color-surface-hover)" : "transparent",
                  }}
                >
                  {item.label}
                </button>
              ))}
            </nav>

            <div
              className="rounded-lg border p-3"
              style={{
                borderColor: "var(--color-border)",
                background: "var(--color-surface)",
              }}
            >
              <div
                className="mb-2 text-xs uppercase tracking-wide"
                style={{ color: "var(--color-text-muted)" }}
              >
                Operator identity
              </div>
              <div className="flex flex-col gap-3">
                <button
                  onClick={toggleTheme}
                  className="flex items-center gap-2 text-sm"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  {theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}
                  {theme === "dark" ? "Dark mode" : "Light mode"}
                </button>
                <div className="flex items-center gap-2">
                  <div
                    className="flex items-center justify-center h-7 w-7 rounded-full text-[10px] font-semibold"
                    style={{ background: "var(--color-accent)", color: "#fff" }}
                  >
                    FA
                  </div>
                  <div>
                    <div className="text-sm font-medium" style={{ color: "var(--color-text)" }}>
                      Fed Admin
                    </div>
                    <div className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                      platform-operator
                    </div>
                  </div>
                </div>
                <button
                  className="flex items-center gap-1.5 text-xs"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  <LogOut size={12} />
                  Sign out
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

function Badge({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="rounded-full border px-2 py-0.5"
      style={{ borderColor: "var(--color-border)" }}
    >
      {children}
    </span>
  );
}
