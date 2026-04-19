export type Route =
  | { view: "home" }
  | { view: "projects" }
  | { view: "infrastructure" }
  | { view: "project-detail"; projectName: string; tab: string }
  | { view: "app-detail"; appName: string; projectName?: string; tab: string };

export type AppState = {
  route: Route;
  theme: "dark" | "light";
  mobileMenuOpen: boolean;
};
