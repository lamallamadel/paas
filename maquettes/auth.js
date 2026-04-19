/**
 * Federal PaaS — Auth Flow Logic
 * auth.js — Full interactive auth flow
 *
 * Covers:
 *  - SSO provider selection
 *  - Login form: email validation, passkey simulation, password toggle
 *  - MFA: TOTP OTP input + dot visualizer + countdown, SMS, Security Key animation
 *  - Access Granted: session token generation, loading bar, console redirect
 *  - Blockchain Wallet Modal: wallet connect simulation, ENS lookup
 *  - Session Timeout: inactivity countdown overlay
 *  - Theme toggle (dark/light)
 *  - Toast notifications
 */

'use strict';

/* ============================================================
   STATE
============================================================ */
const AuthState = {
  selectedProvider: null,
  selectedProviderId: null,
  currentMethod: 'passkey',         // 'passkey' | 'password'
  currentMfaMethod: 'totp',         // 'totp' | 'sms' | 'seckey'
  otpTimerHandle: null,
  otpSecondsLeft: 29,
  sessionTimeoutHandle: null,
  sessionCountdownHandle: null,
  sessionSecondsLeft: 120,
  inactivityHandle: null,
  passkey_simulating: false,
  seckey_simulating: false,
  ensLookupHandle: null,
  sessionToken: null,
  enteredEmail: '',
};

/* ============================================================
   THEME
============================================================ */
(function initTheme() {
  const saved = document.documentElement.getAttribute('data-theme');
  if (!saved) {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  }
})();

function toggleTheme() {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  // Sync with console if open in same tab later
  try { window.__federalTheme = next; } catch (_) {}
}

/* ============================================================
   STEP NAVIGATION
============================================================ */
function goToStep(id) {
  // Hide all steps
  document.querySelectorAll('.auth-step').forEach(s => {
    s.classList.remove('active');
    s.setAttribute('aria-hidden', 'true');
  });

  // Show target
  const target = document.getElementById('step-' + id);
  if (target) {
    target.classList.add('active');
    target.removeAttribute('aria-hidden');
    target.focus && target.focus();
  }

  // Update step indicator dots
  const stepMap = { sso: 1, login: 2, mfa: 3, done: 4 };
  const currentNum = stepMap[id] || 1;
  document.querySelectorAll('.step-dot').forEach(dot => {
    const num = parseInt(dot.getAttribute('data-step'), 10);
    dot.classList.remove('active', 'done');
    if (num < currentNum) dot.classList.add('done');
    else if (num === currentNum) dot.classList.add('active');
  });
  document.querySelectorAll('.step-line').forEach((line, i) => {
    line.classList.toggle('done', i < currentNum - 1);
  });

  // Side effects per step
  if (id === 'mfa') {
    startOtpCountdown();
    animateRiskBanner();
  }
  if (id === 'done') {
    stopOtpCountdown();
    startAccessGranted();
    startInactivityTimer();
  }
  if (id === 'sso') {
    stopOtpCountdown();
    stopInactivityTimer();
  }
}

/* ============================================================
   SSO PROVIDER SELECTION
============================================================ */
function selectProvider(name, id) {
  AuthState.selectedProvider = name;
  AuthState.selectedProviderId = id;

  // Highlight selected option
  document.querySelectorAll('.sso-option').forEach(btn => {
    btn.classList.toggle('selected', btn.dataset.provider === id);
  });

  // Blockchain wallet → open modal instead of proceeding
  if (id === 'wallet') {
    openWalletModal();
    return;
  }

  // Update the provider pill in login step
  const pill = document.getElementById('provider-pill');
  const pillName = document.getElementById('provider-pill-name');
  if (pill && pillName) {
    pillName.textContent = name;
    pill.style.display = 'flex';
  }

  // Brief visual feedback then advance
  const btn = document.querySelector(`[data-provider="${id}"]`);
  if (btn) {
    btn.classList.add('loading');
    btn.setAttribute('aria-busy', 'true');
  }
  setTimeout(() => {
    if (btn) {
      btn.classList.remove('loading');
      btn.removeAttribute('aria-busy');
    }
    goToStep('login');
  }, 420);
}

