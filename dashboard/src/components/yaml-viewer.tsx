"use client";

import { useState } from "react";

interface ManifestFile {
  name: string;
  content: string;
}

export function YamlViewer({ manifests }: { manifests: ManifestFile[] }) {
  const [selected, setSelected] = useState(0);
  const currentManifest = manifests[selected];

  if (manifests.length === 0) {
    return (
      <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center text-[var(--color-text-muted)]">
        Aucun manifeste généré.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 md:h-[600px] md:flex-row">
      {/* File list sidebar */}
      <div className="max-h-48 shrink-0 md:max-h-none md:w-56 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-y-auto">
        <div className="p-3 border-b border-[var(--color-border)]">
          <h3 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">
            Fichiers ({manifests.length})
          </h3>
        </div>
        <div className="p-1">
          {manifests.map((m, i) => (
            <button
              key={m.name}
              onClick={() => setSelected(i)}
              className={`w-full text-left px-3 py-1.5 rounded text-sm font-mono truncate transition-colors ${
                i === selected
                  ? "bg-[var(--color-accent)]/15 text-[var(--color-accent)]"
                  : "text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] hover:text-[var(--color-text)]"
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
      </div>

      {/* YAML content */}
      <div className="min-w-0 flex-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden flex flex-col">
        <div className="px-4 py-2 border-b border-[var(--color-border)] flex items-center justify-between">
          <span className="text-sm font-mono text-[var(--color-text-muted)]">
            {currentManifest.name}
          </span>
          <div className="flex items-center gap-2">
            <DownloadButton
              name={currentManifest.name}
              text={currentManifest.content}
            />
            {/* Browsers only allow copying over HTTPS or on localhost. */}
            {window.isSecureContext && <CopyButton text={currentManifest.content} />}
          </div>
        </div>
        <div className="flex-1 overflow-auto bg-[var(--color-bg)]">
          <div className="min-w-full p-4 text-sm font-mono leading-relaxed">
            {currentManifest.content.split("\n").map((line, index) => (
              <div key={`${currentManifest.name}-${index}`} className="grid grid-cols-[48px_1fr] gap-4">
                <span className="select-none text-right text-[var(--color-text-muted)]/60">
                  {index + 1}
                </span>
                <code className="whitespace-pre-wrap break-all text-[var(--color-text)]">
                  <HighlightedYamlLine line={line} />
                </code>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button
      onClick={handleCopy}
      className="px-2 py-1 text-xs rounded border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
    >
      {copied ? "Copié" : "Copier"}
    </button>
  );
}

function DownloadButton({ name, text }: { name: string; text: string }) {
  const download = () => {
    const blob = new Blob([text], { type: "text/yaml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <button
      onClick={download}
      className="px-2 py-1 text-xs rounded border border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)] hover:bg-[var(--color-surface-hover)] transition-colors"
    >
      Télécharger
    </button>
  );
}

function HighlightedYamlLine({ line }: { line: string }) {
  const keyMatch = /^(\s*-?\s*[^:#]+:)(\s*)(.*)$/.exec(line);
  if (!keyMatch) {
    return <>{line}</>;
  }

  const [, key, spacer, value] = keyMatch;
  return (
    <>
      <span className="text-sky-300">{key}</span>
      <span>{spacer}</span>
      <span className="text-emerald-300">{value}</span>
    </>
  );
}
