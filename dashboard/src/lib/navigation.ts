import type { LucideIcon } from "lucide-react";
import {
  Home,
  FolderKanban,
  Server,
  Eye,
  Rocket,
  Activity,
  CalendarDays,
  FileCode,
  GitCompare,
  Stethoscope,
  Settings,
  Box,
  Database,
  Network,
  History,
  ScrollText,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon?: LucideIcon;
};

export const globalNav: NavItem[] = [
  { label: "Accueil", href: "/", icon: Home },
  { label: "Projets", href: "/projects", icon: FolderKanban },
  { label: "Opérations", href: "/operations", icon: History },
  { label: "Infrastructure", href: "/infrastructure", icon: Server },
];

export const appTabs: NavItem[] = [
  { label: "Vue d’ensemble", href: "", icon: Eye },
  { label: "Déploiements", href: "/deployments", icon: Rocket },
  { label: "Logs", href: "/logs", icon: ScrollText },
  { label: "Observabilité", href: "/observability", icon: Activity },
  { label: "Événements", href: "/events", icon: CalendarDays },
  { label: "Manifestes", href: "/manifests", icon: FileCode },
  { label: "Différences", href: "/diff", icon: GitCompare },
  { label: "Diagnostic", href: "/doctor", icon: Stethoscope },
  { label: "Paramètres", href: "/settings", icon: Settings },
];

/** The project and the app that a page is about. */
export function navContext(pathname: string): { project: string | null; app: string | null } {
  const [, project, app] = pathname.match(/^\/projects\/([^/]+)(?:\/apps\/([^/]+))?/) ?? [];
  if (!project || project === "new") return { project: null, app: null };
  return { project, app: app && app !== "new" ? app : null };
}

export const projectTabs: NavItem[] = [
  { label: "Vue d’ensemble", href: "", icon: Eye },
  { label: "Topologie", href: "/topology", icon: Network },
  { label: "Applications", href: "/apps", icon: Box },
  { label: "Services", href: "/services", icon: Database },
  { label: "État", href: "/status", icon: Activity },
  { label: "Événements", href: "/events", icon: CalendarDays },
  { label: "Différences", href: "/diff", icon: GitCompare },
  { label: "Diagnostic", href: "/doctor", icon: Stethoscope },
  { label: "Paramètres", href: "/settings", icon: Settings },
];

export function getProjectTabHref(
  projectName: string,
  tab: NavItem
): string {
  return `/projects/${projectName}${tab.href}`;
}

export function getProjectAppTabHref(
  projectName: string,
  appName: string,
  tab: NavItem
): string {
  return `/projects/${projectName}/apps/${appName}${tab.href}`;
}
