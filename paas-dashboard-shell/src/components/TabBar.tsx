export function TabBar({
  tabs,
  activeTab,
  onTabChange,
}: {
  tabs: string[];
  activeTab: string;
  onTabChange: (tab: string) => void;
}) {
  return (
    <div
      className="flex gap-1 border-b mb-6 overflow-x-auto"
      style={{ borderColor: "var(--color-border)" }}
    >
      {tabs.map((tab) => {
        const tabKey = tab.toLowerCase();
        const active = activeTab === tabKey || (activeTab === "" && tab === tabs[0]);
        return (
          <button
            key={tab}
            onClick={() => onTabChange(tabKey === tabs[0].toLowerCase() ? "" : tabKey)}
            className="px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap"
            style={{
              borderColor: active ? "var(--color-accent)" : "transparent",
              color: active ? "var(--color-text)" : "var(--color-text-muted)",
              background: "transparent",
            }}
            onMouseEnter={(e) => {
              if (!active) e.currentTarget.style.color = "var(--color-text)";
            }}
            onMouseLeave={(e) => {
              if (!active) e.currentTarget.style.color = "var(--color-text-muted)";
            }}
          >
            {tab}
          </button>
        );
      })}
    </div>
  );
}