/* ============================================================
   EMAIL VALIDATION
============================================================ */
function validateEmail(input) {
  const hint = document.getElementById('email-hint');
  const val = input.value.trim();
  AuthState.enteredEmail = val;

  // Update MFA subtitle
  if (val) {
    const mfaLabel = document.getElementById('mfa-email-label');
    if (mfaLabel) {
      mfaLabel.innerHTML = `Code sent to <strong>${escHtml(val)}</strong>`;
    }
  }

  if (!hint) return;
  if (!val) { hint.textContent = ''; hint.className = 'input-hint'; return; }

  const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRx.test(val)) {
    hint.textContent = 'Enter a valid email address.';
    hint.className = 'input-hint input-hint--error';
    input.closest('.form-group')?.classList.add('has-error');
  } else if (!val.includes('.gov') && !val.includes('.eu') && !val.includes('.int')) {
    hint.textContent = 'Use your agency email (e.g. .gov.eu)';
    hint.className = 'input-hint input-hint--warn';
    input.closest('.form-group')?.classList.remove('has-error');
  } else {
    hint.textContent = '✓ Address verified';
    hint.className = 'input-hint input-hint--ok';
    input.closest('.form-group')?.classList.remove('has-error');
  }

  animateRiskScore(val);
}

function animateRiskScore(email) {
  // Simulate adaptive risk scoring based on email domain
  let level = 'low';
  let pct = 18;
  if (!email.includes('.gov') && !email.includes('.eu')) {
    level = 'medium'; pct = 52;
  }
  if (email.length < 5) {
    level = 'high'; pct = 88;
  }

  const score = document.getElementById('risk-score');
  const label = document.getElementById('risk-label');
  const fill = score?.querySelector('.risk-bar-fill');
  if (!score || !label || !fill) return;

  score.setAttribute('data-level', level);
  fill.style.width = pct + '%';
  const labels = { low: 'Low risk', medium: 'Medium risk', high: 'High risk' };
  label.textContent = labels[level];
}

/* ============================================================
   AUTH METHOD SWITCHER (passkey / password)
============================================================ */
function switchMethod(method, tabEl) {
  AuthState.currentMethod = method;

  // Update tabs
  document.querySelectorAll('.method-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.method === method);
    t.setAttribute('aria-selected', t.dataset.method === method ? 'true' : 'false');
  });

  // Show/hide panels
  const panelPasskey = document.getElementById('panel-passkey');
  const panelPassword = document.getElementById('panel-password');
  if (panelPasskey) panelPasskey.style.display = method === 'passkey' ? 'block' : 'none';
  if (panelPassword) panelPassword.style.display = method === 'password' ? 'block' : 'none';
}

