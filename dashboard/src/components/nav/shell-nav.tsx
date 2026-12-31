import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import {
  appTabs,
  getAppTabHref,
  getProjectTabHref,
  globalNav,
  projectTabs,
  type NavItem,
} from "@/lib/navigation";
import { useAccess } from "@/lib/use-access";

type Entry = { item: NavItem; href: string; active: boolean };

function resolve(pathname: string): { kind?: string; name?: string; entries: Entry[] } {
  const [, section, name] = pathname.split("/");

  if (section === "projects" && name && name !== "new") {
    return {
      kind: "Projet",
      name: decodeURIComponent(name),
      entries: projectTabs.map((item) => {
        const href = getProjectTabHref(name, item);
        return { item, href, active: pathname === href || (item.href !== "" && pathname.startsWith(`${href}/`)) };
      }),
    };
  }

  if (section === "apps" && name && name !== "new") {
    return {
      kind: "Application",
      name: decodeURIComponent(name),
      entries: appTabs.map((item) => {
        const href = getAppTabHref(name, item);
        return { item, href, active: pathname === href };
      }),
    };
  }

  return {
    entries: globalNav.map((item) => ({
      item,
      href: item.href,
      active: item.href === "/" ? pathname === "/" : pathname.startsWith(item.href),
    })),
  };
}

export function ShellNav({
  pathname,
  collapsed = false,
  onNavigate,
}: {
  pathname: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const { kind, name, entries: all } = resolve(pathname);
  const { access, can } = useAccess(kind === "Projet" ? { project: name } : {});
  const entries = all.filter(({ item }) => !item.needs || !access || can(item.needs));
  const row = `flex min-h-11 items-center rounded-lg px-3 text-sm transition-colors ${
    collapsed ? "justify-center" : "gap-3"
  }`;

  return (
    <nav aria-label={kind ? `${kind} ${name}` : "Navigation principale"}>
      {kind && (
        <>
          <Link
            href="/projects"
            onClick={onNavigate}
            title={collapsed ? "Tous les projets" : undefined}
            aria-label={collapsed ? "Tous les projets" : undefined}
            className={`${row} text-[var(--color-text-muted)] hover:text-[var(--color-text)]`}
          >
            <ArrowLeft aria-hidden="true" size={16} />
            {!collapsed && "Tous les projets"}
          </Link>
          {!collapsed && (
            <div className="px-3 pb-3 pt-4">
              <div className="text-[13px] text-[var(--color-text-muted)]">{kind}</div>
              <div className="truncate text-[15px] font-semibold">{name}</div>
            </div>
          )}
        </>
      )}
      <ul className="space-y-1">
        {entries.map(({ item, href, active }) => (
          <li key={item.label}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              aria-label={collapsed ? item.label : undefined}
              title={collapsed ? item.label : undefined}
              className={`${row} ${
                active
                  ? "bg-[var(--color-primary-highlight)] font-medium text-[var(--color-text)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {item.icon && (
                <item.icon aria-hidden="true" size={17} className={active ? "text-[var(--color-primary)]" : ""} />
              )}
              {!collapsed && item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
