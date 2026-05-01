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
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon?: LucideIcon;
};

export const globalNav: NavItem[] = [
  { label: "Home", href: "/", icon: Home },
  { label: "Projects", href: "/projects", icon: FolderKanban },
  { label: "Infrastructure", href: "/infrastructure", icon: Server },
];

export const appTabs: NavItem[] = [
  { label: "Overview", href: "", icon: Eye },
  { label: "Deployments", href: "/deployments", icon: Rocket },
  { label: "Observability", href: "/observability", icon: Activity },
  { label: "Events", href: "/events", icon: CalendarDays },
  { label: "Manifests", href: "/manifests", icon: FileCode },
  { label: "Diff", href: "/diff", icon: GitCompare },
  { label: "Doctor", href: "/doctor", icon: Stethoscope },
  { label: "Settings", href: "/settings", icon: Settings },
];

export function getAppTabHref(appName: string, tab: NavItem): string {
  void appName;
  void tab;
  return "/projects";
}

export const projectTabs: NavItem[] = [
  { label: "Overview", href: "", icon: Eye },
  { label: "Topology", href: "/topology", icon: Network },
  { label: "Apps", href: "/apps", icon: Box },
  { label: "Services", href: "/services", icon: Database },
  { label: "Status", href: "/status", icon: Activity },
  { label: "Events", href: "/events", icon: CalendarDays },
  { label: "Diff", href: "/diff", icon: GitCompare },
  { label: "Doctor", href: "/doctor", icon: Stethoscope },
  { label: "Settings", href: "/settings", icon: Settings },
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
