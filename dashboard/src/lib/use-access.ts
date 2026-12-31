"use client";

import { useEffect, useState } from "react";
import { getRequiredPermission, type PlatformPermission } from "./permissions";
import { apiGet } from "./ui-api";

export type Access = { project: string | null; role: string | null; permissions: PlatformPermission[] };

// Several parts of a page ask for the same rights. Only the control plane enforces them.
const KEPT_MS = 15_000;
const answers = new Map<string, { at: number; answer: Promise<Access> }>();

function load(query: string): Promise<Access> {
  const known = answers.get(query);
  if (known && Date.now() - known.at < KEPT_MS) return known.answer;
  const answer = apiGet<Access>(`/api/access${query}`, { cache: "no-store" });
  answers.set(query, { at: Date.now(), answer });
  answer.catch(() => answers.delete(query));
  return answer;
}

export function forgetAccess() {
  answers.clear();
}

/** What the person may do everywhere, or with one app or project. Nothing until it is known. */
export function useAccess({ app, project }: { app?: string; project?: string } = {}) {
  const query = app
    ? `?app=${encodeURIComponent(app)}`
    : project
      ? `?project=${encodeURIComponent(project)}`
      : "";
  const [known, setKnown] = useState<{ query: string; access: Access } | null>(null);

  useEffect(() => {
    let active = true;
    load(query)
      .then((access) => active && setKnown({ query, access }))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [query]);

  const access = known?.query === query ? known.access : null;
  const can = (action: string) => {
    const permission = getRequiredPermission(action);
    return permission !== null && Boolean(access?.permissions.includes(permission));
  };
  return { access, can };
}
