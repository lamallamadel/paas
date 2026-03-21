import { appendFileSync, mkdirSync } from "fs";
import { join } from "path";

const LOG_DIR = "logs";
const LOG_FILE = "audit.log";

export function writeAuditLog(entry: {
  action: string;
  target: string;
  status: "success" | "failure";
  detail?: string;
}) {
  try {
    mkdirSync(LOG_DIR, { recursive: true });

    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      ...entry,
    });

    appendFileSync(join(LOG_DIR, LOG_FILE), line + "\n");
  } catch (e) {
    console.error("audit log failed", e);
  }
}
