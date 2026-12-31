import type { LucideIcon } from "lucide-react";
import {
  History,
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
  Users,
  Box,
  Database,
  Network,
  ScrollText,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon?: LucideIcon;
  /** Action without which the entry is hidden. */
  needs?: string;
};

export const globalNav: NavItem[] = [
  { label: "Accueil", href: "/", icon: Home },
  { label: "Projets", href: "/projects", icon: FolderKanban },
  { label: "Opérations", href: "/operations", icon: History },
  { label: "Infrastructure", href: "/infrastructure", icon: Server, needs: "platform:read" },
];

export const appTabs: NavItem[] = [
  { label: "Vue d’ensemble", href: "", icon: Eye },
  { label: "Déploiements", href: "/deployments", icon: Rocket },
  { label: "Logs", href: "/logs", icon: ScrollText, needs: "logs" },
  { label: "Observabilité", href: "/observability", icon: Activity },
  { label: "Événements", href: "/events", icon: CalendarDays, needs: "events" },
  { label: "Manifestes", href: "/manifests", icon: FileCode },
  { label: "Différences", href: "/diff", icon: GitCompare, needs: "diff" },
  { label: "Diagnostic", href: "/doctor", icon: Stethoscope, needs: "doctor" },
  { label: "Paramètres", href: "/settings", icon: Settings },
];

export function getAppTabHref(appName: string, tab: NavItem): string {
  void appName;
  void tab;
  return "/projects";
}

export const projectTabs: NavItem[] = [
  { label: "Vue d’ensemble", href: "", icon: Eye },
  { label: "Topologie", href: "/topology", icon: Network },
  { label: "Applications", href: "/apps", icon: Box },
  { label: "Services", href: "/services", icon: Database },
  { label: "État", href: "/status", icon: Activity },
  { label: "Événements", href: "/events", icon: CalendarDays },
  { label: "Différences", href: "/diff", icon: GitCompare, needs: "diff" },
  { label: "Diagnostic", href: "/doctor", icon: Stethoscope, needs: "doctor" },
  { label: "Membres", href: "/members", icon: Users },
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
