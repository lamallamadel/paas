export function canRestartModule(name: string): { allowed: boolean; reason?: string } {
  // simple rule set (extensible)
  if (!name) {
    return { allowed: false, reason: "missing name" };
  }

  if (name.includes("system")) {
    return { allowed: false, reason: "system modules cannot be restarted" };
  }

  return { allowed: true };
}
