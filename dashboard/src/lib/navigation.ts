export type NavItem = {
  label: string;
  href: string;
};

export const globalNav: NavItem[] = [
  { label: "Home", href: "/" },
  { label: "Projects", href: "/projects" },
  { label: "Infrastructure", href: "/infrastructure" },
];

export const appTabs: NavItem[] = [
  { label: "Overview", href: "" },
  { label: "Deployments", href: "/deployments" },
  { label: "Observability", href: "/observability" },
  { label: "Events", href: "/events" },
  { label: "Manifests", href: "/manifests" },
  { label: "Diff", href: "/diff" },
  { label: "Doctor", href: "/doctor" },
  { label: "Settings", href: "/settings" },
];

export function getAppTabHref(appName: string, tab: NavItem): string {
  return `/apps/${appName}${tab.href}`;
}

export const projectTabs: NavItem[] = [
  { label: "Overview", href: "" },
  { label: "Apps", href: "/apps" },
  { label: "Services", href: "/services" },
  { label: "Status", href: "/status" },
  { label: "Events", href: "/events" },
  { label: "Diff", href: "/diff" },
  { label: "Doctor", href: "/doctor" },
  { label: "Settings", href: "/settings" },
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
