export type NavItem = {
  label: string;
  href: string;
};

export const globalNav: NavItem[] = [
  { label: "Home", href: "/" },
  { label: "Apps", href: "/apps" },
  { label: "Infrastructure", href: "/infrastructure" },
];

export const appTabs: NavItem[] = [
  { label: "Overview", href: "" },
  { label: "Logs", href: "/logs" },
  { label: "Events", href: "/events" },
  { label: "Manifests", href: "/manifests" },
  { label: "Diff", href: "/diff" },
  { label: "Doctor", href: "/doctor" },
];

export function getAppTabHref(appName: string, tab: NavItem): string {
  return `/apps/${appName}${tab.href}`;
}
