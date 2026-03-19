"use client";

import { useState } from "react";

interface ManifestFile {
  name: string;
  content: string;
}

export function YamlViewer({ manifests }: { manifests: ManifestFile[] }) {
  const [selected, setSelected] = useState(0);

  if (manifests.length === 0) {
    return (
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-8 text-center text-[var(--color-text-muted)]">
        No manifests rendered.
      </div>
    );
  }

  return (
    <div className="flex gap-4 h-[600px]">
      {/* File list sidebar */}
      <div className="w-56 shrink-0 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-y-auto">
        <div className="p-3 border-b border-[var(--color-border)]">
          <h3 className="text-xs font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">
            Files ({manifests.length})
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
      <div className="flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden flex flex-col">
        <div className="px-4 py-2 border-b border-[var(--color-border)] flex items-center justify-between">
          <span className="text-sm font-mono text-[var(--color-text-muted)]">
            {manifests[selected].name}
          </span>
          <CopyButton text={manifests[selected].content} />
        </div>
        <pre className="flex-1 overflow-auto p-4 text-sm font-mono leading-relaxed text-[var(--color-text)] whitespace-pre">
          {manifests[selected].content}
        </pre>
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
      {copied ? "Copied!" : "Copy"}
    </button>
  );
}
