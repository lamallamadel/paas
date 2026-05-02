<!DOCTYPE html>
<html lang="${locale!'en'}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${msg("loginTitle",(realm.displayName!''))}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300..700&family=JetBrains+Mono:wght@400;500;600&display=swap');
    @import url('https://api.fontshare.com/v2/css?f[]=general-sans@400,500,600,700&display=swap');
    :root {
      --color-bg: #0f0f10;
      --color-surface: #18181b;
      --color-surface-2: #1c1c24;
      --color-surface-hover: #1f1f23;
      --color-border: #27272a;
      --color-divider: #1e1e30;
      --color-text: #fafafa;
      --color-text-muted: #a1a1aa;
      --color-text-faint: #3e3e60;
      --color-primary: #38b2c4;
      --color-primary-hover: #4fcadb;
      --color-primary-highlight: #0e2e35;
      --color-success: #22c55e;
      --color-success-highlight: #0f2b0f;
      --color-error: #ef4444;
      --color-error-highlight: #2c1010;
      --color-blue: #4b9ed6;
      --color-blue-highlight: #0e2035;
      --font-display: 'General Sans', 'Inter', system-ui, sans-serif;
      --font-body: 'Inter', system-ui, -apple-system, sans-serif;
      --font-mono: 'JetBrains Mono', 'Fira Code', ui-monospace, monospace;
      --shadow-sm: 0 1px 3px rgba(0, 0, 0, 0.4);
      --shadow-lg: 0 12px 40px rgba(0, 0, 0, 0.7);
    }
    body {
      background: var(--color-bg);
      color: var(--color-text);
      font-family: var(--font-body);
      line-height: 1.55;
      margin: 0;
    }
    h1, h2, h3, h4 { font-family: var(--font-display); }
    .font-mono { font-family: var(--font-mono); }
    /* Form input styling */
    input:-webkit-autofill,
    input:-webkit-autofill:hover, 
    input:-webkit-autofill:focus, 
    input:-webkit-autofill:active{
        -webkit-box-shadow: 0 0 0 30px var(--color-surface-hover) inset !important;
        -webkit-text-fill-color: var(--color-text) !important;
    }
  </style>