/* ============================================================
   PASSKEY SIMULATION
============================================================ */
function triggerPasskey() {
  if (AuthState.passkey_simulating) return;

  const email = document.getElementById('email-input')?.value.trim();
  if (!email) {
    shakeField('email-group');
    showToast('Enter your work email first.', 'warn');
    return;
  }

  AuthState.passkey_simulating = true;
  const btn = document.querySelector('[data-testid="passkey-btn"]');
  if (btn) {
    btn.classList.add('loading');
    btn.setAttribute('disabled', true);
    btn.innerHTML = `
      <svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
      Authenticating…`;
  }

  showToast('Passkey request sent — check your device.', 'info');

  setTimeout(() => {
    AuthState.passkey_simulating = false;
    if (btn) {
      btn.removeAttribute('disabled');
      btn.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg> Authenticate with Passkey`;
      btn.classList.remove('loading');
    }
    showToast('Passkey verified ✓', 'ok');
    setTimeout(() => goToStep('mfa'), 600);
  }, 1800);
}

/* ============================================================
   PASSWORD TOGGLE
============================================================ */
function togglePassword() {
  const input = document.getElementById('pwd-input');
  const icon = document.getElementById('eye-icon');
  if (!input) return;

  const showing = input.type === 'text';
  input.type = showing ? 'password' : 'text';

  if (icon) {
    icon.innerHTML = showing
      ? `<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>`
      : `<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>`;
  }
}

/* ============================================================
   LOGIN FORM SUBMIT
============================================================ */
function submitLogin(e) {
  e.preventDefault();
  const email = document.getElementById('email-input')?.value.trim();

  if (!email) {
    shakeField('email-group');
    showToast('Please enter your work email.', 'warn');
    return;
  }

  const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRx.test(email)) {
    shakeField('email-group');
    showToast('Enter a valid email address.', 'warn');
    return;
  }

  if (AuthState.currentMethod === 'passkey') {
    triggerPasskey();
    return;
  }

  // Password path
  const pwd = document.getElementById('pwd-input')?.value;
  if (!pwd || pwd.length < 4) {
    shakeField('pwd-input');
    showToast('Enter your password.', 'warn');
    return;
  }

  const btn = document.getElementById('login-submit-btn');
  if (btn) {
    btn.classList.add('loading');
    btn.disabled = true;
    btn.innerHTML = `<svg class="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Verifying…`;
  }

  setTimeout(() => {
    if (btn) {
      btn.classList.remove('loading');
      btn.disabled = false;
      btn.innerHTML = `Continue <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`;
    }
    goToStep('mfa');
  }, 1100);
}

/* ============================================================
   MFA METHOD SWITCHER
============================================================ */
function switchMfaMethod(method, tabEl) {
  AuthState.currentMfaMethod = method;

  document.querySelectorAll('.mfa-method-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.method === method);
    t.setAttribute('aria-selected', t.dataset.method === method ? 'true' : 'false');
  });

  // Panels: totp/sms share one panel, seckey has its own
  const totpPanel = document.getElementById('mfa-panel-totp');
  const seckeyPanel = document.getElementById('mfa-panel-seckey');

  if (method === 'seckey') {
    if (totpPanel) totpPanel.style.display = 'none';
    if (seckeyPanel) seckeyPanel.style.display = 'block';
    stopOtpCountdown();
  } else {
    if (totpPanel) totpPanel.style.display = 'block';
    if (seckeyPanel) seckeyPanel.style.display = 'none';
    // Update label
    const label = document.getElementById('mfa-email-label');
    if (label && AuthState.enteredEmail) {
      const email = document.getElementById('email-input')?.value.trim() || 'your account';
      if (method === 'sms') {
        label.innerHTML = `SMS code sent to <strong>+33 •••• ••89</strong>`;
      } else {
        label.innerHTML = `Code sent to <strong>${escHtml(email || 'your account')}</strong>`;
      }
    }
    startOtpCountdown();
  }
}

/* ============================================================
   OTP INPUT + DOT VISUALIZER
============================================================ */
function handleOtpInput(input) {
  // Only digits
  input.value = input.value.replace(/\D/g, '').slice(0, 6);
  const val = input.value;
  const len = val.length;

  // Fill dots
  for (let i = 0; i < 6; i++) {
    const dot = document.getElementById('dot-' + i);
    if (dot) {
      dot.classList.toggle('filled', i < len);
      dot.classList.toggle('current', i === len && len < 6);
    }
  }

  // Enable/disable verify button
  const btn = document.getElementById('mfa-submit-btn');
  if (btn) btn.disabled = len < 6;
}

/* ============================================================
   OTP COUNTDOWN
============================================================ */
function startOtpCountdown() {
  stopOtpCountdown();
  AuthState.otpSecondsLeft = 29;
  updateOtpTimer();

  AuthState.otpTimerHandle = setInterval(() => {
    AuthState.otpSecondsLeft -= 1;
    updateOtpTimer();
    if (AuthState.otpSecondsLeft <= 0) {
      stopOtpCountdown();
      const timerEl = document.getElementById('otp-timer');
      if (timerEl) timerEl.innerHTML = `<span class="otp-expired">Code expired — <button class="btn-link-inline" onclick="resendCode()">resend</button></span>`;
      const input = document.getElementById('totp-input');
      if (input) { input.disabled = true; input.classList.add('expired'); }
      const btn = document.getElementById('mfa-submit-btn');
      if (btn) btn.disabled = true;
    }
  }, 1000);
}

function stopOtpCountdown() {
  if (AuthState.otpTimerHandle) {
    clearInterval(AuthState.otpTimerHandle);
    AuthState.otpTimerHandle = null;
  }
}

function updateOtpTimer() {
  const el = document.getElementById('otp-countdown');
  if (el) el.textContent = AuthState.otpSecondsLeft;
}

function resendCode() {
  // Reset OTP input
  const input = document.getElementById('totp-input');
  if (input) {
    input.value = '';
    input.disabled = false;
    input.classList.remove('expired');
  }
  for (let i = 0; i < 6; i++) {
    const dot = document.getElementById('dot-' + i);
    if (dot) dot.classList.remove('filled', 'current');
  }
  const btn = document.getElementById('mfa-submit-btn');
  if (btn) btn.disabled = true;
  const timerEl = document.getElementById('otp-timer');
  if (timerEl) timerEl.innerHTML = `Expires in <strong id="otp-countdown">29</strong>s`;
  startOtpCountdown();
  showToast('New verification code sent.', 'ok');
}

/* ============================================================
   MFA SUBMIT
============================================================ */
function submitMfa(e) {
  e.preventDefault();
  const input = document.getElementById('totp-input');
  const code = input?.value.trim();

  if (!code || code.length < 6) {
    showToast('Enter the 6-digit code.', 'warn');
    return;
  }

  if (code !== '123456') {
    shakeField('totp-input');
    showToast('Invalid code. Try 123456 for demo.', 'warn');
    return;
  }

  const btn = document.getElementById('mfa-submit-btn');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('loading');
    btn.innerHTML = `<svg class="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Verifying…`;
  }

  stopOtpCountdown();
  setTimeout(() => goToStep('done'), 900);
}

