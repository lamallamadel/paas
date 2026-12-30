"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { extractOperationSummary, isPendingOperation, type OperationSummaryInfo } from "@/lib/operation-result";
import { canPerformAction } from "@/lib/permissions";
import { problemTexts, suggestionText, VALUE_LABELS } from "@/lib/service-connections";
import { serviceLabel } from "@/lib/services";
import type { AppConnections, ServiceConnection } from "@/lib/types";
import { usePolled } from "@/lib/use-polled";
import { ConnectServiceDialog, type ConnectRequest } from "./connect-service-dialog";
import { primaryButton, secondaryButton, Section } from "./detail";
import { Dialog } from "./dialog";
import { OperationSummary } from "./operation-summary";
import { StatusText } from "./status-text";

type Step = { action: "add-service" | "attach-service" | "detach-service"; url: string; body: object; created?: boolean };

const linkButton =
  "min-h-6 cursor-pointer text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:underline disabled:opacity-60";

/** Services that the app uses, the ones it seems to need, and the window that connects them. */
export function AppServices({ appName }: { appName: string }) {
  const { data: session } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  // The page of a service opens the window with ?connect=postgres.
  const requested = useSearchParams().get("connect");
  const { data, error, reload } = usePolled<AppConnections>(
    `/api/apps/${appName}/connections`,
    "Les services n’ont pas pu être chargés.",
    60_000
  );

  const [connecting, setConnecting] = useState<string | null>(null);
  const [detaching, setDetaching] = useState<string | null>(null);
  const [steps, setSteps] = useState<Step[]>([]);
  const [target, setTarget] = useState("");
  const [requesting, setRequesting] = useState(false);
  const [operation, setOperation] = useState<OperationSummaryInfo | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [notice, setNotice] = useState<React.ReactNode>(null);

  const canConnect = canPerformAction("service:attach", session?.roles) && Boolean(data?.project);
  const services = data?.services ?? [];
  const connected = services.filter((item) => item.connected);
  const suggested = services.filter((item) => item.suggested);
  const opened = connecting ?? (canConnect ? requested : null);
  const busy = requesting || isPendingOperation(operation);

  function close() {
    setConnecting(null);
    if (requested) router.replace(pathname);
  }

  /** Runs the steps one after the other: a service must exist before an app is connected to it. */
  async function run(next: Step[]) {
    const [step] = next;
    setSteps(next);
    setRequesting(true);
    setOperation(null);
    setFailure(null);
    setNotice(null);
    try {
      const response = await fetch(step.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(step.body),
      });
      const answer = await response.json();
      if (!answer.success) throw new Error(answer.error);
      const accepted = extractOperationSummary(answer);
      setOperation(accepted);
      if (!isPendingOperation(accepted)) advance(next);
    } catch (err) {
      setFailure((err instanceof Error && err.message) || "La plateforme n’a pas pu traiter la demande.");
    } finally {
      setRequesting(false);
    }
  }

  function advance(current: Step[]) {
    const rest = current.slice(1);
    if (rest.length > 0) {
      run(rest);
      return;
    }
    setNotice(
      current[0].created ? (
        <>
          <Link href={`/projects/${data?.project}`} className="text-[var(--color-primary)] underline">
            Déployez le projet
          </Link>{" "}
          : le service sera créé, puis l’application recevra ses variables.
        </>
      ) : (
        "Redéployez l’application pour appliquer le changement."
      )
    );
    reload();
  }

  function connect({ service, create, variables, values }: ConnectRequest) {
    const base = `/api/projects/${data?.project}/services`;
    close();
    setTarget(serviceLabel(service));
    const attach: Step = {
      action: "attach-service",
      url: `${base}/${service}/attach`,
      body: { appName, variables, values },
      created: Boolean(create),
    };
    run(create ? [{ action: "add-service", url: base, body: { serviceType: service, ...create } }, attach] : [attach]);
  }

  function detach(service: string) {
    setDetaching(null);
    setTarget(serviceLabel(service));
    run([
      {
        action: "detach-service",
        url: `/api/projects/${data?.project}/services/${service}/detach`,
        body: { appName },
      },
    ]);
  }

  if (!data && !error) return null;

  return (
    <div className="space-y-4">
      <Section
        title="Services"
        action={
          canConnect && (
            <button
              type="button"
              onClick={() => setConnecting("")}
              disabled={busy}
              className="min-h-6 cursor-pointer text-sm text-[var(--color-primary)] hover:underline disabled:opacity-60"
            >
              Connecter un service
            </button>
          )
        }
        empty={
          !data
            ? (error ?? "")
            : connected.length + suggested.length === 0 && "Cette application n’utilise aucun service déclaré."
        }
      >
        {connected.map((item) => (
          <ConnectedService
            key={item.service}
            item={item}
            actions={
              canConnect && (
                <>
                  <button type="button" disabled={busy} onClick={() => setConnecting(item.service)} className={linkButton}>
                    Modifier<span className="sr-only"> {serviceLabel(item.service)}</span>
                  </button>
                  <button type="button" disabled={busy} onClick={() => setDetaching(item.service)} className={linkButton}>
                    Détacher<span className="sr-only"> {serviceLabel(item.service)}</span>
                  </button>
                </>
              )
            }
          />
        ))}
        {suggested.map((item) => (
          <li key={item.service} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4 text-sm">
            <div className="min-w-0">
              <p className="font-medium">Semble avoir besoin de {serviceLabel(item.service)}</p>
              <p className="mt-1 text-[var(--color-text-muted)] [overflow-wrap:anywhere]">{suggestionText(item)}</p>
            </div>
            {canConnect && (
              <button type="button" disabled={busy} onClick={() => setConnecting(item.service)} className={secondaryButton}>
                Connecter<span className="sr-only"> {serviceLabel(item.service)}</span>
              </button>
            )}
          </li>
        ))}
      </Section>

      {steps.length > 0 && (
        <OperationSummary
          key={steps[0].action}
          operation={operation}
          action={steps[0].action}
          target={target}
          requesting={requesting}
          error={failure}
          onSucceeded={(finished) => {
            setOperation(finished);
            advance(steps);
          }}
          onFailed={setOperation}
        />
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}

      {data && (
        <ConnectServiceDialog
          key={opened ?? "closed"}
          open={opened !== null}
          services={services}
          initial={opened ?? ""}
          canCreate={canPerformAction("service:add", session?.roles)}
          onClose={close}
          onSubmit={connect}
        />
      )}

      <Dialog
        open={detaching !== null}
        title={`Détacher ${serviceLabel(detaching ?? "")}`}
        onClose={() => setDetaching(null)}
      >
        <p className="mb-6 mt-3 text-sm text-[var(--color-text-muted)]">
          Au prochain déploiement, {appName} ne recevra plus ces variables. Le service et ses données restent dans le projet.
        </p>
        <div className="flex justify-end gap-3">
          <button type="button" onClick={() => setDetaching(null)} className={secondaryButton}>
            Annuler
          </button>
          <button type="button" onClick={() => detaching && detach(detaching)} className={primaryButton}>
            Détacher
          </button>
        </div>
      </Dialog>
    </div>
  );
}

function ConnectedService({ item, actions }: { item: ServiceConnection; actions: React.ReactNode }) {
  const problems = problemTexts(item.problems);
  return (
    <li className="px-5 py-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-[15px] font-medium">{serviceLabel(item.service)}</span>
          <StatusText tone={problems.length > 0 ? "attention" : "ok"}>
            {problems.length > 0 ? "Incomplet" : "Déclaré"}
          </StatusText>
        </span>
        <span className="flex items-center gap-4">{actions}</span>
      </div>
      {problems.map((text) => (
        <p key={text} className="mt-2">
          {text.charAt(0).toUpperCase() + text.slice(1)}
        </p>
      ))}
      <dl className="mt-3 space-y-1.5">
        {item.variables.map((variable) => (
          <div key={variable.name} className="flex flex-wrap justify-between gap-x-4">
            <dt className="font-mono text-[13px] [overflow-wrap:anywhere]">{variable.name}</dt>
            <dd className="text-[var(--color-text-muted)]">{VALUE_LABELS[variable.value] ?? variable.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}
