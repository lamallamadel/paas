export const METRICS_TIME_RANGES = ["1h", "6h", "24h", "7d"] as const;
export const LOG_TIME_RANGES = ["15m", "1h", "6h", "24h", "7d"] as const;

export const RANGE_SECONDS: Record<string, number> = {
  "15m": 900,
  "1h": 3600,
  "6h": 21600,
  "24h": 86400,
  "7d": 604800,
};
