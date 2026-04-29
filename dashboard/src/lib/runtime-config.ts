export const dashboardMode =
  process.env.DASHBOARD_MODE === "readonly" ? "readonly" : "readwrite";

export const isReadOnlyMode = dashboardMode === "readonly";
