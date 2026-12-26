export type DiffLine = { kind: "added" | "removed" | "same" | "place"; text: string };
export type DiffPart = { title: string; lines: DiffLine[] };

/** Splits the output of `kubectl diff` by resource. "-" is the cluster, "+" the contract. */
export function splitDiff(diff: string): DiffPart[] {
  const parts: DiffPart[] = [];
  let header = false;

  for (const line of diff.trimEnd().split("\n")) {
    if (line.startsWith("diff ")) {
      parts.push({ title: resourceName(line), lines: [] });
      header = true;
      continue;
    }
    if (header && /^(---|\+\+\+) /.test(line)) continue;
    header = false;
    if (parts.length === 0) {
      if (!line) continue;
      parts.push({ title: "Sortie", lines: [] });
    }

    const { lines } = parts[parts.length - 1];
    if (line.startsWith("@@")) lines.push({ kind: "place", text: line });
    else if (line.startsWith("+")) lines.push({ kind: "added", text: line.slice(1) });
    else if (line.startsWith("-")) lines.push({ kind: "removed", text: line.slice(1) });
    else lines.push({ kind: "same", text: line.replace(/^ /, "") });
  }
  return parts;
}

/** Files are named <group>.<version>.<Kind>.<namespace>.<name>, and only the kind has a capital letter. */
function resourceName(line: string): string {
  const file = line.split("/").pop() ?? line;
  const match = /(?:^|\.)([A-Z][A-Za-z]*)\.[^.]*\.(.+)$/.exec(file);
  return match ? `${match[1]} ${match[2]}` : file;
}
