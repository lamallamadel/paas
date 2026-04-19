/* ══════════════════════════════════════════
   FEDERAL PAAS CONSOLE — Application Logic
   ══════════════════════════════════════════ */

'use strict';

/* ─── MODULE LABELS ─── */
const MODULE_LABELS = {
  infra:   'Infrastructure Reality',
  control: 'Federated Control Plane',
  saas:    'SaaS Business Management',
};

/* ─── MODULE SWITCHING ─── */
function switchModule(id, el) {
  // Deactivate all modules
  document.querySelectorAll('.module-view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

  // Activate target
  const view = document.getElementById('module-' + id);
  if (view) view.classList.add('active');

  // Activate nav item
  if (el) el.classList.add('active');
  else {
    const navEl = document.querySelector('[data-module="' + id + '"]');
    if (navEl) navEl.classList.add('active');
  }

  // Update breadcrumb
  const label = document.getElementById('header-module-label');
  if (label) label.textContent = MODULE_LABELS[id] || id;

  return false;
}

/* ─── THEME TOGGLE ─── */
(function () {
  const html = document.documentElement;
  const btn  = document.querySelector('[data-theme-toggle]');

  // Initialise: default to dark if no preference or matches dark
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  let current = prefersDark ? 'dark' : 'light';

  // Apply initial (already set as attribute in HTML)
  if (!html.getAttribute('data-theme')) {
    html.setAttribute('data-theme', current);
  } else {
    current = html.getAttribute('data-theme');
  }

  if (btn) {
    btn.addEventListener('click', () => {
      current = current === 'dark' ? 'light' : 'dark';
      html.setAttribute('data-theme', current);
      btn.innerHTML = current === 'dark'
        ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
        : '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>';
    });
  }
})();

/* ─── ENV SELECTOR ─── */
function toggleEnvMenu() {
  const menu = document.getElementById('env-menu');
  if (menu) menu.classList.toggle('open');
}

function setEnv(label, type, el) {
  document.getElementById('env-label').textContent = label;
  document.querySelectorAll('.env-option').forEach(o => o.classList.remove('active'));
  if (el) el.classList.add('active');
  // Replace dot class
  const dot = document.querySelector('.env-selector > .env-dot');
  if (dot) {
    dot.className = 'env-dot env-dot--' + type;
  }
  const menu = document.getElementById('env-menu');
  if (menu) menu.classList.remove('open');
  showToast('Environment switched to ' + label);
  return false;
}

// Close env menu on outside click
document.addEventListener('click', function(e) {
  const sel = document.getElementById('env-selector');
  const menu = document.getElementById('env-menu');
  if (sel && menu && !sel.contains(e.target)) {
    menu.classList.remove('open');
  }
});

/* ─── TOAST ─── */
let toastTimer = null;
function showToast(msg) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ─── TOPOLOGY ─── */
const TOPO_DATA = {
  'worker-01':       { Status: 'Ready', CPU: '58%', Memory: '62%', 'Pod count': 68, Zone: 'eu-west-1a' },
  'worker-02':       { Status: 'Ready', CPU: '71%', Memory: '74%', 'Pod count': 62, Zone: 'eu-west-1b' },
  'worker-03':       { Status: 'Ready', CPU: '63%', Memory: '77%', 'Pod count': 53, Zone: 'eu-west-1c' },
  'pilot-app-59df9d':{ Status: 'Running', Image: 'pilot-app:v1.2.8', 'Restart count': 0, Node: 'worker-01' },
  'auth-service':    { Status: 'Running', Image: 'auth-svc:latest',  'Restart count': 0, Node: 'worker-02' },
  'billing-worker':  { Status: 'CrashLoopBackOff', Image: 'billing:v3.1', 'Restart count': 5, Node: 'worker-03', Drift: 'Config mismatch' },
  'edge-gateway':    { Type: 'Ingress', Host: 'api.federal-paas.eu', TLS: 'Enabled', 'Last checked': '1m ago' },
  'authority.eu':    { Type: 'External', Endpoint: 'authority.eu:443', Auth: 'mTLS', Latency: '12ms' },
  'export-gw':       { Type: 'External', Status: 'BLOCKED', 'Block reason': 'Data residency policy', Policy: 'residency-pol v12.4' },
};

function selectTopo(el, id) {
  document.querySelectorAll('.topo-node').forEach(n => n.classList.remove('selected'));
  el.classList.add('selected');

  const detail = document.getElementById('topo-detail');
  const detailName = document.getElementById('topo-detail-name');
  const detailBody = document.getElementById('topo-detail-body');

  if (!detail) return;
  detailName.textContent = id;

  const data = TOPO_DATA[id] || {};
  detailBody.innerHTML = Object.entries(data).map(([k, v]) =>
    `<div class="kv-row">
       <span class="kv-key">${k}</span>
       <span class="kv-val mono">${v}</span>
     </div>`
  ).join('');

  detail.style.display = 'block';
}

function closeTopo() {
  const detail = document.getElementById('topo-detail');
  if (detail) detail.style.display = 'none';
  document.querySelectorAll('.topo-node').forEach(n => n.classList.remove('selected'));
}

function animateTopology() {
  const nodes = document.querySelectorAll('.topo-node');
  nodes.forEach((n, i) => {
    setTimeout(() => {
      n.style.opacity = '0.4';
      setTimeout(() => { n.style.opacity = '1'; n.style.transition = 'opacity 0.3s'; }, 150);
    }, i * 80);
  });
  showToast('Topology refreshed');
}

function showWorkloadDetail(name) {
  const data = TOPO_DATA[name] || {};
  showToast('Workload: ' + name + ' — ' + (data.Status || 'Unknown'));
}

/* ─── LIVE METRICS (simulated updates) ─── */
function updateMetrics() {
  // Add slight random jitter
  const cpuBase = 64, memBase = 71, errBase = 0.4;
  const cpu = Math.max(20, Math.min(95, cpuBase + (Math.random() - 0.5) * 8));
  const mem = Math.max(30, Math.min(95, memBase + (Math.random() - 0.5) * 4));
  const err = Math.max(0, errBase + (Math.random() - 0.5) * 0.3);

  const cpuVal = document.getElementById('cpu-val');
  const memVal = document.getElementById('mem-val');
  const errVal = document.getElementById('err-val');
  const cpuBar = document.getElementById('cpu-bar');
  const memBar = document.getElementById('mem-bar');
  const errBar = document.getElementById('err-bar');

  if (cpuVal) cpuVal.textContent = Math.round(cpu) + '%';
  if (memVal) memVal.textContent = Math.round(mem) + '%';
  if (errVal) errVal.textContent = err.toFixed(1);
  if (cpuBar) { cpuBar.style.width = cpu + '%'; cpuBar.className = 'metric-bar-fill ' + (cpu > 80 ? 'metric-bar-fill--err' : cpu > 60 ? 'metric-bar-fill--warn' : 'metric-bar-fill--ok'); }
  if (memBar) { memBar.style.width = mem + '%'; memBar.className = 'metric-bar-fill ' + (mem > 85 ? 'metric-bar-fill--err' : mem > 65 ? 'metric-bar-fill--warn' : 'metric-bar-fill--ok'); }
  if (errBar) { errBar.style.width = (err * 10) + '%'; }
}
setInterval(updateMetrics, 3500);

/* ─── DECISION FILTER ─── */
function filterDecisions(verdict) {
  document.querySelectorAll('#filter-all, #filter-allow, #filter-cond, #filter-deny')
    .forEach(b => b.style.opacity = '0.5');
  const activeId = { all: 'filter-all', ALLOWED: 'filter-allow', CONDITIONAL: 'filter-cond', DENIED: 'filter-deny' }[verdict];
  if (activeId) document.getElementById(activeId).style.opacity = '1';

  document.querySelectorAll('.decision-item').forEach(item => {
    item.style.display = (verdict === 'all' || item.dataset.verdict === verdict) ? 'flex' : 'none';
  });
}

/* ─── DECISION SELECTION ─── */
const DECISIONS = [
  {
    intent: 'Deploy pilot-app v1.2.8',
    verdict: 'ALLOWED',
    checks: [
      { pass: true,  label: 'Region compliant (EU West)' },
      { pass: true,  label: 'Encryption enabled (AES-256)' },
      { pass: true,  label: 'Identity attested (OIDC)' },
      { pass: true,  label: 'Resource quota within limits' },
    ],
    reason: 'All checks passed. Deployment authorized by Federal Authority EU v12.4.',
  },
  {
    intent: 'External API call to authority.eu',
    verdict: 'CONDITIONAL',
    checks: [
      { pass: true,  label: 'Endpoint whitelisted' },
      { pass: true,  label: 'TLS enforced (mTLS)' },
      { pass: false, label: 'Signed attestation required' },
    ],
    reason: 'Call allowed conditionally. Signed attestation token must be provided in the Authorization header.',
  },
  {
    intent: 'Data export outside EU zone',
    verdict: 'DENIED',
    checks: [
      { pass: true,  label: 'Encryption enabled' },
      { pass: true,  label: 'Identity attested' },
      { pass: false, label: 'Data residency policy violation' },
      { pass: false, label: 'No exception grant on file' },
    ],
    reason: 'Data cannot leave the EU zone per residency policy residency-pol v12.4. Request an exception grant to proceed.',
  },
  {
    intent: 'Scale auth-service replicas',
    verdict: 'ALLOWED',
    checks: [
      { pass: true, label: 'Within resource quota (2/8 replicas)' },
      { pass: true, label: 'No policy violation' },
      { pass: true, label: 'Platform policy approved' },
    ],
    reason: 'Scale operation authorized. Resource quota permits up to 8 replicas for this workload.',
  },
];

const VERDICT_BADGE = { ALLOWED: 'badge--ok', CONDITIONAL: 'badge--warn', DENIED: 'badge--err' };

function selectDecision(el, idx) {
  document.querySelectorAll('.decision-item').forEach(d => d.classList.remove('active-decision'));
  el.classList.add('active-decision');

  const d = DECISIONS[idx];
  if (!d) return;

  document.getElementById('eval-intent').textContent = d.intent;
  document.getElementById('eval-reason').textContent = d.reason;

  const badge = document.getElementById('eval-badge');
  badge.textContent = d.verdict;
  badge.className = 'badge ' + (VERDICT_BADGE[d.verdict] || '');

  document.getElementById('eval-checks').innerHTML = d.checks.map(c =>
    `<div class="check-item check-item--${c.pass ? 'pass' : 'fail'}">
       <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
         ${c.pass
           ? '<polyline points="20 6 9 17 4 12"/>'
           : '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'}
       </svg>
       ${c.label}
     </div>`
  ).join('');
}

/* ─── POLICY TREE ─── */
function selectPolicy(el, name) {
  document.querySelectorAll('.policy-node').forEach(p => p.classList.remove('active-policy'));
  el.classList.add('active-policy');
  showToast('Policy: ' + name);
}

/* ─── ORG LIST FILTER ─── */
function filterOrgs(query) {
  const q = query.toLowerCase();
  document.querySelectorAll('.org-item').forEach(item => {
    const name = item.dataset.org || '';
    item.style.display = name.toLowerCase().includes(q) ? 'flex' : 'none';
  });
}

function selectOrg(el, name) {
  document.querySelectorAll('.org-item').forEach(o => o.classList.remove('active-org'));
  el.classList.add('active-org');
  document.getElementById('adoption-org-label').textContent = name;
  showToast('Viewing: ' + name);
}

/* ─── PREVENT DEFAULT ON ALL <a href="#"> ─── */
document.querySelectorAll('a[href="#"]').forEach(a => {
  a.addEventListener('click', e => e.preventDefault());
});

/* ─── SESSION HYDRATION ─── */
(function hydrateSession() {
  try {
    const email = getCookie('sessionEmail');
    const provider = getCookie('sessionProvider');

    if (email) {
      const nameEl = document.querySelector('.user-name');
      const roleEl = document.querySelector('.user-role');
      const avatarEl = document.querySelector('.user-avatar');
      if (nameEl) nameEl.textContent = email.split('@')[0].replace(/\./g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      if (roleEl && provider) roleEl.textContent = provider + ' · Operator';
      if (avatarEl) avatarEl.textContent = email.slice(0, 2).toUpperCase();
    }
  } catch (_) {}
})();

/* ─── SIGN OUT ─── */
function signOut() {
  ['sessionAuthenticated','sessionToken','sessionProvider','sessionEmail'].forEach(k => document.cookie = k + '=; Max-Age=0; path=/');
  showToast('Signing out…');
  setTimeout(() => { window.location.href = 'auth.html'; }, 700);
}

/* ─── COOKIE HELPER ─── */
function getCookie(name) {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}
