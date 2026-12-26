import type { AppStatus } from "@/lib/types";
import { HealthText } from "./status-text";

export function StatusBadge({ status }: { status: AppStatus }) {
  return <HealthText state={status} />;
}
