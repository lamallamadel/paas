"use client";

import { signIn } from "next-auth/react";
import { useState } from "react";

/* ── Inline SVG icons (from maquette) ── */

function ShieldIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  );
}

function ShieldCheckIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </svg>
  );
}

function LockIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </svg>
  );
}

function GlobeIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  );
}

function LinkIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function PulseIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </svg>
  );
}

function ArrowRightIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 12h14M12 5l7 7-7 7" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 8v4M12 16h.01" />
    </svg>
  );
}

function LogoMark() {
  return (
    <svg className="w-9 h-9 text-[var(--color-primary)]" viewBox="0 0 32 32" fill="none">
      <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <rect x="18" y="2" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" fill="currentColor" fillOpacity="0.15" />
      <rect x="2" y="18" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" fill="currentColor" fillOpacity="0.15" />
      <rect x="18" y="18" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.5" />
      <line x1="14" y1="8" x2="18" y2="8" stroke="currentColor" strokeWidth="1.5" />
      <line x1="24" y1="14" x2="24" y2="18" stroke="currentColor" strokeWidth="1.5" />
      <line x1="14" y1="24" x2="18" y2="24" stroke="currentColor" strokeWidth="1.5" />
      <line x1="8" y1="14" x2="8" y2="18" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/* ── Feature data ── */

const features = [
  {
    icon: <ShieldIcon size={14} />,
    colorClass: "bg-[color-mix(in_srgb,var(--color-success)_15%,transparent)] text-[var(--color-success)]",
    label: "FIDO2 / Passkey",
    desc: "Phishing-resistant passwordless auth",
  },
  {
    icon: <LockIcon size={14} />,
    colorClass: "bg-[var(--color-blue-highlight)] text-[var(--color-blue)]",
    label: "Adaptive MFA",
    desc: "Risk-scored, context-aware step-up",
  },
  {
    icon: <GlobeIcon size={14} />,
    colorClass: "bg-[var(--color-primary-highlight)] text-[var(--color-primary)]",
    label: "Federated SSO",
    desc: "OIDC \u00b7 SAML2 \u00b7 EU Authority IdP",
  },
  {
    icon: <LinkIcon size={14} />,
    colorClass: "bg-[var(--color-surface-hover)] text-[var(--color-text-muted)]",
    label: "On-chain Attestation",
    desc: "Ethereum identity via Blockscout",
  },
];

/* ── Main component ── */

function safeCallbackUrl(value: string | null): string {
  if (!value) {
    return "/";
  }

  // Keep redirects local to the dashboard and avoid protocol-relative URLs.
  if (value.startsWith("/") && !value.startsWith("//")) {
    return value;
  }

  return "/";
}

export default function LoginPage() {
  const [loading, setLoading] = useState(false);
  const [bannerVisible, setBannerVisible] = useState(true);

  async function handleLogin() {
    setLoading(true);
    const callbackUrl = safeCallbackUrl(
      new URLSearchParams(window.location.search).get("callbackUrl")
    );
    // Add prompt: "login" to force Keycloak to show the login form even if a session exists.
    await signIn("keycloak", { callbackUrl }, { prompt: "login" });
  }

  return (
    <div className="min-h-dvh flex flex-col relative">

      {/* ── Background Grid ── */}
      <div className="fixed inset-0 pointer-events-none" aria-hidden="true">
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              "linear-gradient(var(--color-border) 1px, transparent 1px), linear-gradient(90deg, var(--color-border) 1px, transparent 1px)",
            backgroundSize: "40px 40px",
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: "radial-gradient(ellipse at 50% 50%, transparent 40%, var(--color-bg) 80%)",
          }}
        />
      </div>

      {/* ── Security Banner ── */}
      {bannerVisible && (
        <div
          className="relative z-10 flex items-center gap-2 px-5 py-2 text-xs flex-wrap"
          style={{
            background: "color-mix(in srgb, var(--color-success-highlight) 80%, transparent)",
            borderBottom: "1px solid color-mix(in srgb, var(--color-success) 20%, transparent)",
            color: "var(--color-success)",
          }}
        >
          <ShieldIcon size={13} />
          <span>Zero Trust &middot; End-to-end encrypted &middot; FIDO2 &middot; OIDC &middot; GDPR-compliant</span>
          <span className="text-[var(--color-text-faint)]">&middot;</span>
          <span className="flex items-center gap-1">
            <PulseIcon />
            99.98% uptime SLA
          </span>
          <button
            onClick={() => setBannerVisible(false)}
            className="ml-auto w-5 h-5 flex items-center justify-center rounded text-[var(--color-text-muted)] hover:bg-[var(--color-surface-hover)] transition-colors"
            aria-label="Close"
          >
            <CloseIcon />
          </button>
        </div>
      )}

      {/* ── Auth Center ── */}
      <div className="flex-1 flex items-center justify-center px-4 py-6 relative z-[1] gap-10">

        {/* Left panel — hidden below 900px */}
        <div className="hidden min-[900px]:flex flex-col gap-6 px-8 py-8 max-w-[340px] w-full" aria-label="Federal PaaS product information">

          {/* Logo */}
          <div className="flex items-center gap-3">
            <LogoMark />
            <div>
              <div className="text-lg font-bold tracking-tight">Federal PaaS</div>
              <div className="text-xs text-[var(--color-text-muted)]">Platform Console</div>
            </div>
          </div>

          {/* Headline */}
          <div className="text-xl font-bold tracking-tight leading-tight">
            Federated Identity.<br />Zero Trust Access.
          </div>

          {/* Features */}
          <div className="flex flex-col gap-4">
            {features.map((f) => (
              <div key={f.label} className="flex items-start gap-3">
                <div className={`w-[30px] h-[30px] rounded flex items-center justify-center shrink-0 ${f.colorClass}`}>
                  {f.icon}
                </div>
                <div>
                  <div className="text-xs font-semibold">{f.label}</div>
                  <div className="text-xs text-[var(--color-text-muted)]">{f.desc}</div>
                </div>
              </div>
            ))}
          </div>

          {/* Stats bar */}
          <div className="flex items-center gap-4 pt-3 border-t border-[var(--color-divider)]">
            <div className="flex-1">
              <div className="font-mono text-sm font-bold text-[var(--color-primary)]">FIDO2</div>
              <div className="text-xs text-[var(--color-text-muted)]">Standard enforced</div>
            </div>
            <div className="w-px h-8 bg-[var(--color-divider)]" />
            <div className="flex-1">
              <div className="font-mono text-sm font-bold text-[var(--color-primary)]">AES-256</div>
              <div className="text-xs text-[var(--color-text-muted)]">End-to-end encrypted</div>
            </div>
            <div className="w-px h-8 bg-[var(--color-divider)]" />
            <div className="flex-1">
              <div className="font-mono text-sm font-bold text-[var(--color-primary)]">v12.4</div>
              <div className="text-xs text-[var(--color-text-muted)]">Federal policy</div>
            </div>
          </div>
        </div>

        {/* Right panel — auth card */}
        <div
          className="w-full max-w-[440px] rounded-xl p-8 relative overflow-hidden"
          style={{
            background: "var(--color-surface)",
            border: "1px solid var(--color-border)",
            boxShadow: "var(--shadow-lg)",
          }}
        >
          {/* Title */}
          <div className="mb-5">
            <h1 className="text-xl font-bold tracking-tight mb-1">Sign in</h1>
            <p className="text-sm text-[var(--color-text-muted)]">
              Select your identity provider to continue.
            </p>
          </div>

          {/* Context reminder pill */}
          <div
            className="flex items-center gap-2 px-3 py-2 rounded text-xs mb-5"
            style={{
              background: "var(--color-primary-highlight)",
              border: "1px solid color-mix(in srgb, var(--color-primary) 20%, transparent)",
              color: "var(--color-text-muted)",
            }}
          >
            <span className="text-[var(--color-primary)] shrink-0"><ShieldIcon size={12} /></span>
            <span>
              Accessing <strong className="text-[var(--color-primary)]">Federal Authority EU</strong> platform under policy <code className="font-mono text-xs">v12.4</code>
            </span>
          </div>

          {/* Sign-in button */}
          <button
            onClick={handleLogin}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-semibold transition-all disabled:opacity-40 disabled:pointer-events-none"
            style={{
              background: "var(--color-primary)",
              color: "var(--color-bg)",
            }}
            onMouseEnter={(e) => {
              if (!loading) e.currentTarget.style.background = "var(--color-primary-hover)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = "var(--color-primary)";
            }}
          >
            <ShieldCheckIcon size={18} />
            {loading ? "Redirecting\u2026" : "Continue with Identity Provider"}
            {!loading && <ArrowRightIcon />}
          </button>

          {/* Security note */}
          <div className="flex items-start gap-2 text-xs mt-4 leading-relaxed" style={{ color: "var(--color-text-faint)" }}>
            <span className="shrink-0 mt-px"><InfoIcon /></span>
            <span>Protected by Federal Authority EU policy v12.4. All sessions are audited.</span>
          </div>
        </div>
      </div>

      {/* ── Footer ── */}
      <footer
        className="relative z-[1] flex items-center justify-between flex-wrap gap-3 px-5 py-3 text-xs"
        style={{
          color: "var(--color-text-faint)",
          borderTop: "1px solid var(--color-divider)",
        }}
      >
        <span>Federal PaaS Console &middot; Zero Trust &middot; GDPR-compliant</span>
      </footer>
    </div>
  );
}
