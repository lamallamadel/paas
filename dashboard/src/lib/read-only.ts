import { isReadOnlyMode } from "./runtime-config";

export function readOnlyErrorResponse() {
  return {
    error:
      "Dashboard is running in read-only mode. Write operations are intentionally disabled.",
  };
}

export function assertWritableMode() {
  if (isReadOnlyMode) {
    throw new Error(readOnlyErrorResponse().error);
  }
}