/* ============================================================
   SECURITY KEY SIMULATION
============================================================ */
function triggerSecKey() {
  if (AuthState.seckey_simulating) return;
  AuthState.seckey_simulating = true;

  const btn = document.querySelector('[data-testid="seckey-trigger"]');
  const anim = document.getElementById('seckey-anim');

  if (anim) anim.classList.add('pulsing');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = `<svg class="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Waiting for key…`;
  }
  showToast('Touch your security key to confirm.', 'info');

  setTimeout(() => {
    AuthState.seckey_simulating = false;
    if (anim) anim.classList.remove('pulsing');
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg> Activate Security Key`;
    }
    showToast('Security key verified ✓', 'ok');
    setTimeout(() => goToStep('done'), 600);
  }, 2400);
}

/* ============================================================
   MFA RISK BANNER ANIMATION
============================================================ */
function animateRiskBanner() {
  const banner = document.getElementById('mfa-risk-banner');
  const reason = document.getElementById('mfa-risk-reason');
  if (!banner || !reason) return;

  const reasons = [
    'new device detected',
    'unusual location',
    'high-risk session score',
    'admin-level access requested',
  ];
  reason.textContent = reasons[Math.floor(Math.random() * reasons.length)];
  banner.classList.add('slide-in');
}

/* ============================================================
   ACCESS GRANTED — session token + loading bar
============================================================ */
function startAccessGranted() {
  // Populate session summary
  const email = document.getElementById('email-input')?.value.trim();
  const provider = AuthState.selectedProvider || 'Federal Authority EU';
  const mfaMethod = { totp: 'TOTP verified', sms: 'SMS verified', seckey: 'Security key' }[AuthState.currentMfaMethod] || 'TOTP verified';

  const identityEl = document.getElementById('done-identity');
  if (identityEl) identityEl.textContent = email ? `${email} · Platform Operator` : 'Fed Admin · Platform Operator';

  const providerEl = document.getElementById('done-provider');
  if (providerEl) providerEl.textContent = provider;

  // MFA method row
  const mfaEl = document.querySelector('#step-done .session-row:nth-child(3) .session-val');
  if (mfaEl) {
    mfaEl.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> ${mfaMethod}`;
  }

  // Session token
  AuthState.sessionToken = generateSessionToken();
  const tokenEl = document.getElementById('done-session');
  animateTokenReveal(tokenEl, AuthState.sessionToken);

  // Loading bar
  animateLoadingBar();
}

