export type AppTabId = "home" | "table" | "stats" | "learn" | "practice";

export const APP_TABS: { id: AppTabId; href: string; label: string }[] = [
  { id: "home", href: "/", label: "Home" },
  { id: "table", href: "/table", label: "Table" },
  { id: "stats", href: "/stats", label: "Stats" },
  { id: "learn", href: "/learn", label: "Learn" },
  { id: "practice", href: "/practice", label: "Practice" },
];

export function tabIsActive(id: AppTabId, path: string): boolean {
  if (id === "home") {
    return path === "/" || path === "/home" || path.startsWith("/home/") || path === "/rules";
  }
  if (id === "table") {
    return path === "/table" || path.startsWith("/table/") || path === "/live" || path.startsWith("/live/");
  }
  if (id === "stats") {
    return (
      path === "/stats" ||
      path.startsWith("/stats/") ||
      path === "/history" ||
      path.startsWith("/history/")
    );
  }
  if (id === "learn") {
    return path === "/learn" || path.startsWith("/learn/");
  }
  return path === "/practice" || path.startsWith("/practice/");
}

export type StatsTabId = "stats" | "history";

export function statsTabFromQuery(value: string | string[] | undefined): StatsTabId {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "history" ? "history" : "stats";
}

export function statsTabHref(tab: StatsTabId): string {
  return tab === "history" ? "/stats?tab=history" : "/stats";
}
