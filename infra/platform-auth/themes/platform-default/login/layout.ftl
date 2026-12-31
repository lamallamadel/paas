<#macro page title>
<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <title>${title} – Federal PaaS</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400&display=swap');

    :root {
      --bg: #0f0f10;
      --surface: #18181b;
      --surface-hover: #1f1f23;
      --line: #2f2f34;
      --field-line: #5b5b64;
      --text: #fafafa;
      --muted: #a1a1aa;
      --primary: #38b2c4;
      --primary-hover: #4fcadb;
      color-scheme: dark;
    }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); font-family: Inter, system-ui, sans-serif; font-size: 15px; line-height: 1.5; }
    .page { position: relative; overflow: hidden; min-height: 100vh; display: flex; flex-direction: column; }
    .backdrop { position: absolute; right: -180px; bottom: -220px; width: 860px; height: 860px; pointer-events: none; }
    header, main, footer { position: relative; }
    header { display: flex; align-items: center; gap: 12px; padding: 28px clamp(20px, 4%, 48px); font-size: 17px; font-weight: 600; }
    main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px 20px 48px; }
    footer { padding: 0 clamp(20px, 4%, 48px) 28px; font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 13px; color: var(--muted); }
    .card { width: 100%; max-width: 420px; display: flex; flex-direction: column; gap: 24px; padding: clamp(24px, 6%, 36px); background: var(--surface); border: 1px solid var(--line); border-radius: 14px; }
    h1 { margin: 0 0 6px; font-size: 28px; line-height: 1.2; font-weight: 600; letter-spacing: -0.02em; }
    .intro { margin: 0; color: var(--muted); }
    form { display: flex; flex-direction: column; gap: 18px; margin: 0; }
    label { display: block; margin-bottom: 8px; font-size: 14px; font-weight: 500; }
    input { width: 100%; height: 48px; padding: 0 14px; border: 1px solid var(--field-line); border-radius: 8px; background: var(--bg); color: var(--text); font: inherit; font-size: 16px; }
    input:-webkit-autofill { -webkit-box-shadow: 0 0 0 30px var(--bg) inset; -webkit-text-fill-color: var(--text); }
    .button { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 48px; padding: 0 16px; border: 0; border-radius: 8px; background: var(--primary); color: var(--bg); font: inherit; font-weight: 600; text-decoration: none; cursor: pointer; }
    .button:hover { background: var(--primary-hover); }
    .button-alt { border: 1px solid #45454c; background: var(--surface); color: var(--text); font-weight: 500; }
    .button-alt:hover { background: var(--surface-hover); }
    input:focus-visible, .button:focus-visible { outline: 2px solid var(--primary-hover); outline-offset: 2px; }
    .providers { display: flex; flex-direction: column; gap: 12px; }
    .separator { display: flex; align-items: center; gap: 12px; font-size: 13px; color: var(--muted); }
    .separator::before, .separator::after { content: ""; flex: 1; height: 1px; background: var(--line); }
    .alert { margin: 0; padding: 12px 14px; border-radius: 8px; background: var(--surface-hover); color: var(--text); font-size: 14px; }
    .alert-error { background: #2c1010; color: #fca5a5; }
    ol { display: flex; flex-direction: column; gap: 16px; margin: 0; padding-left: 20px; }
    .qr { display: block; width: 200px; height: 200px; margin-top: 12px; border-radius: 8px; background: #fff; }
    .secret { display: block; margin-top: 6px; padding: 10px 12px; border-radius: 8px; background: var(--bg); font-family: 'JetBrains Mono', ui-monospace, monospace; font-size: 14px; overflow-wrap: anywhere; user-select: all; }
    details { margin-top: 10px; }
    summary { cursor: pointer; color: var(--muted); font-size: 14px; }
    .choices { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; border: 0; }
    .choices label { display: flex; align-items: center; gap: 10px; margin: 0; }
    .choices input { width: 18px; height: 18px; }
  </style>
</head>
<body>
  <div class="page">
    <svg class="backdrop" aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="#2c2c31" stroke-width="0.18">
      <rect x="2" y="2" width="12" height="12" rx="2" />
      <rect x="18" y="2" width="12" height="12" rx="2" fill="#141416" />
      <rect x="2" y="18" width="12" height="12" rx="2" fill="#141416" />
      <rect x="18" y="18" width="12" height="12" rx="2" />
      <path d="M14 8h4M24 14v4M14 24h4M8 14v4" />
    </svg>

    <header>
      <svg aria-hidden="true" width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="#38b2c4" stroke-width="1.5">
        <rect x="2" y="2" width="12" height="12" rx="2" />
        <rect x="18" y="2" width="12" height="12" rx="2" fill="#0e2e35" />
        <rect x="2" y="18" width="12" height="12" rx="2" fill="#0e2e35" />
        <rect x="18" y="18" width="12" height="12" rx="2" />
        <path d="M14 8h4M24 14v4M14 24h4M8 14v4" />
      </svg>
      <span>Federal PaaS</span>
    </header>

    <main>
      <div class="card">
        <#nested>
      </div>
    </main>

    <footer>${realm.displayName!realm.name}</footer>
  </div>
</body>
</html>
</#macro>