function generateSessionToken() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let token = 'fed_';
  for (let i = 0; i < 28; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
}

function animateTokenReveal(el, token) {
  if (!el) return;
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_';
  let frame = 0;
  const total = 18; // scramble frames

  const tick = () => {
    if (frame >= total) { el.textContent = token; return; }
    const scrambled = token.split('').map((c, i) => {
      if (i < Math.floor((frame / total) * token.length)) return c;
      return chars.charAt(Math.floor(Math.random() * chars.length));
    }).join('');
    el.textContent = scrambled;
    frame++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function animateLoadingBar() {
  const bar = document.getElementById('loading-bar');
  if (!bar) return;
  bar.style.width = '0%';
  bar.style.transition = 'none';

  let pct = 0;
  const step = () => {
    if (pct >= 100) {
      bar.style.width = '100%';
      return;
    }
    // Simulate realistic loading — fast start, hesitate in middle, finish fast
    const increment = pct < 40 ? 3 : pct < 75 ? 1.2 : pct < 90 ? 0.6 : 4;
    pct = Math.min(100, pct + increment);
    bar.style.transition = 'width 0.12s ease';
    bar.style.width = pct + '%';
    setTimeout(step, 80);
  };
  setTimeout(step, 200);
}

/* ============================================================
   LAUNCH CONSOLE
============================================================ */
function launchConsole() {
  // Set session flag and redirect
  try {
    document.cookie = 'sessionAuthenticated=1; path=/; SameSite=Lax';
    document.cookie = 'sessionToken=' + (AuthState.sessionToken || '') + '; path=/; SameSite=Lax';
    document.cookie = 'sessionProvider=' + encodeURIComponent(AuthState.selectedProvider || 'Federal Authority EU') + '; path=/; SameSite=Lax';
    document.cookie = 'sessionEmail=' + encodeURIComponent(document.getElementById('email-input')?.value.trim() || '') + '; path=/; SameSite=Lax';
  } catch (_) {}

  const btn = document.querySelector('[data-testid="launch-console"]');
  if (btn) {
    btn.classList.add('loading');
    btn.innerHTML = `<svg class="spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg> Loading console…`;
    btn.disabled = true;
  }
  setTimeout(() => { window.location.href = 'index.html'; }, 500);
}

/* ============================================================
   BLOCKCHAIN WALLET MODAL
============================================================ */
function openWalletModal() {
  const modal = document.getElementById('wallet-modal');
  if (modal) {
    modal.style.display = 'flex';
    modal.removeAttribute('aria-hidden');
    // Trap focus
    setTimeout(() => {
      const first = modal.querySelector('button, input');
      if (first) first.focus();
    }, 50);
  }
}

function closeWalletModal() {
  const modal = document.getElementById('wallet-modal');
  if (modal) {
    modal.style.display = 'none';
    modal.setAttribute('aria-hidden', 'true');
  }
  // Reset SSO selection highlight
  document.querySelectorAll('.sso-option').forEach(b => b.classList.remove('selected', 'loading'));
}

function connectWallet(name) {
  showToast(`Connecting to ${name}…`, 'info');

  const walletBtns = document.querySelectorAll('.wallet-option');
  walletBtns.forEach(b => b.classList.add('dim'));

  const clicked = Array.from(walletBtns).find(b => b.textContent.includes(name));
  if (clicked) clicked.classList.remove('dim');

  setTimeout(() => {
    walletBtns.forEach(b => b.classList.remove('dim'));
    // Simulate wallet connected
    const mockAddress = '0x' + Array.from({length: 40}, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
    showToast(`Wallet connected: ${mockAddress.slice(0, 10)}…${mockAddress.slice(-4)}`, 'ok');

    // Pre-fill ENS input with address
    const ensInput = document.getElementById('ens-input');
    if (ensInput) {
      ensInput.value = mockAddress;
      lookupEns(mockAddress);
    }
    AuthState.selectedProvider = 'Blockchain Wallet (' + name + ')';

    // After short delay, proceed to login step
    setTimeout(() => {
      closeWalletModal();
      const pill = document.getElementById('provider-pill');
      const pillName = document.getElementById('provider-pill-name');
      if (pill && pillName) {
        pillName.textContent = `${name} Wallet`;
        pill.style.display = 'flex';
      }
      goToStep('login');
    }, 1200);
  }, 1600);
}

/* ============================================================
   ENS LOOKUP SIMULATION
============================================================ */
function lookupEns(value) {
  if (AuthState.ensLookupHandle) clearTimeout(AuthState.ensLookupHandle);

  const result = document.getElementById('ens-result');
  if (!result) return;

  if (!value || value.length < 3) { result.style.display = 'none'; return; }

  // Known ENS: vitalik.eth
  AuthState.ensLookupHandle = setTimeout(() => {
    result.style.display = 'flex';

    const ensMap = {
      'vitalik.eth': '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
      'nick.eth': '0xb8c2C29ee19D8307080F0Ef6C949D3e14eA43C8',
      'brantly.eth': '0x8e8f69e2A57eB00dEDe6Bd1E0A8C3EefD14a6Cd',
    };

    const lower = value.toLowerCase();
    if (ensMap[lower]) {
      result.className = 'ens-result ens-result--ok';
      result.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        <span class="ens-address">${ensMap[lower].slice(0, 10)}…${ensMap[lower].slice(-4)}</span>
        <a href="https://eth.blockscout.com/address/${ensMap[lower]}" target="_blank" rel="noopener noreferrer" class="ens-verify">Verify on Blockscout ↗</a>
      `;
    } else if (value.startsWith('0x') && value.length >= 10) {
      result.className = 'ens-result ens-result--ok';
      result.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
        <span class="ens-address">${value.slice(0, 10)}…${value.slice(-4)}</span>
        <a href="https://eth.blockscout.com/address/${value}" target="_blank" rel="noopener noreferrer" class="ens-verify">Verify on Blockscout ↗</a>
      `;
    } else if (value.endsWith('.eth')) {
      result.className = 'ens-result ens-result--warn';
      result.innerHTML = `
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>
        ENS name not resolved. Try vitalik.eth.
      `;
    } else {
      result.style.display = 'none';
    }
  }, 480);
}

/* ============================================================
   SESSION TIMEOUT
============================================================ */
function startInactivityTimer() {
  stopInactivityTimer();
  // For demo: show timeout overlay after 30 seconds of inactivity
  const IDLE_TRIGGER_MS = 30000;

  const reset = () => {
    stopInactivityTimer();
    AuthState.inactivityHandle = setTimeout(() => {
      showSessionTimeout();
    }, IDLE_TRIGGER_MS);
  };

  ['mousemove', 'keydown', 'click', 'touchstart'].forEach(ev => {
    window.addEventListener(ev, reset, { passive: true });
  });

  // Store the reset fn so we can remove it later
  AuthState._inactivityReset = reset;
  reset(); // start
}

function stopInactivityTimer() {
  if (AuthState.inactivityHandle) { clearTimeout(AuthState.inactivityHandle); AuthState.inactivityHandle = null; }
  if (AuthState.sessionCountdownHandle) { clearInterval(AuthState.sessionCountdownHandle); AuthState.sessionCountdownHandle = null; }
  if (AuthState._inactivityReset) {
    ['mousemove', 'keydown', 'click', 'touchstart'].forEach(ev => {
      window.removeEventListener(ev, AuthState._inactivityReset);
    });
    AuthState._inactivityReset = null;
  }
}

function showSessionTimeout() {
  const overlay = document.getElementById('session-timeout');
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.removeAttribute('aria-hidden');
  }
  AuthState.sessionSecondsLeft = 120;
  updateTimeoutDisplay();

  AuthState.sessionCountdownHandle = setInterval(() => {
    AuthState.sessionSecondsLeft -= 1;
    updateTimeoutDisplay();
    if (AuthState.sessionSecondsLeft <= 0) {
      clearInterval(AuthState.sessionCountdownHandle);
      signOut();
    }
  }, 1000);
}

function updateTimeoutDisplay() {
  const el = document.getElementById('timeout-countdown');
  if (!el) return;
  const m = Math.floor(AuthState.sessionSecondsLeft / 60);
  const s = AuthState.sessionSecondsLeft % 60;
  el.textContent = `${m}:${String(s).padStart(2, '0')}`;
}

function extendSession() {
  const overlay = document.getElementById('session-timeout');
  if (overlay) { overlay.style.display = 'none'; overlay.setAttribute('aria-hidden', 'true'); }
  if (AuthState.sessionCountdownHandle) { clearInterval(AuthState.sessionCountdownHandle); AuthState.sessionCountdownHandle = null; }
  showToast('Session extended for 30 minutes.', 'ok');
  startInactivityTimer();
}

function signOut() {
  stopInactivityTimer();
  ['sessionAuthenticated','sessionToken','sessionProvider','sessionEmail'].forEach(k => document.cookie = k + '=; Max-Age=0; path=/');

  const overlay = document.getElementById('session-timeout');
  if (overlay) { overlay.style.display = 'none'; }

  showToast('Signed out.', 'info');
  setTimeout(() => {
    window.location.href = 'auth.html';
  }, 700);
}

/* ============================================================
   TOAST
============================================================ */
function showToast(msg, type = 'info') {
  const toast = document.getElementById('toast');
  if (!toast) return;

  const icons = {
    ok:   `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>`,
    warn: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>`,
    info: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    error:`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
  };

  toast.className = `toast toast--${type} toast--show`;
  toast.innerHTML = `${icons[type] || ''} <span>${escHtml(msg)}</span>`;

  clearTimeout(toast._hideTimer);
  toast._hideTimer = setTimeout(() => {
    toast.classList.remove('toast--show');
  }, 3200);
}

/* ============================================================
   SHAKE ANIMATION
============================================================ */
function shakeField(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth; // force reflow
  el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 500);
}

/* ============================================================
   HELPERS
============================================================ */
function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ============================================================
   KEYBOARD: close modals with Escape
============================================================ */
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const walletModal = document.getElementById('wallet-modal');
    if (walletModal && walletModal.style.display !== 'none') {
      closeWalletModal();
    }
    const timeout = document.getElementById('session-timeout');
    if (timeout && timeout.style.display !== 'none') {
      extendSession();
    }
  }
});

/* ============================================================
   CLICK OUTSIDE to close wallet modal
============================================================ */
document.addEventListener('click', (e) => {
  const modal = document.getElementById('wallet-modal');
  if (modal && modal.style.display !== 'none' && e.target === modal) {
    closeWalletModal();
  }
});

/* ============================================================
   INIT
============================================================ */
document.addEventListener('DOMContentLoaded', () => {
  // Ensure step 1 is active on load
  goToStep('sso');

  // Focus first interactive element
  setTimeout(() => {
    const firstBtn = document.querySelector('.sso-option');
    if (firstBtn) firstBtn.focus();
  }, 100);
});
