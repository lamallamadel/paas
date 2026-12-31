import type { Point } from "./diagnostics";

/** Metrics that an app publishes itself, declared in its contract. */
export type AppChart = {
  title: string;
  show: "value" | "rate" | "p95";
  unit: string | null;
  by: string | null;
  above: number | null;
  series: ReadonlyArray<{ label: string; values: [number, string][] }>;
  hidden: number;
};

export type AppCharts = {
  name: string;
  range: string;
  state: "none" | "waiting" | "unreadable" | "unavailable" | "ok";
  error: string | null;
  public: boolean;
  charts: AppChart[];
};

export type Curve = { label: string; points: Point[] };

const small = new Intl.NumberFormat("fr-FR", { maximumSignificantDigits: 3 });
const large = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 });

const short = new Intl.NumberFormat("fr-FR", { notation: "compact", maximumSignificantDigits: 3 });

export function formatAxis(value: number): string {
  return short.format(value);
}

export function formatValue(value: number, unit: string | null, show: AppChart["show"]): string {
  const number = (Math.abs(value) < 1000 ? small : large).format(value);
  const suffix = show === "rate" ? `${unit ?? ""}/s` : unit;
  return suffix ? `${number} ${suffix}` : number;
}

/** Round values around zero that contain both ends. */
export function valueTicks(lowest: number, highest: number): number[] {
  const low = Math.min(lowest, 0);
  const high = Math.max(highest, 0);
  const rough = Math.max(high, -low) / 4;
  if (rough === 0) return [0, 1];
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((factor) => factor * power).find((candidate) => candidate >= rough * (1 - 1e-9))!;
  const first = Math.floor(low / step + 1e-9);
  const last = Math.ceil(high / step - 1e-9);
  return Array.from({ length: last - first + 1 }, (_, index) => Number(((first + index) * step).toPrecision(6)));
}

export function toCurves(series: AppChart["series"]): Curve[] {
  return series
    .map(({ label, values }) => ({
      label,
      points: values.map(([time, value]) => ({ time, value: Number(value) })).filter((point) => Number.isFinite(point.value)),
    }))
    .filter((curve) => curve.points.length > 0);
}

export function chartNote(chart: AppChart): string {
  const unit = chart.show === "rate" ? `${chart.unit ?? ""} par seconde`.trim() : chart.unit;
  return [
    unit && `Unité : ${unit}.`,
    chart.show === "p95" && "95 % des requêtes sont plus rapides.",
    chart.above !== null && `Alerte au-dessus de ${formatValue(chart.above, chart.unit, chart.show)}.`,
    chart.hidden > 0 &&
      `Les courbes les plus hautes ; ${chart.hidden} ${chart.hidden > 1 ? "autres ne sont pas affichées" : "autre n’est pas affichée"}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function chartsMessage(answer: AppCharts): string | null {
  switch (answer.state) {
    case "none":
      return "Cette application ne déclare aucune mesure. Ajoutez « metrics » à son contrat pour voir ici ses requêtes, ses erreurs ou ses temps de réponse.";
    case "waiting":
      return "Aucune mesure reçue. Elles arrivent environ deux minutes après le déploiement de l’application.";
    case "unreadable":
      return `Prometheus n’arrive pas à lire les mesures de l’application : ${answer.error ?? "raison inconnue"}`;
    case "unavailable":
      return "Prometheus ne répond pas.";
    default:
      return null;
  }
}
