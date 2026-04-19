import { useReducer, useCallback } from "react";
import { SidebarShell } from "./components/SidebarShell";
import { HeaderShell } from "./components/HeaderShell";
import { MainContent } from "./components/MainContent";
import type { Route, AppState } from "./types";

type Action =
  | { type: "NAVIGATE"; route: Route }
  | { type: "TOGGLE_THEME" }
  | { type: "TOGGLE_MOBILE_MENU" }
  | { type: "CLOSE_MOBILE_MENU" };

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case "NAVIGATE":
      return { ...state, route: action.route, mobileMenuOpen: false };
    case "TOGGLE_THEME":
      return { ...state, theme: state.theme === "dark" ? "light" : "dark" };
    case "TOGGLE_MOBILE_MENU":
      return { ...state, mobileMenuOpen: !state.mobileMenuOpen };
    case "CLOSE_MOBILE_MENU":
      return { ...state, mobileMenuOpen: false };
    default:
      return state;
  }
}

const initialState: AppState = {
  route: { view: "home" },
  theme: "dark",
  mobileMenuOpen: false,
};

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);

  const navigate = useCallback(
    (route: Route) => dispatch({ type: "NAVIGATE", route }),
    []
  );

  const toggleTheme = useCallback(() => {
    dispatch({ type: "TOGGLE_THEME" });
  }, []);

  const toggleMobileMenu = useCallback(() => {
    dispatch({ type: "TOGGLE_MOBILE_MENU" });
  }, []);

  // Apply theme to document
  if (state.theme === "light") {
    document.documentElement.setAttribute("data-theme", "light");
  } else {
    document.documentElement.removeAttribute("data-theme");
  }

  return (
    <div className="min-h-screen flex" style={{ background: "var(--color-bg)" }}>
      <SidebarShell route={state.route} navigate={navigate} />
      <div className="min-w-0 flex-1 flex flex-col">
        <HeaderShell
          route={state.route}
          theme={state.theme}
          mobileMenuOpen={state.mobileMenuOpen}
          navigate={navigate}
          toggleTheme={toggleTheme}
          toggleMobileMenu={toggleMobileMenu}
        />
        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
          <MainContent route={state.route} navigate={navigate} />
        </main>
      </div>
    </div>
  );
}