</head>
<body>
  <div class="min-h-dvh flex flex-col relative">
    
    <!-- Background Grid -->
    <div class="fixed inset-0 pointer-events-none" aria-hidden="true">
      <div class="absolute inset-0 opacity-25" style="background-image: linear-gradient(var(--color-border) 1px, transparent 1px), linear-gradient(90deg, var(--color-border) 1px, transparent 1px); background-size: 40px 40px;"></div>
      <div class="absolute inset-0" style="background: radial-gradient(ellipse at 50% 50%, transparent 40%, var(--color-bg) 80%);"></div>
    </div>

    <!-- Security Banner -->
    <div class="relative z-10 flex items-center gap-2 px-5 py-2 text-xs flex-wrap" style="background: color-mix(in srgb, var(--color-success-highlight) 80%, transparent); border-bottom: 1px solid color-mix(in srgb, var(--color-success) 20%, transparent); color: var(--color-success);">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
      <span>Zero Trust &middot; End-to-end encrypted &middot; FIDO2 &middot; OIDC &middot; GDPR-compliant</span>
      <span class="text-[var(--color-text-faint)]">&middot;</span>
      <span class="flex items-center gap-1">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12" /></svg>
        99.98% uptime SLA
      </span>
    </div>

    <!-- Auth Center -->
    <div class="flex-1 flex items-center justify-center px-4 py-6 relative z-[1] gap-10">

      <!-- Left panel -->
      <div class="hidden min-[900px]:flex flex-col gap-6 px-8 py-8 max-w-[340px] w-full" aria-label="Federal PaaS product information">
        <div class="flex items-center gap-3">
          <svg class="w-9 h-9 text-[var(--color-primary)]" viewBox="0 0 32 32" fill="none">
            <rect x="2" y="2" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.5" />
            <rect x="18" y="2" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.15" />
            <rect x="2" y="18" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.5" fill="currentColor" fill-opacity="0.15" />
            <rect x="18" y="18" width="12" height="12" rx="2" stroke="currentColor" stroke-width="1.5" />
            <line x1="14" y1="8" x2="18" y2="8" stroke="currentColor" stroke-width="1.5" />
            <line x1="24" y1="14" x2="24" y2="18" stroke="currentColor" stroke-width="1.5" />
            <line x1="14" y1="24" x2="18" y2="24" stroke="currentColor" stroke-width="1.5" />
            <line x1="8" y1="14" x2="8" y2="18" stroke="currentColor" stroke-width="1.5" />
          </svg>
          <div>
            <div class="text-lg font-bold tracking-tight">Federal PaaS</div>
            <div class="text-xs text-[var(--color-text-muted)]">Platform Console</div>
          </div>
        </div>

        <div class="text-xl font-bold tracking-tight leading-tight">
          Federated Identity.<br />Zero Trust Access.
        </div>

        <div class="flex flex-col gap-4">
          <div class="flex items-start gap-3">
            <div class="w-[30px] h-[30px] rounded flex items-center justify-center shrink-0 bg-[color-mix(in_srgb,var(--color-success)_15%,transparent)] text-[var(--color-success)]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
            </div>
            <div>
              <div class="text-xs font-semibold">FIDO2 / Passkey</div>
              <div class="text-xs text-[var(--color-text-muted)]">Phishing-resistant passwordless auth</div>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <div class="w-[30px] h-[30px] rounded flex items-center justify-center shrink-0 bg-[var(--color-blue-highlight)] text-[var(--color-blue)]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" /></svg>
            </div>
            <div>
              <div class="text-xs font-semibold">Adaptive MFA</div>
              <div class="text-xs text-[var(--color-text-muted)]">Risk-scored, context-aware step-up</div>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <div class="w-[30px] h-[30px] rounded flex items-center justify-center shrink-0 bg-[var(--color-primary-highlight)] text-[var(--color-primary)]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" /><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></svg>
            </div>
            <div>
              <div class="text-xs font-semibold">Federated SSO</div>
              <div class="text-xs text-[var(--color-text-muted)]">OIDC &middot; SAML2 &middot; EU Authority IdP</div>
            </div>
          </div>
          <div class="flex items-start gap-3">
            <div class="w-[30px] h-[30px] rounded flex items-center justify-center shrink-0 bg-[var(--color-surface-hover)] text-[var(--color-text-muted)]">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>
            </div>
            <div>
              <div class="text-xs font-semibold">On-chain Attestation</div>
              <div class="text-xs text-[var(--color-text-muted)]">Ethereum identity via Blockscout</div>
            </div>
          </div>
        </div>

        <div class="flex items-center gap-4 pt-3 border-t border-[var(--color-divider)]">
          <div class="flex-1">
            <div class="font-mono text-sm font-bold text-[var(--color-primary)]">FIDO2</div>
            <div class="text-xs text-[var(--color-text-muted)]">Standard enforced</div>
          </div>
          <div class="w-px h-8 bg-[var(--color-divider)]"></div>
          <div class="flex-1">
            <div class="font-mono text-sm font-bold text-[var(--color-primary)]">AES-256</div>
            <div class="text-xs text-[var(--color-text-muted)]">End-to-end encrypted</div>
          </div>
          <div class="w-px h-8 bg-[var(--color-divider)]"></div>
          <div class="flex-1">
            <div class="font-mono text-sm font-bold text-[var(--color-primary)]">v12.4</div>
            <div class="text-xs text-[var(--color-text-muted)]">Federal policy</div>
          </div>
        </div>
      </div>

      <!-- Right panel -->
      <div class="w-full max-w-[440px] rounded-xl p-8 relative overflow-hidden" style="background: var(--color-surface); border: 1px solid var(--color-border); box-shadow: var(--shadow-lg);">
        <div class="mb-5">
          <h1 class="text-xl font-bold tracking-tight mb-1">Sign in</h1>
          <p class="text-sm text-[var(--color-text-muted)]">Select your identity provider or enter credentials.</p>
        </div>

        <div class="flex items-center gap-2 px-3 py-2 rounded text-xs mb-5" style="background: var(--color-primary-highlight); border: 1px solid color-mix(in srgb, var(--color-primary) 20%, transparent); color: var(--color-text-muted);">
          <span class="text-[var(--color-primary)] shrink-0"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg></span>
          <span>Accessing <strong class="text-[var(--color-primary)]">Federal Authority EU</strong> platform under policy <code class="font-mono text-xs">v12.4</code></span>
        </div>

        <#if social.providers?? && social.providers?size &gt; 0>
          <div class="flex flex-col gap-3">
            <#list social.providers as p>
              <a href="${p.loginUrl}" id="social-${p.alias}" class="w-full flex items-center justify-center gap-2 py-3 rounded-lg text-sm font-semibold transition-all hover:opacity-90" style="background: var(--color-primary); color: var(--color-bg);">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><polyline points="9 12 11 14 15 10" /></svg>
                Continue with ${p.displayName!}
              </a>
            </#list>
          </div>
          <div class="my-4 text-center text-xs text-[var(--color-text-muted)] font-semibold">OR</div>
        </#if>

        <#if realm.password>
          <form id="kc-form-login" onsubmit="login.disabled = true; return true;" action="${url.loginAction}" method="post" class="flex flex-col gap-4">
            <div>
              <label for="username" class="block text-xs font-semibold mb-1 text-[var(--color-text-muted)]"><#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if></label>
              <input tabindex="1" id="username" name="username" value="${(login.username!'')}" type="text" autofocus autocomplete="off" class="w-full bg-[var(--color-surface-hover)] border border-[var(--color-border)] rounded-md px-3 py-2 text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-primary)]" />
            </div>
            <div>
              <label for="password" class="block text-xs font-semibold mb-1 text-[var(--color-text-muted)]">${msg("password")}</label>
              <input tabindex="2" id="password" name="password" type="password" autocomplete="off" class="w-full bg-[var(--color-surface-hover)] border border-[var(--color-border)] rounded-md px-3 py-2 text-sm text-[var(--color-text)] focus:outline-none focus:border-[var(--color-primary)]" />
            </div>
            
            <#if message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
                <div class="mt-2 p-3 rounded text-xs" style="background: var(--color-error-highlight); color: var(--color-error); border: 1px solid color-mix(in srgb, var(--color-error) 20%, transparent);">
                    ${kcSanitize(message.summary)?no_esc}
                </div>
            </#if>

            <button tabindex="4" type="submit" id="kc-login" class="w-full flex items-center justify-center gap-2 py-3 mt-2 rounded-lg text-sm font-semibold transition-all hover:opacity-90" style="background: var(--color-primary); color: var(--color-bg);">
              Sign In
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7" /></svg>
            </button>
          </form>
        </#if>

        <div class="flex items-start gap-2 text-xs mt-4 leading-relaxed text-[var(--color-text-faint)]">
          <span class="shrink-0 mt-px"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v4M12 16h.01" /></svg></span>
          <span>Protected by Federal Authority EU policy v12.4. All sessions are audited.</span>
        </div>
      </div>
    </div>

    <!-- Footer -->
    <footer class="relative z-[1] flex items-center justify-between flex-wrap gap-3 px-5 py-3 text-xs border-t border-[var(--color-divider)] text-[var(--color-text-faint)]">
      <span>Federal PaaS Console &middot; Zero Trust &middot; GDPR-compliant</span>
    </footer>
  </div>
</body>
</html>