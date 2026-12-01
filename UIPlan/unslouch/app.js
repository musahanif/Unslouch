// Unslouch clickable prototype: hash router + screen interactions.
(() => {
  const app = document.getElementById('app');
  const toastEl = app.querySelector('.toast');
  const $ = (sel, root = app) => root.querySelector(sel);
  const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // ---------- State (persisted per browser; safe if storage is blocked) ----------
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem('unslouch:' + key); return v === null ? fallback : JSON.parse(v); }
      catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem('unslouch:' + key, JSON.stringify(value)); } catch { /* ignore */ }
    },
  };
  const state = {
    paired: store.get('paired', false),
    resetEmail: 'alex.rivera@unslouch.com',
    profile: store.get('profile', {}),
  };
  state.hasSessions = store.get('hasSessions', false);
  const setPaired = (v) => { state.paired = v; store.set('paired', v); };
  const VARIANTS = {
    home: () => (state.paired ? 'paired' : 'new'),
    // no band → connect prompt · band but no sessions yet → first session guide · otherwise → full dashboard
    dashboard: () => (!state.paired ? 'unpaired' : state.hasSessions ? 'paired' : 'new'),
  };

  // ---------- Toast ----------
  let toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 2200);
  }

  // ---------- Router ----------
  const screens = $$('.screen');
  const enterHooks = {};   // name -> fn(screen) when shown
  const leaveHooks = {};   // name -> fn() when hidden
  let currentScreen = null;

  function go(name, { replace = false } = {}) {
    if (location.hash.slice(1) === name) render();
    else if (replace) location.replace('#' + name);
    else location.hash = name;
  }

  // In-app history: lets Back buttons use the browser history when it leads somewhere
  // inside the app, and fall back to a sensible parent screen otherwise (deep links, reloads).
  const navStack = [];
  function trackNav(name) {
    const i = navStack.lastIndexOf(name);
    const isBack = i >= 0 && i < navStack.length - 1;
    if (i >= 0) navStack.length = i + 1;
    else navStack.push(name);
    return isBack;
  }
  const BACK_FALLBACK = {
    'exercise-detail': 'exercises',
    'yoga-session': 'exercises',
    'exercise-player': () => (EXERCISES[state.exercise]?.yoga ? 'yoga-session' : 'exercise-detail'),
    'session-detail': 'dashboard',
    'share-physio': 'dashboard',
    notifications: 'home',
    'edit-profile': 'settings',
    'manage-device': 'settings',
    'alert-settings': 'settings',
    reminders: 'settings',
    'unslouch-plus': 'settings',
    'device-unpaired': 'profile',
  };
  function back() {
    if (navStack.length > 1) return history.back();
    const fb = BACK_FALLBACK[currentScreen?.dataset.screen];
    go((typeof fb === 'function' ? fb() : fb) || 'home', { replace: true });
  }
  // Return to an overlay's host screen, unwinding the overlay history entries if possible
  function closeOverlay(host) {
    const i = navStack.lastIndexOf(host);
    const steps = navStack.length - 1 - i;
    if (i >= 0 && steps > 0) history.go(-steps);
    else go(host);
  }

  // Screens that need a paired band redirect instead of showing stale "Connected" UI
  const needsBand = (msg, to = 'pairing') => () => (state.paired ? null : [to, msg]);
  const GUARDS = {
    'live-session': needsBand('Pair your Unslouch Band to start a session'),
    'calib-intro': needsBand('Pair your band before calibrating'),
    'calib-measuring': needsBand('Pair your band before calibrating'),
    'calib-complete': needsBand('Pair your band before calibrating'),
    'manage-device': needsBand('No band paired yet', 'device-unpaired'),
    'device-unpaired': () => (state.paired ? ['manage-device', 'Your band is connected'] : null),
  };
  let bypassGuards = false; // the prototype screen picker can open any screen

  // A screen matches its own name, or any name in data-aliases (used for overlay states
  // such as #slouch-alert, which is the Live Session screen with a dialog open).
  const matches = (s, name) => s.dataset.screen === name || (s.dataset.aliases || '').split(' ').includes(name);

  function render() {
    const name = location.hash.slice(1) || 'welcome';
    let target = screens.filter((s) => matches(s, name));
    // Screens with several Figma states pick one from app state
    const variant = VARIANTS[name]?.();
    if (variant) target = target.filter((s) => s.dataset.variant === variant);
    if (!target.length) return go('welcome');
    const screen = target[0];
    const guard = !bypassGuards && GUARDS[screen.dataset.screen]?.();
    bypassGuards = false;
    if (guard) { toast(guard[1]); return go(guard[0], { replace: true }); }
    const isBack = trackNav(name);
    const changed = screen !== currentScreen;
    const prev = currentScreen;
    if (changed && prev) leaveHooks[prev.dataset.screen]?.();
    currentScreen = screen;
    if (changed) {
      // Tab-to-tab switches cross-fade; drilling in slides forward; going back slides the other way
      app.classList.toggle('nav-back', isBack);
      app.classList.toggle('nav-fade', !!(prev && prev.hasAttribute('data-nav') && screen.hasAttribute('data-nav')));
      screens.forEach((s) => s.classList.remove('is-active', 'is-leaving'));
      if (prev) {
        prev.classList.add('is-leaving');
        clearTimeout(prev._leaveTimer);
        prev._leaveTimer = setTimeout(() => prev.classList.remove('is-leaving'), 340);
      }
      // restart entry animations even when re-entering the same screen element
      void screen.offsetWidth;
      screen.classList.add('is-active');
      $$('.content--scroll', screen).forEach((c) => (c.scrollTop = 0));
    }
    // Overlays: show the one named by the route, hide the rest
    $$('[data-overlay]', screen).forEach((o) => (o.hidden = o.dataset.overlay !== name));
    enterHooks[screen.dataset.screen]?.(screen, name, changed);
    $$('[data-unread-dot]').forEach((d) => (d.hidden = !$('.notif.is-unread')));
    updateMenu(name);
  }

  // Closing an overlay returns to its host screen
  app.addEventListener('click', (e) => {
    if (!e.target.closest('[data-close-overlay]')) return;
    closeOverlay(e.target.closest('.screen').dataset.screen);
  });
  window.addEventListener('hashchange', render);

  // ---------- Global click delegation ----------
  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-go], [data-toast], [data-social]');
    if (!el) return;
    if (el.hasAttribute('data-toast')) return toast(el.dataset.toast);
    if (el.hasAttribute('data-social')) return go(el.closest('[data-form="signin"]') ? 'home' : 'profile-setup');
    el.closest('.notif')?.classList.remove('is-unread');
    go(el.dataset.go);
  });

  // ---------- Bottom nav: injected into every screen with data-nav ----------
  const navTpl = document.getElementById('nav-template');
  $$('.screen[data-nav]').forEach((s) => {
    const nav = navTpl.content.cloneNode(true);
    $$('.nav-tab', nav).forEach((t) => t.classList.toggle('is-active', t.dataset.tab === s.dataset.nav));
    s.appendChild(nav);
  });

  // ---------- Generic helpers ----------
  const hasValue = (input) => {
    const ok = input.value.trim().length > 0;
    input.classList.toggle('is-invalid', !ok);
    return ok;
  };
  // Inline field errors: a message under the field explains exactly what is wrong
  function setFieldError(input, msg) {
    const anchor = input.closest('.field') || input;
    let err = anchor.nextElementSibling?.classList.contains('field-error') ? anchor.nextElementSibling : null;
    input.classList.toggle('is-invalid', !!msg);
    input.setAttribute('aria-invalid', !!msg);
    if (!msg) { err?.remove(); return true; }
    if (!err) {
      err = document.createElement('p');
      err.className = 'field-error';
      err.setAttribute('role', 'alert');
      anchor.after(err);
    }
    err.textContent = msg;
    // replay the shake on repeated failed submits
    input.style.animation = 'none'; void input.offsetWidth; input.style.animation = '';
    return false;
  }
  const clearFieldError = (input) => setFieldError(input, null);

  // Returns null when valid, otherwise a specific, human-readable reason
  function emailError(raw) {
    const v = raw.trim();
    if (!v) return 'Email is required';
    if (/\s/.test(v)) return 'Email can’t contain spaces';
    const at = v.split('@').length - 1;
    if (at === 0) return 'Email must include an @ (e.g. name@gmail.com)';
    if (at > 1) return 'Email can only contain one @';
    const [local, domain] = v.split('@');
    if (!local) return 'Add your name before the @ (e.g. name@gmail.com)';
    if (local.length > 64) return 'The part before the @ is too long';
    if (!/^[A-Za-z0-9._%+-]+$/.test(local)) return 'Only letters, numbers and . _ % + - are allowed before the @';
    if (/^\.|\.$|\.\./.test(local)) return 'Dots can’t be at the start, end, or next to each other';
    if (!domain) return 'Email must end with a domain, like @gmail.com';
    if (!domain.includes('.')) return `Domain is incomplete, try @${domain}.com`;
    if (!/^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(domain) || /(^|\.)-|-(\.|$)/.test(domain)) {
      return 'Email must end with a valid domain, like @gmail.com';
    }
    const typos = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.co': 'gmail.com',
      'gmail.con': 'gmail.com', 'yaho.com': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'outlok.com': 'outlook.com' };
    if (typos[domain.toLowerCase()]) return `Did you mean @${typos[domain.toLowerCase()]}?`;
    return null;
  }
  const passwordError = (v) =>
    !v ? 'Password is required'
      : v.length < 8 ? 'Password must be at least 8 characters'
      : !/\d/.test(v) ? 'Password must contain a number'
      : !/[A-Z]/.test(v) ? 'Password must contain an uppercase letter'
      : null;
  const validateEmail = (input) => setFieldError(input, emailError(input.value));
  // Validate emails when the user leaves the field, then live while they fix it
  app.addEventListener('focusout', (e) => {
    const el = e.target;
    if (el.matches?.('input[type="email"]') && el.value.trim()) validateEmail(el);
  });

  app.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.classList?.contains('is-invalid')) return;
    if (el.type === 'email') validateEmail(el);
    else clearFieldError(el);
  });

  // Single-select chip/segment groups: <div data-chips> … <button class="chip">
  $$('[data-chips]').forEach((group) => {
    group.setAttribute('role', 'radiogroup');
    const items = $$('.chip, .app-chip, .seg', group);
    items.forEach((chip) => {
      chip.setAttribute('role', 'radio');
      chip.setAttribute('aria-checked', chip.classList.contains('is-selected'));
      chip.addEventListener('click', () => {
        items.forEach((c) => {
          c.classList.toggle('is-selected', c === chip);
          c.setAttribute('aria-checked', c === chip);
        });
        group.dispatchEvent(new CustomEvent('change', { detail: chip.textContent.trim() }));
      });
    });
  });

  // Toggle switches: <button class="switch" aria-pressed>
  app.addEventListener('click', (e) => {
    const sw = e.target.closest('.switch');
    if (!sw) return;
    const on = sw.getAttribute('aria-pressed') !== 'true';
    sw.setAttribute('aria-pressed', on);
    const img = sw.querySelector('img');
    if (img) img.src = on ? (img.dataset.on || 'assets/toggle-on.svg') : 'assets/toggle-off.svg';
    sw.dispatchEvent(new CustomEvent('toggle', { detail: on, bubbles: true }));
  });

  // =====================================================================
  // AUTH
  // =====================================================================
  $('[data-form="signin"]').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const u = f.user.value.trim();
    const userOk = setFieldError(f.user,
      !u ? 'Enter your email or username'
        : u.includes('@') ? emailError(u)
        : u.length < 3 ? 'Username must be at least 3 characters' : null);
    const passOk = setFieldError(f.password, f.password.value ? null : 'Enter your password');
    if (!userOk || !passOk) return;
    go('home');
  });

  $('[data-form="register"]').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const name = f.username.value.trim();
    const checks = [
      setFieldError(f.username, !name ? 'Username is required'
        : name.length < 3 ? 'Username must be at least 3 characters'
        : !/^[A-Za-z0-9._]+$/.test(name) ? 'Use only letters, numbers, . and _' : null),
      validateEmail(f.email),
      setFieldError(f.password, passwordError(f.password.value)),
      setFieldError(f.password2, !f.password2.value ? 'Please re-enter your password'
        : f.password.value !== f.password2.value ? 'Passwords don’t match' : null),
    ];
    if (!checks.every(Boolean)) return;
    // A brand-new account starts clean: no band paired, no previous profile or sessions
    setPaired(false);
    state.hasSessions = false;
    store.set('hasSessions', false);
    state.profile = { email: f.email.value.trim() };
    store.set('profile', state.profile);
    go('profile-setup');
  });

  $('[data-form="forgot"]').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = e.currentTarget.email;
    if (!validateEmail(email)) return;
    state.resetEmail = email.value.trim();
    go('check-email');
  });

  // Check Your Email: resend countdown
  let resendTimer;
  const resendBtn = $('[data-resend]');
  function startResendCountdown() {
    clearInterval(resendTimer);
    let left = 45;
    resendBtn.disabled = true;
    const tick = () => {
      if (left <= 0) {
        clearInterval(resendTimer);
        resendBtn.disabled = false;
        resendBtn.textContent = 'Resend now';
        return;
      }
      resendBtn.textContent = `Resend in 0:${String(left).padStart(2, '0')}`;
      left--;
    };
    tick();
    resendTimer = setInterval(tick, 1000);
  }
  resendBtn.addEventListener('click', () => { toast('Reset link sent again'); startResendCountdown(); });
  enterHooks['check-email'] = (screen) => {
    $('[data-bind="resetEmail"]', screen).textContent = state.resetEmail;
    startResendCountdown();
  };
  leaveHooks['check-email'] = () => clearInterval(resendTimer);

  // Set New Password: live requirements
  const resetForm = $('[data-form="reset"]');
  const rules = { length: (v) => v.length >= 8, number: (v) => /\d/.test(v), upper: (v) => /[A-Z]/.test(v) };
  function updateRequirements() {
    const v = resetForm.password.value;
    let all = true;
    $$('[data-req]', resetForm).forEach((li) => {
      const met = rules[li.dataset.req](v);
      all &&= met;
      li.classList.toggle('is-met', met);
      $('img', li).src = met ? 'assets/icon-check-circle.svg' : 'assets/icon-circle.svg';
    });
    return all;
  }
  resetForm.password.addEventListener('input', updateRequirements);
  updateRequirements();
  resetForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!updateRequirements()) return toast('Password doesn’t meet all requirements');
    if (!setFieldError(resetForm.password2, resetForm.password.value !== resetForm.password2.value ? 'Passwords don’t match' : null)) return;
    toast('Password updated, please sign in');
    resetForm.reset();
    updateRequirements();
    go('signin');
  });

  // Profile Setup
  const profileForm = $('[data-form="profile"]');
  profileForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!setFieldError(profileForm.fullName, profileForm.fullName.value.trim() ? null : 'Please enter your name')) return;
    const profile = { ...state.profile, fullName: profileForm.fullName.value.trim() };
    $$('[data-chips]', profileForm).forEach((g) => { profile[g.dataset.chips] = $('.is-selected', g)?.textContent; });
    state.profile = profile;
    store.set('profile', profile);
    if (profile.alertDelay) {
      selectChip($('[data-chips="alertDelay"]', $('[data-screen="alert-settings"]')), profile.alertDelay);
      $('[data-alert-summary]').textContent = `${profile.alertDelay.replace(' sec', ' s')} delay · ${SENS[sens.value]} sensitivity`;
    }
    go('all-set');
  });

  // =====================================================================
  // HOME
  // =====================================================================
  $('[data-disconnect]').addEventListener('click', () => {
    setPaired(false);
    toast('Device disconnected');
    render();
  });

  // =====================================================================
  // DEVICE & CALIBRATION
  // =====================================================================
  // Pairing: scan, reveal the found band, connect
  const pairing = $('[data-screen="pairing"]');
  let pairingTimer;
  enterHooks.pairing = () => {
    pairing.classList.add('is-scanning');
    $('[data-found]', pairing).hidden = true;
    $('[data-pair-heading]', pairing).textContent = 'Searching for nearby bands…';
    const btn = $('[data-connect]', pairing);
    btn.disabled = false;
    btn.textContent = 'Connect';
    clearTimeout(pairingTimer);
    pairingTimer = setTimeout(() => { $('[data-found]', pairing).hidden = false; }, 1400);
  };
  leaveHooks.pairing = () => { clearTimeout(pairingTimer); pairing.classList.remove('is-scanning'); };
  $('[data-connect]', pairing).addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Connecting…';
    $('[data-pair-heading]', pairing).textContent = 'Connecting to Unslouch Band…';
    await wait(1200);
    setPaired(true);
    toast('Unslouch Band connected');
    go('calib-intro');
  });

  // Calibration: 5-second countdown with live readings
  const measuring = $('[data-screen="calib-measuring"]');
  const ring = $('[data-ring]', measuring);
  let calibTimer;
  const CALIB_SECONDS = 5;
  const jitter = (base, spread) => (base + (Math.random() - 0.5) * spread).toFixed(1) + '°';
  enterHooks['calib-measuring'] = () => {
    clearInterval(calibTimer);
    let left = CALIB_SECONDS;
    const readings = { pitch: 2.0, roll: -4.1, yaw: 0.6 };
    const update = () => {
      $('[data-countdown]', measuring).textContent = left;
      ring.style.setProperty('--ring-pct', ((CALIB_SECONDS - left) / CALIB_SECONDS) * 100);
      Object.entries(readings).forEach(([k, v]) => { $(`[data-reading="${k}"]`, measuring).textContent = jitter(v, 0.6); });
    };
    ring.style.transition = 'none';
    update();
    requestAnimationFrame(() => (ring.style.transition = ''));
    calibTimer = setInterval(() => {
      left--;
      update();
      if (left <= 0) {
        clearInterval(calibTimer);
        const now = new Date();
        const date = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        const time = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
        $('[data-baseline="date"]').textContent = `Calibrated ${date} · ${time}`;
        Object.keys(readings).forEach((k) => {
          $(`[data-baseline="${k}"]`).textContent = $(`[data-reading="${k}"]`, measuring).textContent;
        });
        setTimeout(() => go('calib-complete'), 500);
      }
    }, 1000);
  };
  leaveHooks['calib-measuring'] = () => clearInterval(calibTimer);

  // Device alerts
  $('[data-retry-sync]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.textContent = 'Syncing…';
    await wait(1000);
    $('[data-sync-card]').hidden = true;
    toast('3 sessions synced');
    btn.textContent = 'Retry Now';
  });
  enterHooks['device-alerts'] = () => { $('[data-sync-card]').hidden = false; };

  // Browser not supported
  $('[data-copy-link]').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href.split('#')[0]); toast('Link copied, open it in Chrome'); }
    catch { toast('Copy failed, use the address bar'); }
  });

  // =====================================================================
  // SESSION & ALERTS
  // =====================================================================
  const live = $('[data-screen="live-session"]');
  const session = {
    elapsed: 24 * 60 + 18, // seconds, matches the Figma frame
    startedAt: '13:05',
    angle: 4,
    slouching: false,
    paused: false,
    alerts: 2,
    good: 21 * 60,
    slouch: 3 * 60,
    autoAlertDone: false,
    tick: null,
    ended: true,   // next visit to Live Session starts a new session
    hasRun: false,
  };
  function resetSession() {
    const now = new Date();
    Object.assign(session, {
      elapsed: 0, angle: 4, slouching: false, paused: false, alerts: 0, good: 0, slouch: 0,
      autoAlertDone: false, ended: false, hasRun: true, recorded: false,
      startedAt: now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    });
    $('[data-pause]', live).textContent = 'Pause';
    const rec = $('[data-rec]', live);
    $('span', rec).textContent = 'REC';
    rec.className = 'pill pill--rec';
  }
  const fmtDur = (s) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m`);
  const fmtClock = (s) => [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':');

  function renderPosture() {
    const arc = $('[data-live-arc]', live);
    const status = $('[data-live-status]', live);
    $('[data-live-angle]', live).textContent = `${Math.round(session.angle)}°`;
    arc.style.setProperty('--ring-pct', Math.max(8, 100 - session.angle * 3.9));
    arc.style.setProperty('--ring-color', session.slouching ? 'var(--warn)' : 'var(--green)');
    status.textContent = session.slouching ? 'Slouching' : 'Good posture';
    status.className = 'pill ' + (session.slouching ? 'pill--warn' : 'pill--green');
  }
  function renderSessionStats() {
    $('[data-session-clock]', live).textContent = `${fmtClock(session.elapsed)} · Started ${session.startedAt}`;
    $('[data-live-good]', live).textContent = fmtDur(session.good);
    $('[data-live-slouch]', live).textContent = fmtDur(session.slouch);
    $('[data-live-alerts]', live).textContent = session.alerts;
  }
  function triggerSlouch() {
    session.slouching = true;
    session.angle = 14;
    session.alerts++;
    renderPosture();
    renderSessionStats();
    const t = new Date();
    $('[data-fa-time]', live).textContent = `Alert at ${t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
    go('slouch-alert');
  }
  function correctPosture() {
    session.slouching = false;
    session.angle = 4;
    renderPosture();
  }
  function startSessionTimer() {
    clearInterval(session.tick);
    session.tick = setInterval(() => {
      if (session.paused) return;
      session.elapsed++;
      session.slouching ? session.slouch++ : session.good++;
      if (!session.slouching) {
        // small natural wobble around the baseline
        session.angle = Math.min(7, Math.max(2, session.angle + (Math.random() - 0.5) * 1.5));
        renderPosture();
      }
      renderSessionStats();
      // Simulate one slouch alert ~10 s into the visit so the flow can be seen
      if (!session.autoAlertDone && current() === 'live-session' && session.elapsed % 60 === 28) {
        session.autoAlertDone = true;
        triggerSlouch();
      }
    }, 1000);
  }
  const current = () => location.hash.slice(1);

  enterHooks['live-session'] = (screen, name, changed) => {
    if (changed) {
      if (session.ended) resetSession();
      renderPosture();
      renderSessionStats();
      startSessionTimer();
    }
    if (name === 'slouch-alert' && !session.slouching) { session.slouching = true; session.angle = 14; renderPosture(); }
  };
  leaveHooks['live-session'] = () => clearInterval(session.tick);

  $('[data-posture-ring]', live).addEventListener('click', triggerSlouch);
  $('[data-corrected]', live).addEventListener('click', () => {
    correctPosture();
    toast('Nice! Back to good posture');
    closeOverlay('live-session');
  });
  $$('[data-overlay="slouch-alert"] [data-close-overlay]', live).forEach((b) => b.addEventListener('click', correctPosture));
  $('[data-send-feedback]', live).addEventListener('click', () => {
    const choice = $('[data-chips="falseAlarm"] .is-selected', live)?.textContent;
    correctPosture();
    session.alerts = Math.max(0, session.alerts - 1);
    renderSessionStats();
    toast(`Thanks, we'll learn "${choice}"`);
    closeOverlay('live-session');
  });
  $('[data-pause]', live).addEventListener('click', (e) => {
    session.paused = !session.paused;
    e.currentTarget.textContent = session.paused ? 'Resume' : 'Pause';
    const rec = $('[data-rec]', live);
    $('span', rec).textContent = session.paused ? 'PAUSED' : 'REC';
    rec.className = 'pill ' + (session.paused ? 'pill--glass-strong' : 'pill--rec');
  });

  // Session summary reflects the live session that just ended
  enterHooks['session-summary'] = (screen) => {
    state.hasSessions = true;
    store.set('hasSessions', true);
    if (!session.hasRun) return; // opened from the screen picker: keep the Figma sample data
    session.ended = true;
    const tracked = session.good + session.slouch;
    const score = tracked ? Math.round((session.good / tracked) * 100) : 100;
    const diff = score - 82;
    $('[data-summary-score]', screen).textContent = `${score}%`;
    $('[data-summary-ring]', screen).style.setProperty('--ring-pct', score);
    const delta = $('[data-summary-delta]', screen);
    delta.textContent = `${diff >= 0 ? '+' : ''}${diff}% vs your average`;
    delta.className = 'pill ' + (diff >= 0 ? 'pill--green' : 'pill--warn');
    $('[data-summary-good]', screen).textContent = fmtDur(session.good);
    $('[data-summary-slouch]', screen).textContent = fmtDur(session.slouch);
    $('[data-summary-alerts]', screen).textContent = session.alerts;
    const mins = Math.max(1, Math.round(session.elapsed / 60));
    const [h, m] = session.startedAt.split(':').map(Number);
    const end = new Date(0, 0, 0, h, m + mins);
    const endStr = end.toTimeString().slice(0, 5);
    $('[data-summary-when]', screen).textContent = `Today · ${session.startedAt} – ${endStr} · ${mins} min`;
    if (!session.recorded) {
      session.recorded = true;
      recentSessions.unshift({ when: `Today · ${session.startedAt}`, mins, alerts: session.alerts, score });
    }
  };

  // Notifications
  $('[data-mark-read]').addEventListener('click', () => {
    $$('.notif.is-unread').forEach((n) => n.classList.remove('is-unread'));
    $$('[data-unread-dot]').forEach((d) => (d.hidden = true));
    toast('All caught up');
  });

  // Movement break
  $('[data-snooze]').addEventListener('click', () => { toast('Snoozed for 10 minutes'); go('home'); });

  // =====================================================================
  // EXERCISES
  // =====================================================================
  // Steps: [title, description, seconds, reps?]
  const EXERCISES = {
    '5-Minute Posture Reset': {
      mins: 5, level: 'Easy', area: 'Full body', basic: true, tags: 'Basics Upper back',
      reason: 'A quick routine that undoes the stiffness of sitting. Do it between classes, meetings or study sessions.',
      steps: [
        ['Neck release', 'Sit tall. Tilt your right ear towards your shoulder, then switch sides halfway.', 40],
        ['Shoulder rolls', 'Roll both shoulders up, back and down in big, slow circles.', 40, 10],
        ['Chin tucks', 'Glide your chin straight back, making a gentle double chin. Hold 3 seconds, release.', 40, 8],
        ['Seated twist · right', 'Sit tall, place your left hand on your right knee and turn your chest to the right.', 30],
        ['Seated twist · left', 'Now place your right hand on your left knee and turn your chest to the left.', 30],
        ['Side bend', 'Reach one arm overhead and lean gently to the opposite side. Alternate sides.', 40, 6],
        ['Chest opener', 'Clasp your hands behind your back, squeeze your shoulder blades and lift your chest.', 40],
        ['Deep breaths', 'Sit tall, relax your shoulders and take slow breaths through your nose.', 30, 5],
      ],
    },
    'Neck Release Stretch': {
      mins: 2, level: 'Easy', area: 'Neck', basic: true, tags: 'Basics Neck',
      reason: 'Eases the neck tension that builds up from looking down at screens and phones.',
      steps: [
        ['Sit tall', 'Sit or stand with your shoulders relaxed and your head stacked over your spine.', 15],
        ['Tilt right', 'Lower your right ear towards your right shoulder. Keep your left shoulder down.', 30],
        ['Tilt left', 'Bring your head back to center, then lower your left ear towards your left shoulder.', 30],
        ['Chin to chest', 'Gently drop your chin towards your chest and feel the back of your neck lengthen.', 30],
        ['Slow nods', 'Lift your head back to neutral and make small, slow “yes” nods.', 20, 6],
      ],
    },
    'Shoulder Rolls': {
      mins: 1, level: 'Easy', area: 'Shoulders', basic: true, tags: 'Basics Upper back',
      reason: 'Loosens tight shoulders and gets blood flowing after long periods at a desk.',
      steps: [
        ['Roll backwards', 'Lift your shoulders to your ears, squeeze them back, then let them drop.', 20, 10],
        ['Roll forwards', 'Reverse the circle: up, forwards and down. Keep it slow and smooth.', 20, 10],
        ['Shrug and drop', 'Shrug your shoulders up as high as you can, hold for a moment, then let them fall.', 20, 5],
      ],
    },
    'Chin Tucks': {
      mins: 1, level: 'Easy', area: 'Neck', basic: true, tags: 'Basics Neck Upper back',
      reason: 'Strengthens the deep neck muscles that stop your head from drifting forward.',
      steps: [
        ['Sit tall', 'Sit up straight and look straight ahead with your shoulders relaxed.', 15],
        ['Tuck and hold', 'Glide your chin straight back, like making a double chin. Hold 3 seconds and release.', 40, 8],
        ['Relax', 'Let your head return to neutral and roll your shoulders once.', 10],
      ],
    },
    'Seated Spinal Twist': {
      mins: 2, level: 'Easy', area: 'Spine', basic: true, tags: 'Basics Lower back Upper back',
      reason: 'Gently mobilises your whole spine. You can do it right in your chair.',
      steps: [
        ['Sit tall', 'Sit near the front of your chair with both feet flat on the floor.', 20],
        ['Twist right', 'Breathe in to grow tall, then breathe out and turn your chest to the right. Hold.', 40],
        ['Back to center', 'Slowly unwind to face forwards.', 10],
        ['Twist left', 'Breathe in to grow tall, then breathe out and turn your chest to the left. Hold.', 40],
        ['Back to center', 'Unwind slowly and take one deep breath.', 10],
      ],
    },
    'Standing Side Bend': {
      mins: 2, level: 'Easy', area: 'Sides', basic: true, tags: 'Basics Lower back',
      reason: 'Stretches the sides of your body, which get short and tight when you sit a lot.',
      steps: [
        ['Stand tall', 'Stand with your feet hip-width apart and your arms by your sides.', 15],
        ['Reach right', 'Raise your left arm overhead and lean gently to the right. Keep your hips still.', 30],
        ['Reach left', 'Raise your right arm overhead and lean gently to the left.', 30],
        ['Flow side to side', 'Move slowly from side to side with your breath.', 30, 6],
      ],
    },
    'Wall Angels': {
      mins: 2, level: 'Easy', area: 'Upper back', basic: true, tags: 'Basics Upper back',
      reason: 'Opens the chest and trains your upper back to hold your shoulders back.',
      steps: [
        ['Back to the wall', 'Stand with your back, head and bottom against a wall, feet a small step forward.', 20],
        ['Goalpost arms', 'Raise your arms into a goalpost shape with the backs of your hands on the wall.', 20],
        ['Slide up and down', 'Slowly slide your arms up overhead and back down, keeping them on the wall.', 60, 10],
        ['Rest', 'Lower your arms and shake them out.', 15],
      ],
    },
    "Child's Pose": {
      mins: 2, level: 'Easy', area: 'Lower back', basic: true, tags: 'Basics Lower back Yoga',
      reason: 'A calming stretch that relieves your lower back and hips.',
      steps: [
        ['Kneel', 'Kneel on the floor with your big toes together and knees apart.', 15],
        ['Sit back and reach', 'Sit your hips back towards your heels and stretch your arms forwards. Rest your forehead down.', 60],
        ['Walk hands right', 'Walk both hands to the right to stretch the left side of your back.', 20],
        ['Walk hands left', 'Walk both hands to the left to stretch the right side of your back.', 20],
      ],
    },
    'Standing Hamstring Stretch': {
      mins: 2, level: 'Easy', area: 'Legs', basic: true, tags: 'Basics Lower back',
      reason: 'Tight hamstrings pull on your lower back. This stretch helps you stand and sit taller.',
      steps: [
        ['Heel forward', 'Stand tall and place your right heel a small step in front of you, toes up.', 15],
        ['Hinge · right', 'Keep your back straight and hinge forwards from your hips until you feel a stretch.', 40],
        ['Switch legs', 'Stand up slowly and bring your left heel forward.', 10],
        ['Hinge · left', 'Hinge forwards again with a straight back and breathe slowly.', 40],
      ],
    },
    'Hip Flexor Stretch': {
      mins: 2, level: 'Easy', area: 'Hips', basic: true, tags: 'Basics Lower back',
      reason: 'Sitting shortens the muscles at the front of your hips. This stretch lengthens them again.',
      steps: [
        ['Half kneel', 'Kneel on your left knee with your right foot flat in front of you.', 15],
        ['Shift forwards · right', 'Squeeze your left glute and shift your hips forwards until you feel the front of your hip stretch.', 40],
        ['Switch sides', 'Carefully swap legs so you are kneeling on your right knee.', 10],
        ['Shift forwards · left', 'Squeeze your right glute and shift your hips gently forwards.', 40],
      ],
    },
    'Doorway Chest Stretch': {
      mins: 1, level: 'Easy', area: 'Shoulders', basic: true, tags: 'Basics Upper back',
      reason: 'Opens the chest and shoulders after long periods of sitting.',
      steps: [
        ['Find a doorway', 'Place your forearms on each side of the door frame, elbows at shoulder height.', 15],
        ['Step through', 'Step one foot forwards until you feel a stretch across your chest.', 20],
        ['Hold and breathe', 'Keep your chin tucked and breathe slowly into your chest.', 20],
        ['Step back', 'Step back out and roll your shoulders.', 10],
      ],
    },
    'Cat–Cow Mobility': {
      mins: 4, level: 'Easy', area: 'Spine', basic: true, tags: 'Basics Lower back Upper back Yoga',
      reason: 'Gentle spinal mobility that warms up your whole back.',
      steps: [
        ['Tabletop', 'Come onto your hands and knees, hands under shoulders and knees under hips.', 20],
        ['Cow', 'Breathe in, drop your belly and lift your chest and tailbone.', 30],
        ['Cat', 'Breathe out, round your back towards the ceiling and tuck your chin.', 30],
        ['Flow with your breath', 'Move slowly between cat and cow, one breath per movement.', 120, 12],
        ['Rest', "Sit back into child's pose and breathe.", 30],
      ],
    },
    'Thoracic Extension Stretch': {
      mins: 3, level: 'Easy', area: 'Upper back', form: true, tags: 'Upper back',
      reason: 'You spent 42 min slouching forward (avg 14°) while sitting this week. This stretch counters upper-back rounding.',
      steps: [
        ['Sit tall and settle', 'Sit back in the chair with your feet flat. Clasp your hands behind your head, elbows wide.', 45, 8],
        ['Arch over the chair back', 'Breathe out as you lean back. Keep your lower back against the chair and your chin tucked.', 45, 8],
        ['Return to upright', 'Breathe in as you slowly come back to neutral. Keep your chin tucked.', 45, 8],
        ['Repeat and breathe', 'Repeat the arch slowly, matching each movement to your breath.', 45, 8],
      ],
    },
    'Side Plank (Convex Side)': {
      mins: 2, level: 'Medium', area: 'Core', tags: 'Core',
      reason: 'You lean right during long sessions. Strengthening the convex side helps you stay balanced.',
      steps: [
        ['Set up on your side', 'Lie on your convex side with your elbow under your shoulder and feet stacked.', 20],
        ['Lift your hips', 'Press your forearm down and lift into a straight line from head to heels.', 30],
        ['Hold and breathe', 'Keep your hips high and breathe into your upper ribs.', 30],
        ['Lower slowly', 'Lower your hips with control and rest.', 20],
      ],
    },
    'Schroth Rotational Breathing': {
      mins: 5, level: 'Medium', area: 'Breathing', tags: 'Breathing Upper back',
      reason: 'Rotational breathing expands the collapsed side of your rib cage, a core Schroth technique.',
      steps: [
        ['Sit tall', 'Sit on a chair with your feet flat and lengthen through the top of your head.', 30],
        ['Hand on your ribs', 'Place a hand on the concave side of your rib cage.', 45],
        ['Breathe into your hand', 'Breathe in slowly and try to push your ribs out into your hand.', 90, 10],
        ['Lengthen on the exhale', 'Breathe out while growing taller. Keep the ribs open.', 90, 10],
        ['Rest', 'Let your breathing return to normal.', 45],
      ],
    },
    'Bird Dog': {
      mins: 3, level: 'Easy', area: 'Core', tags: 'Core Lower back',
      reason: 'Builds deep core stability that supports an upright posture.',
      steps: [
        ['Tabletop', 'Come onto your hands and knees with a flat back.', 20],
        ['Right arm, left leg', 'Reach your right arm forwards and left leg back. Hold for 2 seconds, then return.', 50, 8],
        ['Left arm, right leg', 'Now reach your left arm and right leg. Keep your hips level.', 50, 8],
        ['Slow alternating', 'Alternate sides slowly without letting your back sag.', 60, 10],
      ],
    },
    'Gentle Scoliosis Yoga Flow': {
      mins: 12, level: 'Easy', area: 'Yoga', yoga: true, tags: 'Yoga Lower back',
      steps: [
        ['Cat–Cow', 'On hands and knees, round your back on the exhale and gently arch on the inhale.', 120],
        ['Side-lying stretch', 'Lie on your side with the convex side up. Reach your top arm overhead and breathe into your ribs.', 120],
        ["Child's pose with side reach", 'Sit back on your heels and walk both hands towards the tight side.', 180],
        ['Bridge', 'Lie on your back, knees bent. Press through your heels and lift your hips.', 120, 10],
        ['Supine twist', 'Let both knees fall to one side. Keep both shoulders on the floor.', 180],
      ],
    },
  };
  state.exercise = 'Thoracic Extension Stretch';
  state.yogaDone = false;
  const fmtTime = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  function openExercise(name) {
    state.exercise = name;
    const ex = EXERCISES[name];
    if (ex.yoga) return go('yoga-session');
    const d = $('[data-screen="exercise-detail"]');
    $('[data-ex-title]', d).textContent = name;
    $('[data-ex-mins]', d).textContent = `${ex.mins} min`;
    $('[data-ex-level]', d).textContent = ex.level;
    $('[data-ex-area]', d).textContent = ex.area;
    $('[data-ex-reason]', d).textContent = ex.reason;
    $('[data-ex-reason-title]', d).textContent = ex.basic ? 'Why it helps' : 'Why this was recommended';
    $('[data-ex-steps]', d).innerHTML = ex.steps.map(([t, desc, secs, reps], i) =>
      `<div class="row row--top"><div class="step-num step-num--28">${i + 1}</div>
        <div class="row__text"><p class="row__title">${t}</p><p class="t-14-white">${desc}</p>
        <p class="row__sub">${reps ? `${reps} reps · ` : ''}${fmtTime(secs)}</p></div></div>`).join('');
    go('exercise-detail');
  }
  app.addEventListener('click', (e) => {
    const ex = e.target.closest('[data-exercise]');
    if (ex) openExercise(ex.dataset.exercise);
    const start = e.target.closest('[data-start-exercise]');
    if (start) { state.exercise = start.dataset.startExercise; go('exercise-player'); }
    if (e.target.closest('[data-back]')) back();
    const demo = e.target.closest('[data-demo]');
    if (demo) {
      const label = $('[data-demo-label]', demo);
      label.dataset.orig ??= label.textContent;
      const playing = label.textContent === 'Playing…';
      label.textContent = playing ? label.dataset.orig : 'Playing…';
      toast(playing ? 'Demo paused' : 'Playing demo video');
    }
  });
  // Exercises screen: "Basic stretches" list, and "See all" opens the library pre-filtered
  const rowFor = (name) => {
    const ex = EXERCISES[name];
    return `<button class="row row--link" data-exercise="${name}" data-tags="${ex.tags}">
      <span class="icon-badge icon-badge--peach icon-badge--36"><img src="assets/${ex.basic || ex.yoga ? 'icon-person-18' : 'icon-dumbbell-18'}.svg" width="18" height="18" alt="" /></span>
      <span class="row__text"><span class="row__title">${name}</span><span class="row__sub">${ex.mins} min · ${ex.area} · ${ex.level}</span></span>
      <img src="assets/icon-chevron.svg" width="20" height="20" alt="" /></button>`;
  };
  const withDividers = (names) => names.map(rowFor).join('<div class="divider"></div>');
  $('[data-basics-list]').innerHTML = withDividers(
    Object.keys(EXERCISES).filter((n) => EXERCISES[n].basic && n !== '5-Minute Posture Reset').slice(0, 6));
  app.addEventListener('click', (e) => {
    const preset = e.target.closest('[data-lib-preset]');
    if (!preset) return;
    libFilter = preset.dataset.libPreset;
    selectChip($('[data-chips="libFilter"]', lib), libFilter);
    $('[data-lib-search]', lib).value = '';
    filterLibrary();
    go('exercise-library');
  });

  $('[data-start-yoga]').addEventListener('click', () => { state.exercise = 'Gentle Scoliosis Yoga Flow'; go('exercise-player'); });

  // Player
  const player = $('[data-screen="exercise-player"]');
  const fc = $('[data-form-check]', player);
  const pl = { step: 0, left: 45, total: 45, paused: false, timer: null, formTimer: null, steps: [], useForm: false };

  function setForm(angle) {
    const good = angle >= 15;
    fc.classList.toggle('is-warn', !good);
    $('[data-player-arc]', player).style.setProperty('--ring-color', good ? 'var(--peach)' : 'var(--warn)');
    $('[data-fc-title]', fc).textContent = good ? 'Form check · Looking good' : 'Form check · Arch a little further';
    $('[data-fc-text]', fc).textContent = good
      ? `Upper-back arch ${angle}° of your 20° target. Keep your hips on the seat.`
      : `You are at ${angle}° of your 20° target. Breathe out and lean back gently.`;
    $('[data-fc-bar]', fc).style.width = `${(angle / 20) * 100}%`;
    $('[data-fc-value]', fc).textContent = `${angle}° / 20°`;
  }
  function renderPlayer() {
    const [title, desc] = pl.steps[pl.step];
    $('[data-step-label]', player).textContent = `Step ${pl.step + 1} of ${pl.steps.length}`;
    $('[data-step-title]', player).textContent = title;
    $('[data-step-desc]', player).textContent = desc;
    const bars = $('[data-step-bars]', player);
    bars.innerHTML = pl.steps.map((_, i) => `<span class="${i <= pl.step ? 'is-done' : ''}"></span>`).join('');
    renderPlayerClock();
  }
  function renderPlayerClock() {
    $('[data-player-time]', player).textContent = fmtTime(pl.left);
    const reps = pl.steps[pl.step][3];
    const rep = reps ? Math.min(reps, Math.floor(((pl.total - pl.left) / pl.total) * reps) + 1) : 0;
    $('[data-player-rep]', player).textContent = reps ? `Rep ${rep} of ${reps}` : 'Hold & breathe';
    $('[data-player-arc]', player).style.setProperty('--ring-pct', (pl.left / pl.total) * 100);
  }
  function gotoStep(i) {
    if (i >= pl.steps.length) return finishExercise();
    pl.step = Math.max(0, i);
    pl.left = pl.total = pl.steps[pl.step][2] || 45;
    renderPlayer();
  }
  function finishExercise() {
    const ex = EXERCISES[state.exercise];
    $('[data-complete-name]').textContent = `${state.exercise} completed`;
    $('[data-complete-time]').textContent = `${ex.mins} min`;
    if (ex.yoga) state.yogaDone = true;
    go('exercise-complete');
  }
  enterHooks['exercise-player'] = (screen, name, changed) => {
    if (changed) {
      if (name === 'form-correction' || !EXERCISES[state.exercise]) state.exercise = 'Thoracic Extension Stretch';
      const ex = EXERCISES[state.exercise];
      pl.steps = ex.steps;
      // Live form check needs the band, and only exercises with a measured target support it
      pl.useForm = name === 'form-correction' || (ex.form && state.paired);
      fc.hidden = !pl.useForm;
      $('[data-player-arc]', player).style.setProperty('--ring-color', 'var(--peach)');
      pl.paused = false;
      player.classList.remove('is-paused');
      $('[data-toggle-icon]', player).src = 'assets/player-pause.svg';
      gotoStep(name === 'form-correction' ? 1 : 0);
      clearInterval(pl.timer);
      pl.timer = setInterval(() => {
        if (pl.paused) return;
        pl.left--;
        if (pl.left <= 0) return gotoStep(pl.step + 1);
        renderPlayerClock();
      }, 1000);
      clearInterval(pl.formTimer);
      if (pl.useForm) {
        pl.formTimer = setInterval(() => {
          if (!pl.paused) setForm(Math.round(11 + Math.random() * 9));
        }, 3500);
      }
    }
    if (pl.useForm) setForm(name === 'form-correction' ? 12 : 18);
  };
  leaveHooks['exercise-player'] = () => { clearInterval(pl.timer); clearInterval(pl.formTimer); };
  $('[data-step-prev]', player).addEventListener('click', () => gotoStep(pl.step - 1));
  $('[data-step-next]', player).addEventListener('click', () => gotoStep(pl.step + 1));
  $('[data-player-toggle]', player).addEventListener('click', (e) => {
    pl.paused = !pl.paused;
    player.classList.toggle('is-paused', pl.paused);
    $('[data-toggle-icon]', player).src = pl.paused ? 'assets/icon-play-28.svg' : 'assets/player-pause.svg';
    e.currentTarget.setAttribute('aria-label', pl.paused ? 'Resume' : 'Pause');
  });

  // Exercises overview reflects completed yoga
  enterHooks.exercises = (screen) => {
    const status = $('[data-yoga-status]', screen);
    status.className = 'icon-badge icon-badge--32 ' + (state.yogaDone ? 'icon-badge--green' : 'icon-badge--peach');
    $('img', status).src = state.yogaDone ? 'assets/icon-check-16.svg' : 'assets/icon-play-16.svg';
    $('[data-today-count]', screen).textContent = `${state.yogaDone ? 3 : 2} / 3 today`;
    $('[data-today-bar]', screen).style.width = state.yogaDone ? '100%' : '66%';
  };

  // Library: search + category filter
  const lib = $('[data-screen="exercise-library"]');
  let libFilter = 'All';
  // Library rows come from the same exercise data as everything else
  $('[data-lib-list]', lib).insertAdjacentHTML('afterbegin', withDividers(Object.keys(EXERCISES)));
  function filterLibrary() {
    const q = $('[data-lib-search]', lib).value.trim().toLowerCase();
    const rows = $$('[data-lib-list] .row', lib);
    let shown = 0;
    rows.forEach((r) => {
      const ok = (libFilter === 'All' || r.dataset.tags.includes(libFilter)) && r.textContent.toLowerCase().includes(q);
      r.hidden = !ok;
      if (ok) shown++;
    });
    // show a divider only between visible rows
    $$('[data-lib-list] .divider', lib).forEach((d) => {
      d.hidden = d.previousElementSibling.hidden || !rows.slice(rows.indexOf(d.previousElementSibling) + 1).some((r) => !r.hidden);
    });
    $('[data-lib-empty]', lib).hidden = shown > 0;
  }
  $('[data-lib-search]', lib).addEventListener('input', filterLibrary);
  $('[data-chips="libFilter"]', lib).addEventListener('change', (e) => { libFilter = e.detail; filterLibrary(); });

  // =====================================================================
  // INSIGHTS
  // =====================================================================
  const INSIGHTS = {
    Day: {
      label: 'Today’s score', score: 92, delta: '+4% vs yesterday', time: '2:00 – 3:00 PM today',
      bars: [['9a', 78], ['11a', 88], ['1p', 85], ['3p', 70], ['5p', 90], ['7p', 94], ['9p', 96]],
      activity: [['Sitting', 0.7, '22m'], ['Standing', 0.25, '8m'], ['Bending', 0.12, '4m'], ['Walking', 0.06, '2m']],
    },
    Week: {
      label: 'Average score', score: 87, delta: '+5% vs last week', time: '2:00 – 3:00 PM on weekdays',
      bars: [['M', 76], ['T', 82], ['W', 86], ['T', 80], ['F', 90], ['S', 89], ['S', 92]],
      activity: [['Sitting', 0.8, '2h 10m'], ['Standing', 0.25, '25m'], ['Bending', 0.12, '12m'], ['Walking', 0.06, '8m']],
    },
    Month: {
      label: 'Average score', score: 84, delta: '+3% vs last month', time: 'Weekday afternoons',
      bars: [['W1', 79], ['W2', 82], ['W3', 86], ['W4', 87]],
      activity: [['Sitting', 0.82, '9h 05m'], ['Standing', 0.28, '1h 50m'], ['Bending', 0.1, '48m'], ['Walking', 0.06, '30m']],
    },
  };
  const WEEK_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  // The Insights window lives inside the paired Dashboard
  const insights = $('[data-screen="dashboard"][data-variant="paired"]');
  let period = 'Week';
  function renderInsights() {
    const d = INSIGHTS[period];
    $('[data-score-label]', insights).textContent = d.label;
    $('[data-score-value]', insights).textContent = `${d.score}%`;
    $('[data-score-delta]', insights).textContent = d.delta;
    $('[data-insight-time]', insights).textContent = d.time;
    // Figma bar heights span 44–84px for scores ~76–92: map score → height
    const chart = $('[data-bar-chart]', insights);
    chart.innerHTML = d.bars.map(([l, v], i) =>
      `<button class="bar-col${i === d.bars.length - 1 ? ' is-selected' : ''}" data-i="${i}" aria-label="${l}: ${v}%">
        <span class="bar-col__value" style="height:${Math.round(44 + (v - 76) * 2.5)}px"></span>${l}</button>`).join('');
    $('[data-activity-rows]', insights).innerHTML = d.activity.map(([l, f, t]) =>
      `<div class="meter-row"><span class="meter-row__label" style="width:60px">${l}</span>
        <div class="bar bar--8" style="width:170px; flex-shrink:0"><div class="bar__fill" style="width:${f * 100}%"></div></div>
        <span class="meter-row__value">${t}</span></div>`).join('');
  }
  $('[data-bar-chart]', insights).addEventListener('click', (e) => {
    const col = e.target.closest('.bar-col');
    if (!col) return;
    const d = INSIGHTS[period];
    const [l, v] = d.bars[col.dataset.i];
    $$('.bar-col', insights).forEach((c) => c.classList.toggle('is-selected', c === col));
    const name = period === 'Week' ? WEEK_NAMES[col.dataset.i]
      : period === 'Day' ? `Around ${l.replace('a', ' AM').replace('p', ' PM')}`
      : `Week ${l.slice(1)}`;
    $('[data-score-label]', insights).textContent = `${name} score`;
    $('[data-score-value]', insights).textContent = `${v}%`;
  });
  const recentSessions = [
    { when: 'Today · 09:40', mins: 35, alerts: 2, score: 91 },
    { when: 'Yesterday · 13:05', mins: 42, alerts: 4, score: 88 },
    { when: 'Mon · 10:15', mins: 28, alerts: 3, score: 84 },
  ];
  function renderRecent() {
    $('[data-recent-sessions]', insights).innerHTML = recentSessions.slice(0, 3).map((r) =>
      `<button class="row row--link" data-go="session-detail">
        <span class="score-chip${r.score < 80 ? ' score-chip--warn' : ''}">${r.score}%</span>
        <span class="row__text"><span class="row__title">${r.when}</span><span class="row__sub">${r.mins} min · ${r.alerts} alert${r.alerts === 1 ? '' : 's'}</span></span>
        <img src="assets/icon-chevron.svg" width="20" height="20" alt="" /></button>`).join('<div class="divider"></div>');
  }
  enterHooks.dashboard = (screen) => {
    const greeting = $('[data-greeting]', screen);
    if (greeting) {
      const hr = new Date().getHours();
      const raw = getProfile().fullName.trim().split(/\s+/)[0] || 'there';
      const first = raw[0].toUpperCase() + raw.slice(1);
      greeting.textContent = `${hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening'}, ${first}`;
    }
    if (screen.dataset.variant !== 'paired') return;
    const goal = parseInt(getProfile().goal, 10) || 15;
    const done = Math.min(goal, 10);
    $('[data-goal-ex]', screen).textContent = `${done} / ${goal} min`;
    $('[data-goal-ex-bar]', screen).style.width = `${(done / goal) * 100}%`;
    $('[data-goals-done]', screen).textContent = `${done >= goal ? 2 : 1} of 3 done`;
    renderRecent();
  };

  $('[data-chips="period"]', insights).addEventListener('change', (e) => { period = e.detail; renderInsights(); });
  renderInsights();

  // Session detail: tap a timeline segment to read it
  const tl = $('[data-timeline]');
  tl.addEventListener('click', (e) => {
    const seg = e.target.closest('.tl');
    if (!seg) return;
    $$('.tl', tl).forEach((s) => s.classList.toggle('is-active', s === seg));
    $('[data-tl-readout]').textContent = seg.title;
  });

  // Share with physio
  $('[data-download-report]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.textContent = 'Preparing report…';
    await wait(1200);
    btn.textContent = 'Download PDF Report';
    toast('PDF report ready (prototype)');
  });
  $('[data-copy-secure]').addEventListener('click', async () => {
    const link = `https://unslouch.example/share/${Math.random().toString(36).slice(2, 8)}`;
    try { await navigator.clipboard.writeText(link); toast('Secure link copied'); }
    catch { toast('Secure link created'); }
  });

  // =====================================================================
  // PROFILE & SETTINGS
  // =====================================================================
  const profileDefaults = { fullName: 'Alex Rivera', email: 'alex.rivera@unslouch.com', scoliosis: 'Thoracic', goal: '15 min' };
  const getProfile = () => ({ ...profileDefaults, ...state.profile });
  const selectChip = (group, label) => {
    $$('.app-chip, .chip', group).forEach((c) => {
      const on = c.textContent.trim() === label;
      c.classList.toggle('is-selected', on);
      c.setAttribute('aria-checked', on);
    });
  };

  enterHooks.profile = (screen) => {
    const p = getProfile();
    $('[data-bind="fullName"]', screen).textContent = p.fullName;
    $('[data-bind="email"]', screen).textContent = p.email;
    const status = $('[data-profile-status]', screen);
    status.className = 'pill ' + (state.paired ? 'pill--green' : 'pill--glass-strong');
    $('img', status).hidden = !state.paired;
    $('span', status).textContent = state.paired ? 'Connected' : 'Not connected';
    $('[data-profile-battery]', screen).textContent = state.paired ? 'Battery: 85%' : 'No band paired';
    const btn = $('[data-profile-device-btn]', screen);
    btn.textContent = state.paired ? 'Manage Device' : 'Pair Device';
    btn.dataset.go = state.paired ? 'manage-device' : 'pairing';
  };
  enterHooks.settings = () => {
    $('[data-device-label]').textContent = state.paired ? 'Unslouch Band · 85%' : 'Not paired';
  };
  $('[data-sync-switch]').addEventListener('toggle', (e) => {
    $('[data-sync-label]').textContent = e.detail ? 'Automatic' : 'Manual';
  });

  // Edit profile
  const editForm = $('[data-form="edit-profile"]');
  enterHooks['edit-profile'] = () => {
    $$('.is-invalid', editForm).forEach(clearFieldError);
    const p = getProfile();
    editForm.fullName.value = p.fullName;
    editForm.email.value = p.email;
    selectChip($('[data-chips="scoliosis"]', editForm), p.scoliosis);
    selectChip($('[data-chips="goal"]', editForm), p.goal);
  };
  editForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const nameOk = setFieldError(editForm.fullName, editForm.fullName.value.trim() ? null : 'Name is required');
    if (![nameOk, validateEmail(editForm.email)].every(Boolean)) return;
    state.profile = {
      ...getProfile(),
      fullName: editForm.fullName.value.trim(),
      email: editForm.email.value.trim(),
      scoliosis: $('[data-chips="scoliosis"] .is-selected', editForm)?.textContent,
      goal: $('[data-chips="goal"] .is-selected', editForm)?.textContent,
    };
    store.set('profile', state.profile);
    toast('Profile saved');
    back();
  });
  $('[data-avatar-input]').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const img = $('[data-avatar] img');
    img.src = URL.createObjectURL(file);
    const pimg = $('[data-profile-avatar] img');
    [img, pimg].forEach((im) => {
      im.src = img.src;
      im.classList.add('is-photo');
      im.removeAttribute('width');
      im.removeAttribute('height');
    });
    toast('Photo updated');
  });

  // Manage device
  enterHooks['manage-device'] = () => {
    const d = $('[data-baseline="date"]').textContent.replace('Calibrated', 'Last calibrated');
    $('[data-baseline-label]').textContent = d;
  };
  const vib = $('[data-vibration]');
  const syncRange = (r) => r.style.setProperty('--pct', `${((r.value - r.min) / (r.max - r.min)) * 100}%`);
  vib.addEventListener('input', () => syncRange(vib));
  syncRange(vib);
  $('[data-test-vibration]').addEventListener('click', () => {
    const icon = $('[data-band-icon]');
    icon.classList.remove('shake');
    void icon.offsetWidth; // restart animation
    icon.classList.add('shake');
    if (navigator.vibrate) navigator.vibrate(Math.round(100 + vib.value * 3));
    toast(`Band vibrated at ${vib.value}% strength`);
  });
  $('[data-unpair]').addEventListener('click', () => {
    setPaired(false);
    toast('Unslouch Band unpaired');
    go('device-unpaired', { replace: true });
  });

  // Alert settings
  const SENS = ['Low', 'Medium', 'High'];
  const sens = $('[data-sensitivity]');
  sens.addEventListener('input', () => {
    syncRange(sens);
    $('[data-sens-value]').textContent = SENS[sens.value];
  });
  syncRange(sens);
  $('[data-browser-notif]').addEventListener('toggle', async (e) => {
    if (e.detail && 'Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
  });
  $('[data-save-alerts]').addEventListener('click', () => {
    const delay = $('[data-chips="alertDelay"] .is-selected', $('[data-screen="alert-settings"]')).textContent.replace(' sec', ' s');
    const level = SENS[sens.value];
    $('[data-alert-summary]').textContent = `${delay} delay · ${level} sensitivity`;
    $('[data-sens-label]').textContent = level;
    $('[data-sens-bar]').style.width = `${(Number(sens.value) + 1) * 33.3}%`;
    toast('Alert settings saved');
    back();
  });

  // Reminders & language
  const remScreen = $('[data-screen="reminders"]');
  $('[data-reminders-switch]').addEventListener('toggle', (e) => $('[data-reminder-body]').classList.toggle('is-off', !e.detail));
  $('[data-chips="reminderMode"]', remScreen).addEventListener('change', (e) => {
    const smart = e.detail === 'Smart timing';
    $('[data-smart-note]').hidden = !smart;
    $('[data-next-reminder]').textContent = smart ? '≈ 19:10 today' : '19:00 today';
  });
  $('[data-days]').addEventListener('click', (e) => {
    const d = e.target.closest('.day');
    if (!d) return;
    const on = !d.classList.contains('is-on');
    d.classList.toggle('is-on', on);
    d.setAttribute('aria-pressed', on);
  });
  $('[data-save-reminders]').addEventListener('click', () => {
    const smart = $('[data-chips="reminderMode"] .is-selected', remScreen).textContent === 'Smart timing';
    const on = $('[data-reminders-switch]').getAttribute('aria-pressed') === 'true';
    $('[data-reminder-summary]').textContent = !on ? 'Off' : smart ? 'Smart timing · around 19:10' : 'Fixed time · 19:00';
    $('[data-language-label]').textContent = $('[data-chips="language"] .is-selected', remScreen).textContent;
    toast('Reminders saved');
    back();
  });

  // Unslouch Plus
  $('[data-plans]').addEventListener('click', (e) => {
    const plan = e.target.closest('.plan');
    if (!plan) return;
    $$('.plan', e.currentTarget).forEach((p) => {
      p.classList.toggle('is-selected', p === plan);
      p.setAttribute('aria-checked', p === plan);
    });
  });
  $('[data-start-trial]').addEventListener('click', () => {
    const plan = $('.plan.is-selected').dataset.plan;
    $('[data-plus-label]').textContent = `Free trial active · ${plan}`;
    toast('7-day free trial started');
    go('settings');
  });

  // Log out
  // Logging out disconnects the band, so the next person starts at "Connect Your Device"
  $('[data-logout]').addEventListener('click', () => { setPaired(false); toast('Logged out'); go('welcome'); });

  // =====================================================================
  // Button ripple (material-style press feedback)
  // =====================================================================
  const RIPPLE = '.btn, .app-btn, .chip, .app-chip, .day, .plan, .nav-tab, .card-link, .row--link, button.icon-badge, button.pill, .status-pill';
  app.addEventListener('pointerdown', (e) => {
    const el = e.target.closest(RIPPLE);
    if (!el || el.disabled || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.classList.add('ripple-host');
    const r = el.getBoundingClientRect();
    const size = Math.max(r.width, r.height) * 2.2;
    const dot = document.createElement('span');
    dot.className = 'ripple';
    dot.style.cssText = `width:${size}px;height:${size}px;left:${e.clientX - r.left - size / 2}px;top:${e.clientY - r.top - size / 2}px`;
    el.appendChild(dot);
    dot.addEventListener('animationend', () => dot.remove());
  });

  // @@NEXT_HOOKS@@

  // =====================================================================
  // Screen picker (prototype helper, outside the phone)
  // =====================================================================
  const GROUPS = [
    ['Auth', ['welcome', 'signin', 'register', 'forgot', 'check-email', 'reset-password', 'profile-setup', 'all-set']],
    ['Home', ['home']],
    ['Device & Calibration', ['pairing', 'pairing-failed', 'calib-intro', 'calib-measuring', 'calib-complete', 'device-alerts', 'device-unpaired', 'browser-unsupported']],
    ['Session & Alerts', ['live-session', 'slouch-alert', 'false-alarm', 'session-summary', 'notifications', 'movement-break']],
    ['Exercises', ['exercises', 'exercise-detail', 'exercise-player', 'form-correction', 'exercise-complete', 'exercise-library', 'yoga-session']],
    ['Dashboard', ['dashboard', 'session-detail', 'share-physio']],
    ['Profile & Settings', ['profile', 'settings', 'edit-profile', 'manage-device', 'alert-settings', 'reminders', 'unslouch-plus']],
  ];
  const MENU_LABELS = {
    home: 'Home (new / paired)',
    dashboard: 'Dashboard (no band / first session / full)',
    'slouch-alert': '↳ Slouch Alert',
    'false-alarm': '↳ Report False Alarm',
    'exercise-player': 'Exercise Player – Good Form',
    'form-correction': '↳ Form Correction',
  };
  const menu = document.createElement('aside');
  menu.className = 'screen-menu';
  menu.setAttribute('aria-label', 'Prototype screens');
  GROUPS.forEach(([group, names]) => {
    const present = names.filter((n) => screens.some((s) => matches(s, n)));
    if (!present.length) return;
    const h = document.createElement('h2');
    h.textContent = group.toUpperCase();
    menu.appendChild(h);
    present.forEach((n) => {
      const s = screens.find((x) => matches(x, n));
      const b = document.createElement('button');
      b.textContent = MENU_LABELS[n] || s.dataset.title || $('h1', s)?.textContent || n;
      b.dataset.menu = n;
      b.addEventListener('click', () => { bypassGuards = true; go(n); });
      menu.appendChild(b);
    });
  });
  document.body.appendChild(menu);
  function updateMenu(name) {
    $$('[data-menu]', menu).forEach((b) => b.classList.toggle('is-current', b.dataset.menu === name));
  }

  render();
})();
