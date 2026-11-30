(function () {
  'use strict';

  const CONFIG = window.UCA_TICKETERA_CONFIG;
  const STORAGE = CONFIG.contract.storageKeys;
  const QUOTA_MINUTES = CONFIG.contract.monthlyHoursIncluded * 60;
  const MAX_CARRY_MINUTES = CONFIG.contract.maxCarryoverHours * 60;

  /* ========================================================================
   * ICONOS SVG LINEALES (SIN EMOJIS)
   * ======================================================================== */
  const CATEGORY_ICONS = {
    headset: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"></path><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"></path>',
    window: '<rect x="3" y="4" width="18" height="16" rx="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><circle cx="6.5" cy="6.5" r="0.65" fill="currentColor" stroke="none"></circle><circle cx="9.2" cy="6.5" r="0.65" fill="currentColor" stroke="none"></circle><circle cx="11.9" cy="6.5" r="0.65" fill="currentColor" stroke="none"></circle>',
    search: '<circle cx="11" cy="11" r="7.5"></circle><line x1="20.5" y1="20.5" x2="16.3" y2="16.3"></line>',
    link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>',
    bars: '<rect x="4" y="13" width="3.5" height="7" rx="0.5"></rect><rect x="10.25" y="9" width="3.5" height="11" rx="0.5"></rect><rect x="16.5" y="4" width="3.5" height="16" rx="0.5"></rect>'
  };

  /* ========================================================================
   * ESTADO DE LA APLICACIÓN
   * ======================================================================== */
  const isStaticPreview = location.protocol === 'file:' || /(^|\.)github\.io$/i.test(location.hostname) || location.search.includes('preview=local');
  const online = !isStaticPreview;

  let signedUser = null;
  let demoRole = readDemoRole();
  let csrf = '';
  let sharedTickets = [];
  let openingBalances = {};
  let balanceAdjustments = [];
  let areaCatalog = [...CONFIG.baseResponsibleAreas];
  let contractStart = null;
  let canViewReport = true;

  let currentView = 'dashboard';
  let currentFilter = 'todos';
  let activeMonth = getDefaultMonth();
  let requestKey = null;
  let createdTicketDraft = null;
  let pendingAttachments = [];
  let attachmentSeq = 0;
  let toastTimer = null;

  let lastDrawerTrigger = null;
  let savedPortalScrollY = 0;
  let drawerState = createEmptyDrawerState();

  function readDemoRole() {
    if (online) return 'admin';
    try {
      const param = new URLSearchParams(location.search).get('role');
      if (param && ['admin', 'el_derecho', 'sistemas_uca'].includes(param)) return param;
      const saved = localStorage.getItem(STORAGE.demoRole);
      if (saved && ['admin', 'el_derecho', 'sistemas_uca'].includes(saved)) return saved;
    } catch {}
    return 'admin';
  }

  function createEmptyDrawerState() {
    return {
      ticketId: null,
      version: null,
      reviewFrame: 'mantenimiento',
      reviewMaintPriority: '',
      reviewMaintResponsibles: [],
      reviewDerivAreas: [],
      reviewDerivReason: '',
      reviewCustomAreaOpen: false,
      reviewCustomAreaDraft: '',
      mgmtStatus: 'En ejecución',
      mgmtPriority: '',
      mgmtCategory: 'gestion_soporte',
      mgmtResponsibles: [],
      mgmtWaitReason: '',
      mgmtCustomAreaOpen: false,
      mgmtCustomAreaDraft: '',
      updVisibility: 'internal',
      updText: '',
      updWorkDate: argentinaNow().slice(0, 10),
      updHours: '0',
      updMinutes: '0',
      updAttachments: [],
      updOperationKey: null,
      activeInlinePanel: null,
      cancelReason: '',
      finalizeResult: '',
      finalizeAttachment: null,
      finalizeOperationKey: null,
      correctDate: '',
      correctHours: '0',
      correctMinutes: '0',
      correctReason: '',
      pendingExitAction: null,
      conflictDetected: false,
      blockError: '',
      isBusy: false
    };
  }

  function getDefaultMonth() {
    const nowMonth = argentinaNow().slice(0, 7);
    if (online) return nowMonth;
    return inTerm(nowMonth, CONFIG.demoStartMonth) ? nowMonth : '2026-11';
  }

  /* ========================================================================
   * UTILIDADES DE FORMATO, FECHAS, ÁREAS Y NORMALIZACIÓN
   * ======================================================================== */
  function argentinaNow() {
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23'
    }).formatToParts(new Date());
    const v = Object.fromEntries(parts.map(p => [p.type, p.value]));
    return v.year + '-' + v.month + '-' + v.day + 'T' + v.hour + ':' + v.minute;
  }

  function cleanAreaName(name) {
    return String(name || '').replace(/\s+/g, ' ').trim();
  }

  function normalizeAreaKey(name) {
    return cleanAreaName(name)
      .toLocaleLowerCase('es-AR')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function formatAreaList(areas) {
    const clean = (areas || []).map(cleanAreaName).filter(Boolean);
    if (clean.length === 0) return 'Pendiente de asignación';
    if (clean.length === 1) return clean[0];
    if (clean.length === 2) return `${clean[0]} y ${clean[1]}`;
    return `${clean.slice(0, -1).join(', ')} y ${clean[clean.length - 1]}`;
  }

  function roundHours(num) {
    return Math.round((Number(num) || 0) * 100) / 100;
  }

  function formatDurationHuman(totalMinutes) {
    const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h > 0 && m > 0) return `${h} h ${m} min`;
    if (h > 0) return `${h} h`;
    if (m > 0) return `${m} min`;
    return '0 h';
  }

  function formatHoursFromMinutes(totalMinutes) {
    const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
    if (mins === 0) return '0 h';
    if (mins % 60 === 0) return `${mins / 60} h`;
    if ((mins * 100) % 60 === 0) {
      return `${(mins / 60).toFixed(2).replace(/0$/, '').replace('.', ',')} h`;
    }
    return formatDurationHuman(mins);
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }

  function readStorage(key) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      throw new Error('No se pudo leer el almacenamiento local. Revisá los datos del navegador.');
    }
  }

  function writeStorage(key, value) {
    try {
      if (value === null || value === undefined) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch {
      throw new Error('El navegador no pudo guardar los datos locales. Revisá el almacenamiento disponible.');
    }
  }

  function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function formatMonthLabel(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || '';
    const [year, month] = monthKey.split('-').map(Number);
    const months = [
      'ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO',
      'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'
    ];
    return `${months[month - 1] || ''} ${year}`;
  }

  function formatDateTime(dateStr) {
    if (!dateStr) return 'Pendiente';
    try {
      const d = new Date(dateStr.length === 10 ? `${dateStr}T12:00` : dateStr);
      if (Number.isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  }

  function formatTimelineDateTime(dateStr) {
    if (!dateStr) return '';
    try {
      const d = new Date(dateStr.length === 10 ? `${dateStr}T12:00` : dateStr);
      if (Number.isNaN(d.getTime())) return dateStr;
      const datePart = d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
      const timePart = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      return `${datePart}, ${timePart}`;
    } catch {
      return dateStr;
    }
  }

  function formatShortDate(dateStr) {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr.length === 10 ? `${dateStr}T12:00` : dateStr);
      if (Number.isNaN(d.getTime())) return dateStr;
      return d.toLocaleDateString('es-AR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      });
    } catch {
      return dateStr;
    }
  }

  function showToast(msg) {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toastMsg');
    if (!toast || !toastMsg) return;
    toastMsg.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 3600);
  }

  function resolveCategoryId(catId) {
    if (!catId) return CONFIG.serviceCategories[0].id;
    const mapped = (CONFIG.legacyCategoryMap && CONFIG.legacyCategoryMap[catId]) || catId;
    return CONFIG.serviceCategories.some(c => c.id === mapped)
      ? mapped
      : CONFIG.serviceCategories[0].id;
  }

  function getCategoryMeta(catId) {
    const resolved = resolveCategoryId(catId);
    return CONFIG.serviceCategories.find(c => c.id === resolved) || CONFIG.serviceCategories[0];
  }

  function getPriorityMeta(prioId) {
    if (!prioId) return null;
    return CONFIG.priorities.find(p => p.id === prioId) || null;
  }

  function normalizeTicketStatus(status) {
    return status || 'Pendiente de revisión';
  }

  function getStatusMeta(statusId) {
    const norm = normalizeTicketStatus(statusId);
    return CONFIG.statuses.find(s => s.id === norm) || CONFIG.statuses[0];
  }

  function statusTextClass(statusId) {
    return getStatusMeta(statusId).badgeClass.replace(/^status-/, 'status-text-');
  }

  function prioTextClass(prioId) {
    const meta = getPriorityMeta(prioId);
    return meta ? meta.badgeClass.replace(/^prio-/, 'prio-text-') : 'prio-text-pending';
  }

  function isActiveStatus(status) {
    return ['Pendiente de revisión', 'En ejecución', 'En espera'].includes(normalizeTicketStatus(status));
  }

  function isSystemsTicket(ticket) {
    if (!ticket) return false;
    if (ticket.involvesAwsOrBackups) return true;
    const allAreas = [...(ticket.responsibles || []), ...(ticket.derivationAreas || [])];
    return allAreas.some(a => normalizeAreaKey(a) === 'sistemas uca');
  }

  /* ========================================================================
   * TEMA CLARO / OSCURO (SYNC <meta name="color-scheme"> + MULTI-TAB)
   * ======================================================================== */
  function getEffectiveTheme() {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const content = meta ? meta.content.trim() : 'light';
    if (content === 'dark' || content === 'light') return content;
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function applyColorScheme(scheme, persist = false) {
    const meta = document.querySelector('meta[name="color-scheme"]');
    const target = scheme || 'light';
    if (meta) meta.content = target;
    if (target === 'dark' || target === 'light') {
      document.documentElement.setAttribute('data-theme', target);
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    if (persist) {
      try {
        if (target === 'light dark') localStorage.removeItem(STORAGE.theme);
        else localStorage.setItem(STORAGE.theme, target);
      } catch {}
    }
  }

  function toggleTheme() {
    applyColorScheme(getEffectiveTheme() === 'dark' ? 'light' : 'dark', true);
  }

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE.theme) {
      applyColorScheme(e.newValue || 'light', false);
    }
  });

  /* ========================================================================
   * TOGGLETIPS ACCESIBLES (interestfor + popover="hint" + FALLBACKS)
   * ======================================================================== */
  const ownedToggletipTriggers = new WeakSet();

  function wireInterestToggletips(root = document) {
    const normalizeText = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const accessibleName = (el) => {
      const labelledBy = el.getAttribute('aria-labelledby');
      if (labelledBy) {
        return normalizeText(labelledBy.split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' '));
      }
      if (el.hasAttribute('aria-label')) return normalizeText(el.getAttribute('aria-label'));
      return normalizeText(el.textContent || el.getAttribute('title') || '');
    };

    root.querySelectorAll('[interestfor]').forEach(trigger => {
      const targetId = trigger.getAttribute('interestfor');
      const tip = targetId ? document.getElementById(targetId) : null;
      if (!tip || tip.getAttribute('popover') !== 'hint') return;

      const tipText = normalizeText(tip.textContent);
      const triggerName = accessibleName(trigger);
      if (tipText && triggerName && tipText.toLowerCase() === triggerName.toLowerCase()) return;

      if (!tip.hasAttribute('role')) tip.setAttribute('role', 'tooltip');

      if (!triggerName) {
        if (!trigger.hasAttribute('aria-labelledby')) trigger.setAttribute('aria-labelledby', targetId);
      } else if (trigger.getAttribute('popovertarget') === targetId || trigger.getAttribute('commandfor') === targetId) {
        if (!trigger.hasAttribute('aria-expanded')) {
          const isOpen = tip.matches?.(':popover-open') || tip.classList.contains(':popover-open');
          trigger.setAttribute('aria-expanded', String(Boolean(isOpen)));
          ownedToggletipTriggers.add(trigger);
        }
      } else if (!trigger.hasAttribute('aria-describedby')) {
        trigger.setAttribute('aria-describedby', targetId);
      }
    });
  }

  function initToggletips() {
    wireInterestToggletips(document);

    document.addEventListener('toggle', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement) || !target.id) return;
      const open = event.newState === 'open';
      document.querySelectorAll(`[interestfor="${CSS.escape(target.id)}"]`).forEach(trigger => {
        if (ownedToggletipTriggers.has(trigger)) {
          trigger.setAttribute('aria-expanded', String(open));
        }
        trigger.classList.toggle('interest-source', open);
      });
      target.classList.toggle('interest-target', open);
    }, true);

    const supportsPopover = Object.hasOwn(HTMLElement.prototype, 'popover');
    if (supportsPopover) {
      const probe = document.createElement('div');
      probe.popover = 'hint';
      if (probe.popover !== 'hint') {
        document.addEventListener('beforetoggle', (event) => {
          const target = event.target;
          if (!(target instanceof HTMLElement) || !target.id) return;
          const isToggletip = target.getAttribute('popover') === 'hint'
            && document.querySelector(`[popovertarget="${CSS.escape(target.id)}"]`);
          if (event.newState === 'open' && isToggletip) {
            target.popover = 'auto';
          }
        }, true);
      }
    }

    if ('interestForElement' in HTMLButtonElement.prototype) return;

    document.querySelectorAll('[interestfor]').forEach(trigger => {
      const targetId = trigger.getAttribute('interestfor');
      const tip = targetId ? document.getElementById(targetId) : null;
      if (!tip) return;

      let showTimer = null;
      let hideTimer = null;
      let pointerInside = false;
      let pinnedByClick = false;

      const isOpen = () => supportsPopover
        ? tip.matches(':popover-open')
        : tip.classList.contains(':popover-open');

      const openTip = () => {
        clearTimeout(hideTimer);
        if (isOpen()) return;
        if (supportsPopover) {
          try { tip.showPopover({ source: trigger }); }
          catch { try { tip.showPopover(); } catch {} }
        } else {
          tip.classList.add(':popover-open');
          trigger.setAttribute('aria-expanded', 'true');
          trigger.classList.add('interest-source');
        }
      };

      const closeTip = () => {
        clearTimeout(showTimer);
        if (!isOpen()) return;
        if (supportsPopover) {
          try { tip.hidePopover(); } catch {}
        } else {
          tip.classList.remove(':popover-open');
          trigger.setAttribute('aria-expanded', 'false');
          trigger.classList.remove('interest-source');
        }
      };

      const scheduleShow = () => {
        clearTimeout(hideTimer);
        clearTimeout(showTimer);
        showTimer = setTimeout(openTip, 150);
      };

      const scheduleHide = () => {
        clearTimeout(showTimer);
        clearTimeout(hideTimer);
        if (pinnedByClick) return;
        hideTimer = setTimeout(() => {
          if (!pointerInside && document.activeElement !== trigger) closeTip();
        }, 160);
      };

      trigger.addEventListener('pointerenter', () => { pointerInside = true; scheduleShow(); });
      trigger.addEventListener('pointerleave', () => { pointerInside = false; scheduleHide(); });
      trigger.addEventListener('focus', scheduleShow);
      trigger.addEventListener('blur', () => { pinnedByClick = false; scheduleHide(); });

      tip.addEventListener('pointerenter', () => { pointerInside = true; clearTimeout(hideTimer); });
      tip.addEventListener('pointerleave', () => { pointerInside = false; scheduleHide(); });

      trigger.addEventListener('click', () => {
        pinnedByClick = true;
        openTip();
      });

      document.addEventListener('pointerdown', (e) => {
        if (!trigger.contains(e.target) && !tip.contains(e.target)) {
          pinnedByClick = false;
          if (!supportsPopover && isOpen()) closeTip();
        }
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isOpen()) {
          pinnedByClick = false;
          closeTip();
        }
      });
    });
  }

  /* ========================================================================
   * AUTENTICACIÓN, ROLES Y AISLAMIENTO DE PRIVACIDAD
   * ======================================================================== */
  const sessionEvents = online && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('elderecho-ticketera-session')
    : null;
  if (sessionEvents) sessionEvents.onmessage = () => location.reload();
  window.addEventListener('pageshow', (event) => {
    if (online && event.persisted) location.reload();
  });

  const activeRole = () => (online ? signedUser?.role : demoRole);
  const canManage = () => activeRole() === 'admin';
  const isUcaRole = () => activeRole() === 'el_derecho';
  const isSystems = () => activeRole() === 'sistemas_uca';
  const isReportAllowed = () => !isSystems() && (!online || (Boolean(signedUser) && canViewReport));

  function clearPrivateView() {
    signedUser = null;
    csrf = '';
    sharedTickets = [];
    openingBalances = {};
    balanceAdjustments = [];
    contractStart = null;
    canViewReport = !online;
    drawerState = createEmptyDrawerState();
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    [
      'ticketsGrid', 'drawerDynamicContent', 'drawerHeaderMeta', 'drawerFooter',
      'reportTableBody', 'reportSummaryGrid', 'successDetailsBox', 'balanceAdjustHistoryList'
    ].forEach(id => document.getElementById(id)?.replaceChildren());
    document.getElementById('navTicketCount').textContent = '0';
    document.getElementById('loginPass').value = '';
    document.getElementById('searchTicketsInput').value = '';
    document.getElementById('drawerTicketTitle').textContent = 'Detalle del Ticket';
    document.getElementById('toastMsg').textContent = '';
    document.getElementById('successTicketId').textContent = '';
    resetTicketForm();
    syncAuthUI();
  }

  async function request(endpoint, method = 'GET', data) {
    let res;
    try {
      res = await fetch(endpoint, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: data === undefined ? undefined : JSON.stringify(data)
      });
    } catch {
      throw new Error('Sin conexión. Revisá la red y reintentá la operación.');
    }
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.success) {
      if (res.status === 401 && signedUser) clearPrivateView();
      const err = new Error(result.error || 'El servidor no confirmó la operación.');
      err.status = res.status;
      throw err;
    }
    return result;
  }

  async function uploadSingleAttachmentOnline(ticketId, item, options = {}) {
    const formData = new FormData();
    formData.append('ticketId', ticketId);
    formData.append('mode', options.mode || 'creation');
    if (options.mode === 'creation') formData.append('fileKey', item.localId);
    if (options.operationKey) formData.append('operationKey', options.operationKey);
    if (options.visibility) formData.append('visibility', options.visibility);
    formData.append('images[]', item.file, item.name);

    let res;
    try {
      res = await fetch(CONFIG.auth.attachmentsEndpoint, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-CSRF-Token': csrf },
        body: formData
      });
    } catch {
      throw new Error(`No hubo conexión al subir "${item.name}".`);
    }
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.success || !result.attachments?.[0]) {
      throw new Error(result.error || `No se pudo guardar "${item.name}".`);
    }
    return result.attachments[0];
  }

  async function loadSharedTickets() {
    const identity = csrf;
    const result = await request(CONFIG.auth.ticketsEndpoint);
    if (!identity || csrf !== identity) throw new Error('La sesión cambió. Volvé a ingresar.');
    sharedTickets = result.tickets || [];
    openingBalances = result.carryover || {};
    balanceAdjustments = result.balanceAdjustments || [];
    contractStart = result.startMonth || null;
    if (Array.isArray(result.areaCatalog) && result.areaCatalog.length > 0) {
      areaCatalog = result.areaCatalog;
    }
    if (typeof result.canViewReport === 'boolean') {
      canViewReport = result.canViewReport;
    }
  }

  async function startSession(result) {
    csrf = result.csrf;
    signedUser = result.user;
    canViewReport = typeof result.canViewReport === 'boolean'
      ? result.canViewReport
      : result.user?.role === 'admin' || result.user?.role === 'el_derecho';
    try {
      await loadSharedTickets();
    } catch (error) {
      clearPrivateView();
      throw error;
    }
    currentFilter = 'todos';
    syncFilterButtons();
    syncAuthUI();
    updateNavCounter();
    switchView(canManage() || isSystems() ? 'dashboard' : 'newTicket');
  }

  function syncAuthUI() {
    const ready = !online || Boolean(signedUser);
    document.body.classList.toggle('session-pending', !ready);
    document.body.classList.toggle('karin-view', canManage());
    document.body.classList.toggle('uca-view', isUcaRole());
    document.body.classList.toggle('systems-view', isSystems());
    document.body.classList.toggle('readonly-view', !canManage());
    document.body.classList.toggle('report-hidden', !isReportAllowed());

    document.getElementById('viewLogin').classList.toggle('active', !ready);
    document.getElementById('mainNavTabs').style.display = ready ? 'flex' : 'none';

    const sessionWrap = document.getElementById('userSessionWrap');
    const demoSelect = document.getElementById('demoProfileSwitch');
    const logoutBtn = document.getElementById('logoutBtn');
    const nameEl = document.getElementById('userNameDisplay');

    if (online) {
      sessionWrap.style.display = signedUser ? 'flex' : 'none';
      demoSelect.hidden = true;
      logoutBtn.hidden = false;
      nameEl.textContent = signedUser?.name || '';
    } else {
      sessionWrap.style.display = 'flex';
      demoSelect.hidden = false;
      demoSelect.value = demoRole;
      logoutBtn.hidden = true;
      nameEl.textContent = demoRole === 'admin'
        ? 'Karín'
        : demoRole === 'el_derecho'
          ? 'María González (UCA)'
          : 'Sistemas UCA';
    }

    if (!ready) {
      document.querySelectorAll('.view-section:not(#viewLogin)').forEach(el => el.classList.remove('active'));
    }

    // Si Karín está en el perfil actual y estaba seleccionado Generar Ticket, redirigir al Portal con Todos
    if (ready && (canManage() || isSystems()) && currentView === 'newTicket') {
      currentFilter = 'todos';
      syncFilterButtons();
      currentView = 'dashboard';
    }

    // Si UCA tenía seleccionado el filtro exclusivo de Karín, volver a Todos
    if (!canManage() && currentFilter === 'pendientes') {
      currentFilter = 'todos';
      syncFilterButtons();
    }
  }

  /* ========================================================================
   * SANITIZACIÓN POR PERFIL (PRODUCE EL MISMO AISLAMIENTO EN MODO LOCAL)
   * ======================================================================== */
  function extractWorkEntries(ticket) {
    if (Array.isArray(ticket.workEntries) && ticket.workEntries.length > 0) {
      return ticket.workEntries;
    }
    const rows = [];
    const timeline = [...(ticket.timeline || [])].reverse();
    for (const entry of timeline) {
      const mins = Number(entry.durationMinutes) || 0;
      const corrections = entry.corrections || [];
      if (mins > 0 || corrections.length > 0) {
        rows.push({
          id: entry.id,
          workDate: entry.workDate || (entry.createdAt || '').slice(0, 10),
          durationMinutes: mins,
          category: resolveCategoryId(entry.workCategory || ticket.category),
          responsibles: entry.workResponsibles || ticket.responsibles || [],
          billingMode: entry.workBillingMode || ticket.billingMode || 'bolsa',
          quoteRef: ticket.separateQuoteRef || '',
          visibility: entry.visibility || 'public',
          description: entry.text || '',
          authorName: entry.authorName || 'Karín',
          createdAt: entry.createdAt || '',
          corrections
        });
      }
    }
    // En la demo los partes anteriores y las actualizaciones viven en colecciones distintas.
    const legacyLogs = (ticket.workLogs || []).filter(log => Number(log.hours) > 0);
    for (const [index, log] of legacyLogs.entries()) {
      rows.push({
        id: 'legacy-' + index,
        workDate: log.date || (ticket.createdAt || '').slice(0, 10),
        durationMinutes: Math.round(Number(log.hours) * 60),
        category: resolveCategoryId(log.category || ticket.originalCategory || ticket.category),
        responsibles: log.assignee ? [log.assignee] : ticket.responsibles || [],
        billingMode: log.billingMode || ticket.billingMode || 'bolsa',
        quoteRef: log.quoteRef || '',
        visibility: log.visibility || 'public',
        description: log.description || 'Trabajo de soporte registrado',
        corrections: []
      });
    }
    if (!legacyLogs.length && Number(ticket.hoursLogged) > 0) {
      rows.push({
        id: 'legacy-base',
        workDate: (ticket.createdAt || '').slice(0, 10),
        durationMinutes: Math.round(Number(ticket.hoursLogged) * 60),
        category: resolveCategoryId(ticket.category),
        responsibles: ticket.responsibles || [],
        billingMode: ticket.billingMode || 'bolsa',
        quoteRef: ticket.separateQuoteRef || '',
        visibility: 'public',
        description: 'Registro anterior · fecha de alta',
        authorName: 'Karín',
        createdAt: ticket.createdAt || '',
        corrections: []
      });
    }
    return rows;
  }

  function sanitizeTicketForRole(ticket, role) {
    const t = structuredClone(ticket);
    t.status = normalizeTicketStatus(t.status);
    if (t.status === 'Presupuesto aparte') t.billingMode = 'presupuesto_aparte';
    t.category = resolveCategoryId(t.category);
    t.originalCategory = resolveCategoryId(t.originalCategory || t.category);
    if (t.status === 'Pendiente de revisión' || t.status === 'Derivada para presupuesto') {
      t.priority = null;
    }

    const rawWork = extractWorkEntries(t);
    t.totalMinutes = rawWork.reduce((sum, w) => sum + (Number(w.durationMinutes) || 0), 0);

    if (role === 'admin') {
      t.workEntries = rawWork;
      return t;
    }

    const publicInitialAttachments = (t.attachments || []).filter(a => (a.visibility || 'public') === 'public');
    t.attachments = publicInitialAttachments;

    const publicTimeline = [];
    for (const item of t.timeline || []) {
      if ((item.visibility || 'internal') !== 'public') continue;
      const copy = { ...item };
      copy.attachments = (copy.attachments || []).filter(a => (a.visibility || 'public') === 'public');
      if (copy.type === 'correccion_horas' && copy.metadata) {
        const meta = { ...copy.metadata };
        delete meta.reason;
        delete meta.actorName;
        copy.metadata = meta;
      }
      if (copy.corrections) {
        copy.corrections = copy.corrections.map(c => ({
          prevDate: c.prevDate,
          prevMinutes: c.prevMinutes,
          newDate: c.newDate,
          newMinutes: c.newMinutes,
          correctedAt: c.correctedAt
        }));
      }
      if (role === 'sistemas_uca') {
        delete copy.durationMinutes;
        delete copy.workDate;
        delete copy.workCategory;
        delete copy.workResponsibles;
        delete copy.workBillingMode;
        delete copy.corrections;
      }
      publicTimeline.push(copy);
    }
    t.timeline = publicTimeline;

    if (role === 'sistemas_uca') {
      delete t.requesterEmail;
      delete t.workEntries;
      delete t.totalMinutes;
      delete t.billingMode;
      delete t.separateQuoteRef;
      delete t.derivationReason;
      return t;
    }

    // Rol el_derecho: ocultar texto y adjuntos internos, pero conservar duración y área histórica
    t.workEntries = rawWork.map(w => {
      const isPub = (w.visibility || 'internal') === 'public';
      return {
        id: w.id,
        workDate: w.workDate,
        durationMinutes: w.durationMinutes,
        category: w.category,
        responsibles: w.responsibles,
        billingMode: w.billingMode,
        quoteRef: w.quoteRef,
        visibility: isPub ? 'public' : 'internal_summary',
        description: isPub ? w.description : 'Trabajo de soporte registrado',
        authorName: isPub ? w.authorName : 'Equipo de soporte',
        createdAt: w.createdAt,
        corrections: (w.corrections || []).map(c => ({
          prevDate: c.prevDate,
          prevMinutes: c.prevMinutes,
          newDate: c.newDate,
          newMinutes: c.newMinutes,
          correctedAt: c.correctedAt
        }))
      };
    });
    return t;
  }

  /* ========================================================================
   * REPOSITORIO LOCAL Y COMPARTIDO + CATÁLOGO DE ÁREAS RESPONSABLES
   * ======================================================================== */
  const TicketStore = {
    getRawTickets() {
      if (online) return sharedTickets;
      const saved = readStorage(STORAGE.tickets);
      if (saved === null) return structuredClone(CONFIG.seedTickets);
      if (!Array.isArray(saved)) throw new Error('Los datos locales de tickets tienen un formato inválido.');
      return saved;
    },

    getTickets() {
      const role = activeRole();
      const raw = this.getRawTickets().filter(t => !t.creationPending);
      const visible = role === 'sistemas_uca' ? raw.filter(isSystemsTicket) : raw;
      return visible.map(t => sanitizeTicketForRole(t, role));
    },

    getTicketById(id) {
      return this.getTickets().find(t => t.id === id) || null;
    },

    getAreaCatalog() {
      if (online) return [...areaCatalog];
      const saved = readStorage(STORAGE.areaCatalog);
      const list = Array.isArray(saved) && saved.length > 0 ? saved : [...CONFIG.baseResponsibleAreas];
      const map = new Map();
      [...CONFIG.baseResponsibleAreas, ...list].forEach(a => {
        const clean = cleanAreaName(a);
        const key = normalizeAreaKey(clean);
        if (clean && !map.has(key)) map.set(key, clean);
      });
      return [...map.values()];
    },

    registerAreasLocally(areas) {
      if (online) return;
      const catalog = this.getAreaCatalog();
      const map = new Map(catalog.map(a => [normalizeAreaKey(a), a]));
      const resolved = [];
      for (const raw of areas || []) {
        const clean = cleanAreaName(raw);
        if (!clean) continue;
        const key = normalizeAreaKey(clean);
        if (map.has(key)) {
          resolved.push(map.get(key));
        } else {
          map.set(key, clean);
          resolved.push(clean);
        }
      }
      writeStorage(STORAGE.areaCatalog, [...map.values()]);
      areaCatalog = [...map.values()];
      return [...new Set(resolved)];
    },

    getCarryoverMap() {
      return online
        ? openingBalances
        : (readStorage(STORAGE.carryoverByMonth) || { ...CONFIG.seedCarryoverByMonth });
    },

    getBalanceAdjustments() {
      if (online) return balanceAdjustments;
      return readStorage(STORAGE.balanceAdjustments) || [];
    },

    openingMonth() {
      return online ? contractStart : CONFIG.demoStartMonth;
    },

    async createTicket(payload) {
      if (online) {
        const result = await request(CONFIG.auth.ticketsEndpoint, 'POST', payload);
        const saved = result.ticket;
        sharedTickets = [saved, ...sharedTickets.filter(t => t.id !== saved.id)];
        return saved;
      }
      const list = this.getRawTickets();
      const nowIso = argentinaNow();
      const reqName = isUcaRole() ? 'María González' : 'Karín';
      const reqEmail = isUcaRole() ? 'maria.gonzalez@elderecho.uca.edu.ar' : 'soporte@karin-d.com';
      const seqNum = list.reduce((max, t) => {
        const m = String(t.id || '').match(/^ED-(\d+)$/);
        return m ? Math.max(max, Number(m[1])) : max;
      }, 4) + 1;
      const ticketId = `ED-${String(seqNum).padStart(3, '0')}`;
      const newTicket = {
        creationPending: payload.expectedAttachments > 0,
        id: ticketId,
        title: payload.title,
        category: payload.category,
        originalCategory: payload.category,
        priority: null,
        status: 'Pendiente de revisión',
        scopeFrame: null,
        requesterName: reqName,
        requesterEmail: reqEmail,
        description: payload.description,
        responsibles: [],
        derivationAreas: [],
        derivationReason: '',
        waitingReason: '',
        cancellationReason: '',
        closureResult: '',
        closedBy: '',
        closedAt: '',
        involvesAwsOrBackups: false,
        billingMode: 'bolsa',
        separateQuoteRef: '',
        billingMonth: nowIso.slice(0, 7),
        createdAt: nowIso,
        firstResponseAt: '',
        attachments: [],
        timeline: [
          {
            id: Date.now(),
            type: 'alta',
            visibility: 'public',
            authorName: reqName,
            text: `${reqName} envió la solicitud.`,
            metadata: { estadoInicial: 'Pendiente de revisión' },
            createdAt: nowIso,
            attachments: []
          }
        ]
      };
      writeStorage(STORAGE.tickets, [newTicket, ...list]);
      return newTicket;
    },

    async mutateTicket(ticketId, action, payload) {
      if (online) {
        const result = await request(CONFIG.auth.ticketsEndpoint, 'PUT', {
          id: ticketId,
          action,
          ...payload
        });
        const saved = result.ticket;
        sharedTickets = [saved, ...sharedTickets.filter(t => t.id !== saved.id)];
        if (Array.isArray(result.areaCatalog) && result.areaCatalog.length > 0) {
          areaCatalog = result.areaCatalog;
        }
        return { ticket: saved, noChanges: Boolean(result.noChanges) };
      }

      if (!canManage()) {
        throw new Error('Tu perfil no tiene permiso para modificar este ticket.');
      }

      const list = this.getRawTickets();
      const idx = list.findIndex(t => t.id === ticketId);
      if (idx === -1) throw new Error('El ticket ya no está disponible.');
      const current = structuredClone(list[idx]);
      if (payload.version && JSON.stringify(current) !== payload.version) {
        const err = new Error('Otro administrador ya modificó este ticket. Actualizá los datos antes de volver a guardar.');
        err.status = 409;
        throw err;
      }

      const nowIso = argentinaNow();
      const today = nowIso.slice(0, 10);
      const actor = 'Karín';
      let noChanges = false;
      current.status = normalizeTicketStatus(current.status);
      current.timeline = current.timeline || [];
      const nextEventId = () => Date.now() + Math.floor(Math.random() * 1000);

      if (action === 'start_maintenance') {
        if (current.status !== 'Pendiente de revisión') {
          throw new Error('Solo podés iniciar solicitudes en estado Pendiente de revisión.');
        }
        const responsibles = this.registerAreasLocally(payload.responsibles);
        if (!responsibles?.length) throw new Error('Seleccioná al menos un área responsable.');
        if (!payload.priority) throw new Error('Seleccioná una prioridad.');

        current.scopeFrame = 'mantenimiento';
        current.status = 'En ejecución';
        current.priority = payload.priority;
        current.responsibles = responsibles;
        current.involvesAwsOrBackups = responsibles.some(r => normalizeAreaKey(r) === 'sistemas uca');
        current.billingMode = 'bolsa';
        current.timeline.unshift({
          id: nextEventId(),
          type: 'inicio',
          visibility: 'public',
          authorName: actor,
          text: 'El equipo de soporte inició la atención dentro del mantenimiento.',
          metadata: { estado: 'En ejecución', prioridad: payload.priority, responsables: responsibles },
          createdAt: nowIso,
          attachments: []
        });
      } else if (action === 'derive_budget') {
        if (current.status !== 'Pendiente de revisión') {
          throw new Error('Solo podés derivar solicitudes en estado Pendiente de revisión.');
        }
        const areas = this.registerAreasLocally(payload.derivationAreas);
        const reason = String(payload.derivationReason || '').trim();
        if (!areas?.length) throw new Error('Seleccioná al menos un área de derivación.');
        if (!reason) throw new Error('Indicá el motivo de la derivación.');

        current.scopeFrame = 'presupuesto_aparte';
        current.status = 'Derivada para presupuesto';
        current.priority = null;
        current.responsibles = [];
        current.derivationAreas = areas;
        current.derivationReason = reason;
        current.billingMode = 'presupuesto_aparte';
        current.involvesAwsOrBackups = areas.some(a => normalizeAreaKey(a) === 'sistemas uca');
        current.closedBy = actor;
        current.closedAt = nowIso;
        if (!current.firstResponseAt) current.firstResponseAt = nowIso;
        current.timeline.unshift({
          id: nextEventId(),
          type: 'derivacion',
          visibility: 'public',
          authorName: actor,
          text: reason,
          metadata: { areasDerivacion: areas },
          createdAt: nowIso,
          attachments: []
        });
      } else if (action === 'update_management') {
        if (!['En ejecución', 'En espera'].includes(current.status)) {
          throw new Error('Solo podés modificar la gestión de tickets en ejecución o en espera.');
        }
        const responsibles = this.registerAreasLocally(payload.responsibles);
        if (!responsibles?.length) throw new Error('Seleccioná al menos un área responsable.');
        const newStatus = payload.status;
        const waitReason = newStatus === 'En espera' ? String(payload.waitingReason || '').trim() : '';
        if (newStatus === 'En espera' && !waitReason) {
          throw new Error('Indicá el motivo de la espera (será visible para la UCA).');
        }

        const sameResp = JSON.stringify(current.responsibles || []) === JSON.stringify(responsibles);
        const sameWait = newStatus !== 'En espera' || waitReason === (current.waitingReason || '');
        if (
          newStatus === current.status &&
          payload.priority === current.priority &&
          payload.category === current.category &&
          sameResp &&
          sameWait
        ) {
          noChanges = true;
        } else {
          const changes = {};
          if (newStatus !== current.status) changes.estado = { from: current.status, to: newStatus };
          if (payload.priority !== current.priority) changes.prioridad = { from: current.priority, to: payload.priority };
          if (payload.category !== current.category) changes.categoria = { from: current.category, to: payload.category };
          if (!sameResp) changes.responsables = { from: current.responsibles || [], to: responsibles };

          current.status = newStatus;
          current.priority = payload.priority;
          current.category = payload.category;
          current.responsibles = responsibles;
          current.waitingReason = newStatus === 'En espera' ? waitReason : '';
          current.involvesAwsOrBackups = responsibles.some(r => normalizeAreaKey(r) === 'sistemas uca');
          if (newStatus === 'En espera' && !current.firstResponseAt) {
            current.firstResponseAt = nowIso;
          }

          current.timeline.unshift({
            id: nextEventId(),
            type: newStatus === 'En espera' ? 'espera' : 'gestion',
            visibility: 'public',
            authorName: actor,
            text: newStatus === 'En espera' ? waitReason : 'Se actualizó la gestión del ticket.',
            metadata: { changes },
            createdAt: nowIso,
            attachments: []
          });
        }
      } else if (action === 'add_update') {
        if (!['En ejecución', 'En espera'].includes(current.status)) {
          throw new Error('No se pueden registrar actualizaciones en un ticket cerrado o sin iniciar.');
        }
        const already = current.timeline.find(e => e.operationKey && e.operationKey === payload.operationKey);
        if (!already) {
          const totalMins = (Number(payload.hours) || 0) * 60 + (Number(payload.minutes) || 0);
          if (totalMins > 0) {
            if (!payload.workDate || payload.workDate > today) {
              throw new Error('Indicá una fecha de trabajo válida y no futura.');
            }
            if (!inTerm(payload.workDate.slice(0, 7), this.openingMonth())) {
              throw new Error('La fecha debe estar dentro de la vigencia acordada del mantenimiento.');
            }
          }
          const entry = {
            id: nextEventId(),
            operationKey: payload.operationKey,
            type: 'actualizacion',
            visibility: payload.visibility,
            authorName: actor,
            text: payload.text,
            createdAt: nowIso,
            attachments: payload.localAttachments || []
          };
          if (totalMins > 0) {
            entry.workDate = payload.workDate;
            entry.durationMinutes = totalMins;
            entry.workCategory = current.category;
            entry.workResponsibles = [...(current.responsibles || [])];
            entry.workBillingMode = 'bolsa';
            entry.corrections = [];
          }
          current.timeline.unshift(entry);
          if (payload.visibility === 'public' && !current.firstResponseAt) {
            current.firstResponseAt = nowIso;
          }
        }
      } else if (action === 'cancel_ticket') {
        if (!['Pendiente de revisión', 'En ejecución', 'En espera'].includes(current.status)) {
          throw new Error('El ticket ya está cerrado.');
        }
        const reason = String(payload.reason || '').trim();
        if (!reason) throw new Error('Indicá el motivo de la cancelación.');
        current.status = 'Cancelado';
        current.cancellationReason = reason;
        current.closedBy = actor;
        current.closedAt = nowIso;
        if (!current.firstResponseAt) current.firstResponseAt = nowIso;
        current.timeline.unshift({
          id: nextEventId(),
          type: 'cancelacion',
          visibility: 'public',
          authorName: actor,
          text: reason,
          createdAt: nowIso,
          attachments: []
        });
      } else if (action === 'finalize_ticket') {
        const already = current.timeline.find(e => e.operationKey && e.operationKey === payload.operationKey);
        if (!already) {
          if (!['En ejecución', 'En espera'].includes(current.status)) {
            throw new Error('Solo podés finalizar tickets en ejecución o en espera.');
          }
          const resultText = String(payload.result || '').trim();
          if (!resultText) throw new Error('Indicá el resultado del trabajo.');
          current.status = 'Finalizado';
          current.closureResult = resultText;
          current.closedBy = actor;
          current.closedAt = nowIso;
          if (!current.firstResponseAt) current.firstResponseAt = nowIso;
          current.timeline.unshift({
            id: nextEventId(),
            operationKey: payload.operationKey,
            type: 'finalizacion',
            visibility: 'public',
            authorName: actor,
            text: resultText,
            createdAt: nowIso,
            attachments: payload.localAttachments || []
          });
        }
      } else if (action === 'correct_time') {
        if (!['En ejecución', 'En espera', 'Finalizado', 'Cancelado'].includes(current.status)) {
          throw new Error('No hay registros de trabajo corregibles en este estado.');
        }
        const target = current.timeline.find(e => String(e.id) === String(payload.entryId));
        if (!target || (!(Number(target.durationMinutes) > 0) && !(target.corrections || []).length)) {
          throw new Error('No se encontró el registro de horas a corregir.');
        }
        const newMins = (Number(payload.newHours) || 0) * 60 + (Number(payload.newMinutes) || 0);
        const newDate = payload.newDate;
        const reason = String(payload.reason || '').trim();
        if (!newDate || newDate > today) throw new Error('Indicá una fecha válida y no futura.');
        if ((target.workBillingMode || 'bolsa') === 'bolsa' && !inTerm(newDate.slice(0, 7), this.openingMonth())) {
          throw new Error('La fecha debe estar dentro de la vigencia acordada del mantenimiento.');
        }
        if (!reason) throw new Error('Indicá el motivo de la corrección.');
        if (newDate === target.workDate && newMins === Number(target.durationMinutes || 0)) {
          throw new Error('Modificá la fecha o la duración para registrar una corrección.');
        }
        const prevDate = target.workDate;
        const prevMinutes = Number(target.durationMinutes || 0);
        target.corrections = target.corrections || [];
        target.corrections.push({
          prevDate,
          prevMinutes,
          newDate,
          newMinutes: newMins,
          reason,
          actorName: actor,
          correctedAt: nowIso
        });
        target.workDate = newDate;
        target.durationMinutes = newMins;
        current.timeline.unshift({
          id: nextEventId(),
          type: 'correccion_horas',
          visibility: 'public',
          authorName: actor,
          text: 'Se corrigió un registro de horas.',
          metadata: {
            workEntryId: target.id,
            prevDate,
            newDate,
            prevMinutes,
            newMinutes: newMins,
            reason,
            actorName: actor
          },
          createdAt: nowIso,
          attachments: []
        });
      }

      list[idx] = current;
      writeStorage(STORAGE.tickets, list);
      return { ticket: sanitizeTicketForRole(current, activeRole()), noChanges };
    },

    async saveBalanceAdjustment(period, hours, reason) {
      if (!canManage()) throw new Error('Solo el equipo de Karín puede ajustar el saldo.');
      if (online) {
        const res = await request(CONFIG.auth.balanceEndpoint, 'POST', { period, hours, reason });
        openingBalances = res.carryover || openingBalances;
        balanceAdjustments = res.adjustments || balanceAdjustments;
        return;
      }
      const map = { ...this.getCarryoverMap() };
      const prevHours = Object.hasOwn(map, period) ? Number(map[period]) : null;
      map[period] = roundHours(hours);
      writeStorage(STORAGE.carryoverByMonth, map);

      const log = [
        {
          id: Date.now(),
          period,
          prevHours,
          newHours: roundHours(hours),
          reason,
          actor: 'Karín',
          createdAt: argentinaNow().replace('T', ' ')
        },
        ...this.getBalanceAdjustments()
      ].slice(0, 50);
      writeStorage(STORAGE.balanceAdjustments, log);
    },

    getCarryoverMinutesForMonth(monthKey) {
      const start = this.openingMonth();
      if (!inTerm(monthKey, start)) return 0;
      const overrides = this.getCarryoverMap();
      const usageMinutes = new Map();

      for (const ticket of this.getTickets()) {
        for (const w of extractWorkEntries(ticket)) {
          if (w.billingMode === 'bolsa' && Number(w.durationMinutes) > 0) {
            const p = (w.workDate || '').slice(0, 7);
            if (p) usageMinutes.set(p, (usageMinutes.get(p) || 0) + Number(w.durationMinutes));
          }
        }
      }

      let carryMinutes = 0;
      for (let offset = 0; offset <= monthIndex(monthKey) - monthIndex(start); offset++) {
        const n = monthIndex(start) + offset;
        const period = Math.floor(n / 12) + '-' + String((n % 12) + 1).padStart(2, '0');
        if (Object.hasOwn(overrides, period)) {
          const overrideMins = Math.round(Number(overrides[period]) * 60);
          carryMinutes = Math.max(0, Math.min(MAX_CARRY_MINUTES, overrideMins || 0));
        }
        if (period === monthKey) return carryMinutes;
        const spent = usageMinutes.get(period) || 0;
        const currentSpent = Math.max(0, spent - carryMinutes);
        carryMinutes = Math.max(0, Math.min(MAX_CARRY_MINUTES, QUOTA_MINUTES - currentSpent));
      }
      return 0;
    }
  };

  function monthIndex(key) {
    const [y, m] = key.split('-').map(Number);
    return y * 12 + m - 1;
  }

  function inTerm(key, start) {
    return Boolean(
      start &&
      key &&
      monthIndex(key) >= monthIndex(start) &&
      monthIndex(key) - monthIndex(start) < CONFIG.contract.contractDurationMonths
    );
  }

  /* ========================================================================
   * MOTOR DE CÁLCULO FIFO EN MINUTOS EXACTOS (PORTAL, TARJETAS Y REPORTE)
   * ======================================================================== */
  function computeMonthlyHoursLedger(monthKey) {
    const start = TicketStore.openingMonth();
    const isInTerm = inTerm(monthKey, start);
    const monthlyQuotaMinutes = isInTerm ? QUOTA_MINUTES : 0;
    const carryoverMinutes = TicketStore.getCarryoverMinutesForMonth(monthKey);
    const totalAvailableMinutes = carryoverMinutes + monthlyQuotaMinutes;

    const rawEntries = [];
    for (const ticket of TicketStore.getTickets()) {
      for (const w of extractWorkEntries(ticket)) {
        const mins = Number(w.durationMinutes) || 0;
        if (mins <= 0) continue;
        if ((w.workDate || '').slice(0, 7) !== monthKey) continue;
        rawEntries.push({ ticket, work: w });
      }
    }

    rawEntries.sort((a, b) =>
      String(a.work.workDate || '').localeCompare(String(b.work.workDate || '')) ||
      String(a.work.createdAt || '').localeCompare(String(b.work.createdAt || '')) ||
      String(a.ticket.id).localeCompare(String(b.ticket.id)) ||
      String(a.work.id).localeCompare(String(b.work.id))
    );

    let carryRemaining = carryoverMinutes;
    let currentRemaining = monthlyQuotaMinutes;
    let totalPoolConsumedMinutes = 0;
    let totalMajorMinutes = 0;
    let excessMinutes = 0;

    const rows = rawEntries.map(({ ticket, work }) => {
      const mins = Math.max(0, Math.round(Number(work.durationMinutes) || 0));
      let carryUsedHere = 0;
      let currentUsedHere = 0;
      let excessHere = 0;
      let imputationLabel = '';

      if (work.billingMode === 'presupuesto_aparte') {
        totalMajorMinutes += mins;
        imputationLabel = work.quoteRef
          ? `Presupuesto aparte (${work.quoteRef})`
          : 'Desarrollos aparte (fuera de bolsa)';
      } else if (work.billingMode === 'sin_cargo_uca') {
        imputationLabel = 'Intervención Sistemas UCA (sin cargo a la bolsa)';
      } else {
        let toAllocate = mins;
        if (carryRemaining > 0 && toAllocate > 0) {
          carryUsedHere = Math.min(carryRemaining, toAllocate);
          carryRemaining -= carryUsedHere;
          toAllocate -= carryUsedHere;
        }
        if (currentRemaining > 0 && toAllocate > 0) {
          currentUsedHere = Math.min(currentRemaining, toAllocate);
          currentRemaining -= currentUsedHere;
          toAllocate -= currentUsedHere;
        }
        if (toAllocate > 0) {
          excessHere = toAllocate;
          excessMinutes += excessHere;
        }
        totalPoolConsumedMinutes += carryUsedHere + currentUsedHere;

        if (carryUsedHere > 0 && currentUsedHere === 0 && excessHere === 0) {
          imputationLabel = `${formatHoursFromMinutes(carryUsedHere)} de horas trasladadas`;
        } else if (currentUsedHere > 0 && carryUsedHere === 0 && excessHere === 0) {
          imputationLabel = `${formatHoursFromMinutes(currentUsedHere)} de bolsa mensual`;
        } else {
          const parts = [];
          if (carryUsedHere > 0) parts.push(`${formatHoursFromMinutes(carryUsedHere)} trasladadas`);
          if (currentUsedHere > 0) parts.push(`${formatHoursFromMinutes(currentUsedHere)} mes actual`);
          if (excessHere > 0) parts.push(`${formatHoursFromMinutes(excessHere)} excedente pendiente`);
          imputationLabel = parts.join(' + ');
        }
      }

      const isPublic = work.visibility === 'public';
      return {
        ticketId: ticket.id,
        ticketTitle: ticket.title,
        currentStatus: ticket.status,
        priority: ticket.priority,
        workDate: work.workDate,
        category: work.category,
        responsibles: work.responsibles || [],
        durationMinutes: mins,
        billingMode: work.billingMode,
        quoteRef: work.quoteRef || '',
        publicTaskText: isPublic ? (work.description || 'Trabajo de soporte registrado') : 'Trabajo de soporte registrado',
        imputationLabel,
        runningBalanceMinutes: carryRemaining + currentRemaining
      };
    });

    const carryUsedTotalMinutes = carryoverMinutes - carryRemaining;
    const currentUsedTotalMinutes = monthlyQuotaMinutes - currentRemaining;
    const totalRemainingMinutes = carryRemaining + currentRemaining;
    const nextMonthCarryoverMinutes = isInTerm && monthIndex(monthKey) - monthIndex(start) + 1 < CONFIG.contract.contractDurationMonths
      ? Math.min(MAX_CARRY_MINUTES, currentRemaining)
      : 0;

    return {
      monthKey,
      monthlyQuotaMinutes,
      carryoverMinutes,
      totalAvailableMinutes,
      carryUsedTotalMinutes,
      carryExpiredMinutes: carryRemaining,
      currentUsedTotalMinutes,
      currentRemainingMinutes: currentRemaining,
      totalPoolConsumedMinutes,
      totalRemainingMinutes,
      excessMinutes,
      nextMonthCarryoverMinutes,
      totalMajorMinutes,
      rows
    };
  }

  /* ========================================================================
   * VALIDACIÓN ACCESIBLE POST-INTERACCIÓN (:user-invalid + ARIA SYNC)
   * ======================================================================== */
  function initAccessibleValidation() {
    const linkError = (el, shown) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    };

    const announcer = document.createElement('div');
    announcer.setAttribute('aria-live', 'polite');
    announcer.classList.add('visually-hidden');
    document.body.append(announcer);

    let announceTimer = null;
    let announcedField = null;
    const flagged = new WeakSet();
    const announced = new WeakSet();
    const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
    const dirtyFallback = new WeakMap();

    const announceError = (el) => {
      const errEl = document.getElementById(el.dataset.error);
      if (!errEl) return;
      const label = el.labels && el.labels[0] ? `${el.labels[0].textContent.replace('*', '').trim()}: ` : '';
      clearTimeout(announceTimer);
      announcer.textContent = '';
      announcedField = el;
      announceTimer = setTimeout(() => {
        announcer.textContent = label + errEl.textContent.trim();
      }, 450);
    };

    const syncAria = (el, shouldAnnounce = false) => {
      if (!el || !el.matches || !el.matches('input, select, textarea')) return;
      if (el.type === 'radio' || el.type === 'checkbox' || el.type === 'file') return;

      let isInvalid = false;
      if (supportsUserInvalid) {
        isInvalid = el.matches(':user-invalid') || (dirtyFallback.get(el)?.touched && !el.validity.valid);
      } else {
        const st = dirtyFallback.get(el);
        isInvalid = Boolean(st && st.touched && !el.validity.valid);
      }

      el.classList.toggle('user-invalid-fallback', Boolean(isInvalid));
      if (isInvalid) {
        if (shouldAnnounce && !announced.has(el)) {
          announceError(el);
          announced.add(el);
        }
        el.setAttribute('aria-invalid', 'true');
        linkError(el, true);
        flagged.add(el);
      } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
        el.setAttribute('aria-invalid', 'false');
        linkError(el, false);
        flagged.delete(el);
        announced.delete(el);
        if (announcedField === el) {
          clearTimeout(announceTimer);
          announcer.textContent = '';
        }
      }
    };

    document.querySelectorAll('input, select, textarea').forEach(el => syncAria(el));

    document.addEventListener('blur', (e) => {
      if (!supportsUserInvalid && e.target.matches?.('input, select, textarea')) {
        const st = dirtyFallback.get(e.target) || { interacted: false, touched: false };
        if (st.interacted) st.touched = true;
        dirtyFallback.set(e.target, st);
      }
      syncAria(e.target, true);
    }, true);

    document.addEventListener('input', (e) => {
      if (e.target.matches?.('#ticketForm input, #ticketForm textarea')) e.target.setCustomValidity('');
      if (!supportsUserInvalid && e.target.matches?.('input, select, textarea')) {
        const st = dirtyFallback.get(e.target) || { interacted: false, touched: false };
        st.interacted = true;
        dirtyFallback.set(e.target, st);
      }
      if (e.target.hasAttribute?.('aria-invalid')) syncAria(e.target);
    });

    document.addEventListener('change', (e) => syncAria(e.target, true), true);
    document.addEventListener('invalid', (e) => {
      dirtyFallback.set(e.target, { interacted: true, touched: true });
      syncAria(e.target, true);
    }, true);

    document.addEventListener('reset', (e) => {
      setTimeout(() => {
        [...(e.target.elements || [])].forEach(el => {
          dirtyFallback.delete(el);
          el.classList.remove('user-invalid-fallback');
          syncAria(el);
        });
      });
    }, true);
  }

  function initDialogLightDismissFallback() {
    if ('closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };

    document.querySelectorAll('dialog[closedby="any"]').forEach(dialog => {
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close('');
        pressedOutside = false;
      });
    });
  }

  /* ========================================================================
   * GENERAR TICKET (UCA · UNA SOLA PANTALLA + REINTENTO DE ADJUNTOS)
   * ======================================================================== */
  function buildControls() {
    const catGrid = document.getElementById('categorySelectorGrid');
    catGrid.innerHTML = CONFIG.serviceCategories.map(cat => `
      <label class="area-choice">
        <input type="radio" name="serviceCategory" value="${escapeHtml(cat.id)}">
        <span class="area-choice-box">
          <span class="area-choice-head">
            <svg class="area-choice-icon" viewBox="0 0 24 24" aria-hidden="true">${CATEGORY_ICONS[cat.icon] || CATEGORY_ICONS.headset}</svg>
            <span class="area-choice-title">${escapeHtml(cat.label)}</span>
          </span>
          <span class="area-choice-desc">${escapeHtml(cat.description)}</span>
        </span>
      </label>
    `).join('');

    catGrid.addEventListener('change', () => {
      document.getElementById('categoryError')?.classList.remove('visible');
    });
  }

  function addPendingImageFiles(fileList) {
    if (createdTicketDraft || requestKey) return;
    const files = [...(fileList || [])];
    if (!files.length) return;

    const { maxFiles, maxBytesPerFile, allowedCreationMimes } = CONFIG.attachments;
    let added = 0;

    for (const file of files) {
      if (pendingAttachments.length >= maxFiles) {
        showToast(`Podés adjuntar hasta ${maxFiles} imágenes por ticket.`);
        break;
      }
      if (!allowedCreationMimes.includes(file.type)) {
        showToast(`"${file.name || 'Archivo'}" no es un formato permitido (usá PNG, JPG, WebP o GIF).`);
        continue;
      }
      if (file.size <= 0 || file.size > maxBytesPerFile) {
        showToast(`"${file.name || 'Imagen'}" supera el límite de 5 MB.`);
        continue;
      }

      attachmentSeq += 1;
      const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      const name = file.name && file.name.trim() ? file.name.trim() : `captura-${attachmentSeq}.${ext}`;
      pendingAttachments.push({
        localId: `att-${attachmentSeq}`,
        file,
        name,
        mime: file.type,
        size: file.size,
        previewUrl: URL.createObjectURL(file),
        status: 'pending',
        errorMsg: '',
        serverAttachment: null
      });
      added += 1;
    }

    if (added > 0) {
      renderAttachmentPreviews();
      updateCreationSubmitState();
    }
  }

  function removePendingAttachment(localId) {
    const idx = pendingAttachments.findIndex(item => item.localId === localId);
    if (idx === -1) return;
    if (createdTicketDraft || requestKey) {
      showToast('El envío ya comenzó. Reintentá con los archivos de esta solicitud.');
      return;
    }
    URL.revokeObjectURL(pendingAttachments[idx].previewUrl);
    pendingAttachments.splice(idx, 1);
    renderAttachmentPreviews();
    updateCreationSubmitState();
  }

  function clearPendingAttachments() {
    pendingAttachments.forEach(item => URL.revokeObjectURL(item.previewUrl));
    pendingAttachments = [];
    const fileInput = document.getElementById('ticketImagesInput');
    if (fileInput) fileInput.value = '';
    renderAttachmentPreviews();
  }

  function renderAttachmentPreviews() {
    const list = document.getElementById('attachmentPreviewList');
    if (!list) return;
    list.replaceChildren();

    pendingAttachments.forEach(item => {
      const card = document.createElement('div');
      card.className = `attachment-preview-item ${item.status === 'error' ? 'att-error' : item.status === 'uploaded' ? 'att-uploaded' : ''}`;
      const canRemove = !createdTicketDraft && !requestKey;
      const statusHtml = item.status === 'uploaded'
        ? '<span class="att-status-note ok">Subida</span>'
        : item.status === 'error'
          ? `<span class="att-status-note fail">Pendiente: ${escapeHtml(item.errorMsg || 'Error al subir')}</span>`
          : '';

      card.innerHTML = `
        <img src="${escapeHtml(item.previewUrl)}" alt="${escapeHtml(item.name)}">
        ${canRemove ? `
          <button type="button" class="btn-remove-attachment" data-remove-att="${escapeHtml(item.localId)}" aria-label="Quitar ${escapeHtml(item.name)}" title="Quitar imagen">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        ` : ''}
        <div class="attachment-preview-meta">
          <span class="attachment-preview-name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>
          <span class="attachment-preview-size">${escapeHtml(formatBytes(item.size))}</span>
          ${statusHtml}
        </div>
      `;
      card.querySelector('[data-remove-att]')?.addEventListener('click', () => removePendingAttachment(item.localId));
      list.appendChild(card);
    });
  }

  function updateCreationSubmitState() {
    const alertBox = document.getElementById('attachmentRetryAlert');
    const submitBtn = document.getElementById('btnSubmitTicket');
    const titleEl = document.getElementById('ticketTitle');
    const descEl = document.getElementById('ticketDescription');
    const radios = document.querySelectorAll('input[name="serviceCategory"]');

    if (!createdTicketDraft) {
      alertBox.hidden = true;
      alertBox.textContent = '';
      submitBtn.textContent = 'ENVIAR TICKET';
      titleEl.readOnly = false;
      descEl.readOnly = false;
      radios.forEach(r => { r.disabled = false; });
      return;
    }

    titleEl.readOnly = true;
    descEl.readOnly = true;
    radios.forEach(r => { r.disabled = true; });

    const remaining = pendingAttachments.filter(a => a.status !== 'uploaded');
    if (remaining.length > 0) {
      const names = remaining.map(a => `${a.name}${a.errorMsg ? ` (${a.errorMsg})` : ''}`).join(', ');
      alertBox.hidden = false;
      alertBox.innerHTML = `<strong>Ticket #${escapeHtml(createdTicketDraft.id)} registrado con archivos pendientes.</strong> Quedaron pendientes de carga: ${escapeHtml(names)}. Reintentá sobre este mismo ticket para completar los archivos pendientes.`;
      submitBtn.textContent = 'REINTENTAR ADJUNTOS';
    } else {
      alertBox.hidden = false;
      alertBox.innerHTML = `<strong>Ticket #${escapeHtml(createdTicketDraft.id)} listo para confirmar.</strong> Ya no quedan imágenes pendientes de carga.`;
      submitBtn.textContent = 'CONFIRMAR ENVÍO';
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (typeof window.__ED_TEST_FAIL_ATTACHMENT__ === 'function' && window.__ED_TEST_FAIL_ATTACHMENT__(file)) {
        reject(new Error(`Error simulado al adjuntar "${file.name}".`));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`No se pudo leer "${file.name}".`));
      reader.readAsDataURL(file);
    });
  }

  function bindDropzoneEvents() {
    const dropzone = document.getElementById('imageDropzone');
    const fileInput = document.getElementById('ticketImagesInput');
    const triggerBtn = document.getElementById('btnTriggerAttach');

    triggerBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      addPendingImageFiles(fileInput.files);
      fileInput.value = '';
    });

    dropzone.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === dropzone) {
        e.preventDefault();
        fileInput.click();
      }
    });

    ['dragenter', 'dragover'].forEach(ev => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add('drag-over');
      });
    });

    ['dragleave', 'dragend'].forEach(ev => {
      dropzone.addEventListener(ev, (e) => {
        if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('drag-over');
      });
    });

    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer?.files?.length) addPendingImageFiles(e.dataTransfer.files);
    });

    document.addEventListener('paste', (e) => {
      const formSection = document.getElementById('viewNewTicket');
      const form = document.getElementById('ticketForm');
      if (!formSection?.classList.contains('active') || form?.style.display === 'none') return;
      if (document.querySelector('dialog[open]')) return;

      const items = [...(e.clipboardData?.items || [])];
      const imageFiles = items
        .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
        .map(item => item.getAsFile())
        .filter(Boolean);

      if (imageFiles.length > 0) {
        e.preventDefault();
        addPendingImageFiles(imageFiles);
        showToast(imageFiles.length === 1 ? 'Captura pegada y adjuntada.' : `${imageFiles.length} capturas pegadas y adjuntadas.`);
      }
    });
  }

  function validateTicketForm() {
    const titleEl = document.getElementById('ticketTitle');
    const descEl = document.getElementById('ticketDescription');
    const checkedCat = document.querySelector('input[name="serviceCategory"]:checked');
    const catErr = document.getElementById('categoryError');

    titleEl.setCustomValidity(titleEl.value.trim() ? '' : 'Completá el asunto del ticket.');
    if (!titleEl.checkValidity()) {
      titleEl.dispatchEvent(new Event('invalid', { cancelable: true }));
      titleEl.focus();
      showToast('Indicá un asunto para la solicitud.');
      return false;
    }

    if (!checkedCat) {
      catErr.classList.add('visible');
      document.querySelector('input[name="serviceCategory"]')?.focus();
      showToast('Seleccioná un área de atención.');
      return false;
    }
    catErr.classList.remove('visible');

    descEl.setCustomValidity(descEl.value.trim() ? '' : 'Describí los detalles de tu solicitud.');
    if (!descEl.checkValidity()) {
      descEl.dispatchEvent(new Event('invalid', { cancelable: true }));
      descEl.focus();
      showToast('Ingresá una descripción de la solicitud.');
      return false;
    }

    return true;
  }

  async function handleTicketSubmit(event) {
    event.preventDefault();
    if (!createdTicketDraft && !validateTicketForm()) return;

    const submitBtn = document.getElementById('btnSubmitTicket');
    if (submitBtn.disabled) return;
    submitBtn.disabled = true;

    try {
      if (!createdTicketDraft) {
        if (!requestKey) requestKey = crypto.randomUUID();
        const catId = document.querySelector('input[name="serviceCategory"]:checked')?.value || 'gestion_soporte';
        createdTicketDraft = await TicketStore.createTicket({
          requestKey,
          title: document.getElementById('ticketTitle').value.trim(),
          category: catId,
          description: document.getElementById('ticketDescription').value.trim(),
          expectedAttachments: pendingAttachments.length
        });
      }

      const toUpload = pendingAttachments.filter(a => a.status !== 'uploaded');
      let anyFailed = false;

      for (const item of toUpload) {
        try {
          if (online) {
            const uploaded = await uploadSingleAttachmentOnline(createdTicketDraft.id, item, { mode: 'creation' });
            item.status = 'uploaded';
            item.errorMsg = '';
            item.serverAttachment = uploaded;
          } else {
            const dataUrl = await readFileAsDataUrl(item.file);
            item.status = 'uploaded';
            item.errorMsg = '';
            item.serverAttachment = {
              id: item.localId,
              name: item.name,
              mime: item.mime,
              size: item.size,
              visibility: 'public',
              url: dataUrl
            };
          }
        } catch (attErr) {
          item.status = 'error';
          item.errorMsg = attErr.message || 'No se pudo subir la imagen.';
          anyFailed = true;
        }
      }

      if (!online && createdTicketDraft) {
        const list = TicketStore.getRawTickets();
        const savedAtts = pendingAttachments.filter(a => a.status === 'uploaded' && a.serverAttachment).map(a => a.serverAttachment);
        const updatedList = list.map(t => (t.id === createdTicketDraft.id ? { ...t, creationPending: anyFailed, attachments: savedAtts } : t));
        writeStorage(STORAGE.tickets, updatedList);
        createdTicketDraft.attachments = savedAtts;
      }

      renderAttachmentPreviews();
      updateCreationSubmitState();

      if (anyFailed || pendingAttachments.some(a => a.status !== 'uploaded')) {
        showToast('Quedaron imágenes pendientes. Reintentá sobre el mismo ticket.');
        return;
      }

      if (online) {
        const savedAtts = pendingAttachments.filter(a => a.serverAttachment).map(a => a.serverAttachment);
        const confirmRes = await request(CONFIG.auth.ticketsEndpoint, 'PUT', {
          id: createdTicketDraft.id,
          action: 'confirm_creation_attachments'
        });
        createdTicketDraft = confirmRes.ticket || { ...createdTicketDraft, attachments: savedAtts };
        sharedTickets = [createdTicketDraft, ...sharedTickets.filter(t => t.id !== createdTicketDraft.id)];
      }
    } catch (error) {
      showToast(error.message);
      return;
    } finally {
      submitBtn.disabled = false;
    }

    const finalTicket = createdTicketDraft;
    createdTicketDraft = null;
    requestKey = null;
    currentFilter = 'todos';
    document.getElementById('searchTicketsInput').value = '';
    syncFilterButtons();

    const attachedCount = (finalTicket.attachments || []).length;
    clearPendingAttachments();
    updateCreationSubmitState();
    updateNavCounter();

    const catMeta = getCategoryMeta(finalTicket.category);
    document.getElementById('ticketForm').style.display = 'none';
    document.getElementById('successTicketId').textContent = `#${finalTicket.id}`;
    document.getElementById('successDetailsBox').innerHTML = `
      <div class="summary-row"><span>Asunto:</span><strong>${escapeHtml(finalTicket.title)}</strong></div>
      <div class="summary-row"><span>Área de atención:</span><strong>${escapeHtml(catMeta.fullName)}</strong></div>
      <div class="summary-row"><span>Solicitado por:</span><strong>${escapeHtml(finalTicket.requesterName)}</strong></div>
      <div class="summary-row"><span>Estado inicial:</span><strong>${escapeHtml(finalTicket.status)}</strong></div>
      <div class="summary-row"><span>Capturas adjuntas:</span><strong>${attachedCount === 0 ? 'Ninguna' : `${attachedCount} imagen${attachedCount > 1 ? 'es' : ''}`}</strong></div>
    `;
    document.getElementById('ticketSuccessCard').classList.add('active');
    showToast(`Ticket #${finalTicket.id} enviado correctamente.`);
  }

  function resetTicketForm() {
    requestKey = null;
    createdTicketDraft = null;
    const form = document.getElementById('ticketForm');
    form.reset();
    document.querySelectorAll('#ticketForm input, #ticketForm textarea').forEach(f => {
      f.setCustomValidity('');
      f.readOnly = false;
      f.disabled = false;
    });
    document.getElementById('categoryError')?.classList.remove('visible');
    clearPendingAttachments();
    updateCreationSubmitState();
    form.style.display = 'block';
    document.getElementById('ticketSuccessCard').classList.remove('active');
  }

  /* ========================================================================
   * NAVEGACIÓN, PORTAL DE TICKETS, FILTROS MÓVILES Y TARJETAS
   * ======================================================================== */
  function switchView(viewName) {
    if (online && !signedUser) return;
    if ((canManage() || isSystems()) && viewName === 'newTicket') viewName = 'dashboard';
    if (viewName === 'report' && !isReportAllowed()) viewName = 'dashboard';

    currentView = viewName;
    document.querySelectorAll('.view-section').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(btn => btn.classList.remove('active'));

    if (viewName === 'newTicket') {
      document.getElementById('viewNewTicket').classList.add('active');
      document.getElementById('tabNewTicket').classList.add('active');
    } else if (viewName === 'dashboard') {
      document.getElementById('viewDashboard').classList.add('active');
      document.getElementById('tabDashboard').classList.add('active');
      renderDashboard();
      requestAnimationFrame(updateFilterRailOverflow);
    } else if (viewName === 'report') {
      document.getElementById('viewReport').classList.add('active');
      document.getElementById('tabReport').classList.add('active');
      renderReport();
    }
  }

  function syncFilterButtons() {
    document.querySelectorAll('#dashboardFilterTabs .filter-tab').forEach(btn => {
      const isSelected = btn.dataset.filter === currentFilter;
      btn.classList.toggle('active', isSelected);
      btn.setAttribute('aria-pressed', String(isSelected));
    });
  }

  function updateNavCounter() {
    const tickets = TicketStore.getTickets();
    const activeCount = tickets.filter(t => isActiveStatus(t.status)).length;
    document.getElementById('navTicketCount').textContent = String(activeCount);
  }

  function updateFilterRailOverflow() {
    const tabsEl = document.getElementById('dashboardFilterTabs');
    const hintEl = document.getElementById('filterScrollHint');
    const prevBtn = document.getElementById('filterScrollPrev');
    const nextBtn = document.getElementById('filterScrollNext');
    if (!tabsEl || !hintEl || !prevBtn || !nextBtn) return;

    const overflow = tabsEl.scrollWidth > tabsEl.clientWidth + 4;
    hintEl.hidden = !overflow;
    if (!overflow) {
      prevBtn.hidden = true;
      nextBtn.hidden = true;
      return;
    }
    const atStart = tabsEl.scrollLeft <= 2;
    const atEnd = tabsEl.scrollLeft + tabsEl.clientWidth >= tabsEl.scrollWidth - 2;
    prevBtn.hidden = atStart;
    nextBtn.hidden = atEnd;
  }

  function ticketPassesFilter(ticket, filterKey) {
    const st = normalizeTicketStatus(ticket.status);
    if (filterKey === 'todos') return true;
    if (filterKey === 'pendientes') return st === 'Pendiente de revisión';
    if (['critica', 'alta', 'normal', 'baja'].includes(filterKey)) {
      return ticket.priority === filterKey;
    }
    if (filterKey === 'en_curso') return st === 'En ejecución' || st === 'En espera';
    if (filterKey === 'resueltos') return st === 'Finalizado';
    if (filterKey === 'sistemas_uca') return isSystemsTicket(ticket);
    return true;
  }

  function renderDashboard() {
    syncMonthInputs();
    syncFilterButtons();
    const ledger = computeMonthlyHoursLedger(activeMonth);
    const allTickets = TicketStore.getTickets();

    // Bolsa de horas según mes contable seleccionado
    const hasTerm = inTerm(activeMonth, TicketStore.openingMonth());
    document.body.classList.toggle('outside-term', !hasTerm);
    const notice = document.getElementById('dashboardContractNotice');
    notice.hidden = hasTerm || isSystems();
    notice.textContent = TicketStore.openingMonth()
      ? 'Período fuera de la vigencia configurada.'
      : 'Falta confirmar el inicio del contrato. El saldo está pendiente.';

    document.getElementById('poolMonthLabel').textContent = formatMonthLabel(activeMonth);
    document.getElementById('poolCarryoverDisplay').textContent = formatHoursFromMinutes(ledger.carryoverMinutes);
    document.getElementById('poolConsumedDisplay').textContent = formatHoursFromMinutes(ledger.totalPoolConsumedMinutes);

    const remEl = document.getElementById('poolRemainingDisplay');
    remEl.textContent = formatHoursFromMinutes(ledger.totalRemainingMinutes);
    remEl.classList.toggle('danger', ledger.excessMinutes > 0);
    remEl.classList.toggle('accent', ledger.excessMinutes === 0);

    const denom = Math.max(1, ledger.totalAvailableMinutes + ledger.excessMinutes);
    document.getElementById('barCarryUsed').style.width = `${(ledger.carryUsedTotalMinutes / denom) * 100}%`;
    document.getElementById('barCurrentUsed').style.width = `${(ledger.currentUsedTotalMinutes / denom) * 100}%`;
    document.getElementById('barOverUsed').style.width = `${(ledger.excessMinutes / denom) * 100}%`;

    document.getElementById('legendCarryText').textContent =
      `Trasladadas: ${formatHoursFromMinutes(ledger.carryUsedTotalMinutes)} / ${formatHoursFromMinutes(ledger.carryoverMinutes)}`;
    document.getElementById('legendCurrentText').textContent =
      `Mes actual: ${formatHoursFromMinutes(ledger.currentUsedTotalMinutes)} / ${formatHoursFromMinutes(ledger.monthlyQuotaMinutes)}`;
    document.getElementById('legendNextCarryText').textContent =
      `Traslado estimado próximo mes: ${formatHoursFromMinutes(ledger.nextMonthCarryoverMinutes)}`;
    document.getElementById('legendMajorHoursText').textContent =
      `Desarrollos aparte: ${formatHoursFromMinutes(ledger.totalMajorMinutes)} · Excedente de bolsa: ${formatHoursFromMinutes(ledger.excessMinutes)}`;

    // 3 KPIs: Saldo del mes elegido; Tickets activos y Críticos/Altos independientes del mes
    const activeTickets = allTickets.filter(t => isActiveStatus(t.status));
    const criticalHighActive = activeTickets.filter(t => t.priority === 'critica' || t.priority === 'alta');
    const pendingCount = allTickets.filter(t => normalizeTicketStatus(t.status) === 'Pendiente de revisión').length;

    document.getElementById('kpiRemainingHours').textContent = formatHoursFromMinutes(ledger.totalRemainingMinutes);
    document.getElementById('kpiActiveTickets').textContent = String(activeTickets.length);
    document.getElementById('kpiHighPriority').textContent = String(criticalHighActive.length);
    document.getElementById('pendingReviewCount').textContent = String(pendingCount);

    // Filtros + búsqueda por número, asunto, solicitante y estado (sin filtrar por mes)
    const q = (document.getElementById('searchTicketsInput').value || '').toLowerCase().trim();
    const filtered = allTickets.filter(t => {
      if (!ticketPassesFilter(t, currentFilter)) return false;
      if (q) {
        const hay = `${t.id} #${t.id} ${t.title} ${t.requesterName} ${t.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const grid = document.getElementById('ticketsGrid');
    const emptyState = document.getElementById('emptyTicketsState');
    grid.replaceChildren();

    if (filtered.length === 0) {
      emptyState.style.display = 'block';
      updateFilterRailOverflow();
      return;
    }

    emptyState.style.display = 'none';
    const actionLabel = canManage() ? 'GESTIONAR TICKET' : 'VER DETALLE';

    filtered.forEach(ticket => {
      const st = normalizeTicketStatus(ticket.status);
      const stClass = statusTextClass(st);
      const cat = getCategoryMeta(ticket.category);
      const prio = getPriorityMeta(ticket.priority);
      const prClass = prioTextClass(ticket.priority);

      let priorityText = 'Pendiente';
      if (st === 'Derivada para presupuesto' || (st === 'Cancelado' && !prio)) {
        priorityText = 'No aplica';
      } else if (prio) {
        priorityText = `${prio.label} · ${prio.sla}`;
      }

      let respLabel = 'Responsable:';
      let respText = 'Pendiente de asignación';
      let respUnassigned = false;
      if (st === 'Derivada para presupuesto') {
        respLabel = 'Derivado a:';
        respText = (ticket.derivationAreas || []).length > 0 ? formatAreaList(ticket.derivationAreas) : 'No aplica';
      } else if (st === 'Cancelado' && !(ticket.responsibles || []).length) {
        respText = 'No aplica';
        respUnassigned = true;
      } else if ((ticket.responsibles || []).length > 0) {
        respText = formatAreaList(ticket.responsibles);
      } else {
        respUnassigned = true;
      }

      const totalMins = ticket.totalMinutes || 0;
      const isDerivedNoHours = st === 'Derivada para presupuesto' && totalMins === 0;
      const hoursText = isDerivedNoHours ? 'No aplica' : formatHoursFromMinutes(totalMins);
      const hoursSub = isDerivedNoHours ? 'Evaluación fuera de bolsa' : 'Tiempo registrado para este ticket';

      const card = document.createElement('article');
      card.className = 'ticket-card';
      card.dataset.ticketCardId = ticket.id;
      card.innerHTML = `
        <div class="card-top">
          <span class="ticket-code">#${escapeHtml(ticket.id)}</span>
        </div>

        <h3 class="card-title">${escapeHtml(ticket.title)}</h3>
        <p class="card-desc">${escapeHtml(ticket.description)}</p>

        <div class="card-meta-list">
          <div class="meta-item">
            <span class="meta-label">Estado:</span>
            <span class="meta-val ${escapeHtml(stClass)}">${escapeHtml(st)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Prioridad:</span>
            <span class="meta-val ${escapeHtml(prClass)}">${escapeHtml(priorityText)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Área de atención:</span>
            <span class="meta-val">${escapeHtml(cat.fullName)}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">Solicitado por:</span>
            <span class="meta-val">${escapeHtml(ticket.requesterName || 'Usuario UCA')}</span>
          </div>
          <div class="meta-item">
            <span class="meta-label">${escapeHtml(respLabel)}</span>
            <span class="meta-val assignee-val ${respUnassigned ? 'unassigned' : ''}">${escapeHtml(respText)}</span>
          </div>
          ${!isSystems() ? `
            <div class="meta-item meta-hours-row">
              <span class="meta-label">Horas utilizadas:</span>
              <div class="meta-hours-block">
                <span class="meta-val">${escapeHtml(hoursText)}</span>
                <span class="meta-hours-sub">${escapeHtml(hoursSub)}</span>
              </div>
            </div>
          ` : ''}
        </div>

        <button type="button" class="card-btn-action">${actionLabel}</button>
      `;

      const actionBtn = card.querySelector('.card-btn-action');
      actionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openTicketDrawer(ticket.id, actionBtn);
      });
      card.addEventListener('click', () => openTicketDrawer(ticket.id, actionBtn));
      grid.appendChild(card);
    });

    updateFilterRailOverflow();
  }

  /* ========================================================================
   * DRAWER NATIVO (<dialog>): REVISIÓN, GESTIÓN, CIERRES Y CONSULTA UCA
   * ======================================================================== */
  function openImageLightbox(url, name) {
    const dlg = document.getElementById('imageLightboxDialog');
    const img = document.getElementById('lightboxImg');
    const cap = document.getElementById('lightboxCaption');
    img.src = url;
    img.alt = name || 'Captura adjunta';
    cap.textContent = name || 'Imagen adjunta';
    dlg.showModal();
  }

  function renderAttachmentRowList(attachments) {
    if (!attachments || attachments.length === 0) return '';
    return `
      <div class="drawer-att-rows">
        ${attachments.map(att => {
          const isImage = !att.mime || att.mime.startsWith('image/');
          const dlUrl = att.downloadUrl || att.url;
          return `
            <div class="drawer-att-row">
              <div class="drawer-att-row-info">
                <svg class="att-file-icon" viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="2"></rect>
                  <circle cx="8.5" cy="9.5" r="1.5"></circle>
                  <path d="m21 15-5-5L5 20"></path>
                </svg>
                <span class="drawer-att-filename">${escapeHtml(att.name || 'archivo')}</span>
              </div>
              <div class="drawer-att-row-actions">
                ${isImage ? `
                  <button type="button" class="att-link-btn" data-view-url="${escapeHtml(att.url)}" data-view-name="${escapeHtml(att.name || 'Adjunto')}">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                    <span>Ver</span>
                  </button>
                ` : ''}
                <a class="att-link-btn" href="${escapeHtml(dlUrl)}" download="${escapeHtml(att.name || 'adjunto')}">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                  <span>Descargar</span>
                </a>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }

  function bindAttachmentViewButtons(root) {
    root.querySelectorAll('[data-view-url]').forEach(btn => {
      btn.addEventListener('click', () => {
        openImageLightbox(btn.dataset.viewUrl, btn.dataset.viewName);
      });
    });
  }

  function syncDrawerStateWithTicket(ticket) {
    const rawCurrent = online ? ticket : (TicketStore.getRawTickets().find(t => t.id === ticket.id) || ticket);
    drawerState = createEmptyDrawerState();
    drawerState.ticketId = ticket.id;
    drawerState.version = online ? ticket.version : JSON.stringify(rawCurrent);
    drawerState.reviewFrame = 'mantenimiento';
    drawerState.reviewMaintPriority = '';
    drawerState.reviewMaintResponsibles = [];
    drawerState.reviewDerivAreas = [];
    drawerState.reviewDerivReason = '';
    drawerState.mgmtStatus = normalizeTicketStatus(ticket.status) === 'En espera' ? 'En espera' : 'En ejecución';
    drawerState.mgmtPriority = ticket.priority || 'normal';
    drawerState.mgmtCategory = resolveCategoryId(ticket.category);
    drawerState.mgmtResponsibles = [...(ticket.responsibles || [])];
    drawerState.mgmtWaitReason = ticket.waitingReason || '';
  }

  function openTicketDrawer(ticketId, triggerEl = null) {
    const ticket = TicketStore.getTicketById(ticketId);
    if (!ticket) return;
    lastDrawerTrigger = triggerEl || document.activeElement;
    savedPortalScrollY = window.scrollY;
    syncDrawerStateWithTicket(ticket);
    renderDrawerContent();

    const dlg = document.getElementById('detailDialog');
    if (!dlg.open) dlg.showModal();
    document.getElementById('drawerBody').scrollTop = 0;
    document.getElementById('drawerTicketTitle').focus();
  }

  function arraysEqual(a, b) {
    const aa = (a || []).map(normalizeAreaKey).sort();
    const bb = (b || []).map(normalizeAreaKey).sort();
    return aa.length === bb.length && aa.every((v, i) => v === bb[i]);
  }

  function hasDirtyChanges(ticket) {
    if (!ticket || !canManage()) return false;
    const st = normalizeTicketStatus(ticket.status);

    if (drawerState.activeInlinePanel === 'cancel' && drawerState.cancelReason.trim() !== '') return true;
    if (drawerState.activeInlinePanel === 'finalize' && (drawerState.finalizeResult.trim() !== '' || drawerState.finalizeAttachment !== null)) return true;
    if (drawerState.activeInlinePanel?.type === 'correct') {
      const entry = (ticket.timeline || []).find(e => String(e.id) === String(drawerState.activeInlinePanel.entryId));
      const origMins = Number(entry?.durationMinutes || 0);
      const newMins = (Number(drawerState.correctHours) || 0) * 60 + (Number(drawerState.correctMinutes) || 0);
      if (drawerState.correctReason.trim() !== '' || drawerState.correctDate !== (entry?.workDate || '') || newMins !== origMins) {
        return true;
      }
    }

    if (st === 'Pendiente de revisión') {
      if (drawerState.reviewMaintPriority !== '' || drawerState.reviewMaintResponsibles.length > 0) return true;
      if (drawerState.reviewDerivAreas.length > 0 || drawerState.reviewDerivReason.trim() !== '') return true;
      if (drawerState.cancelReason.trim() !== '') return true;
      return false;
    }

    if (st === 'En ejecución' || st === 'En espera') {
      const mgmtDirty =
        drawerState.mgmtStatus !== st ||
        drawerState.mgmtPriority !== (ticket.priority || '') ||
        drawerState.mgmtCategory !== resolveCategoryId(ticket.category) ||
        !arraysEqual(drawerState.mgmtResponsibles, ticket.responsibles || []) ||
        (drawerState.mgmtStatus === 'En espera' && drawerState.mgmtWaitReason.trim() !== (ticket.waitingReason || '').trim());

      const updDirty =
        drawerState.updText.trim() !== '' ||
        drawerState.updAttachments.length > 0 ||
        Number(drawerState.updHours) > 0 ||
        Number(drawerState.updMinutes) > 0;

      return mgmtDirty || updDirty;
    }

    return false;
  }

  function hasInlinePanelDirty(ticket) {
    if (!ticket || !drawerState.activeInlinePanel) return false;
    if (drawerState.activeInlinePanel === 'cancel') return drawerState.cancelReason.trim() !== '';
    if (drawerState.activeInlinePanel === 'finalize') return drawerState.finalizeResult.trim() !== '' || drawerState.finalizeAttachment !== null;
    if (drawerState.activeInlinePanel?.type === 'correct') {
      const entry = (ticket.timeline || []).find(e => String(e.id) === String(drawerState.activeInlinePanel.entryId));
      const origMins = Number(entry?.durationMinutes || 0);
      const newMins = (Number(drawerState.correctHours) || 0) * 60 + (Number(drawerState.correctMinutes) || 0);
      return drawerState.correctReason.trim() !== '' || drawerState.correctDate !== (entry?.workDate || '') || newMins !== origMins;
    }
    return false;
  }

  function showUnsavedBanner(actionDesc) {
    drawerState.pendingExitAction = actionDesc;
    const banner = document.getElementById('drawerUnsavedBanner');
    banner.hidden = false;
    const keepBtn = document.getElementById('btnKeepEditingUnsaved');
    keepBtn.setAttribute('aria-describedby', 'drawerUnsavedMsg');
    keepBtn.focus();
  }

  function hideUnsavedBanner() {
    drawerState.pendingExitAction = null;
    const banner = document.getElementById('drawerUnsavedBanner');
    if (banner) banner.hidden = true;
  }

  function requestCloseDrawer() {
    const ticket = TicketStore.getTicketById(drawerState.ticketId);
    if (!canManage() || !hasDirtyChanges(ticket)) {
      closeDrawerNow();
      return;
    }
    showUnsavedBanner({ kind: 'closeDrawer' });
  }

  function closeDrawerNow() {
    hideUnsavedBanner();
    const closedId = drawerState.ticketId;
    (drawerState.updAttachments || []).forEach(a => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
    if (drawerState.finalizeAttachment?.previewUrl) URL.revokeObjectURL(drawerState.finalizeAttachment.previewUrl);
    drawerState = createEmptyDrawerState();
    const dlg = document.getElementById('detailDialog');
    if (dlg.open) dlg.close('');
    requestAnimationFrame(() => {
      const target = lastDrawerTrigger && lastDrawerTrigger.isConnected
        ? lastDrawerTrigger
        : document.querySelector(`[data-ticket-card-id="${CSS.escape(closedId || '')}"] .card-btn-action`);
      if (target && typeof target.focus === 'function') {
        target.focus({ preventScroll: true });
      }
      window.scrollTo({ top: savedPortalScrollY, behavior: 'instant' });
    });
  }

  function renderOriginalRequestBlock(ticket, showOriginalAreaHint = false) {
    const origCat = getCategoryMeta(ticket.originalCategory || ticket.category);
    const attHtml = renderAttachmentRowList(ticket.attachments || []);
    return `
      <section class="drawer-section original-request-box">
        <div class="drawer-section-title">
          <span>SOLICITUD ORIGINAL</span>
        </div>
        <div class="original-meta-grid">
          <div class="detail-item">
            <span class="detail-label">Solicitado por</span>
            <span class="detail-value">${escapeHtml(ticket.requesterName || 'Usuario UCA')}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Área de atención</span>
            <span class="detail-value">${escapeHtml(origCat.fullName)}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Fecha de solicitud</span>
            <span class="detail-value">${escapeHtml(formatDateTime(ticket.createdAt))}</span>
          </div>
        </div>
        <div class="detail-item full" style="margin-top: 0.85rem;">
          <span class="detail-label">Descripción de la solicitud</span>
          <div class="detail-value" style="white-space: pre-wrap;">${escapeHtml(ticket.description)}</div>
        </div>
        ${showOriginalAreaHint && ticket.originalCategory !== ticket.category ? `
          <p class="drawer-subtle-note" style="margin-top: 0.55rem;">Área actual en gestión: ${escapeHtml(getCategoryMeta(ticket.category).fullName)}</p>
        ` : ''}
        ${attHtml ? `
          <div class="detail-item full" style="margin-top: 0.9rem;">
            <span class="detail-label">Archivos adjuntos</span>
            ${attHtml}
          </div>
        ` : ''}
      </section>
    `;
  }

  function renderAreaMultiChecklist(catalog, selectedAreas, prefix, customOpen, customDraft, disabled = false) {
    const selectedKeys = new Set((selectedAreas || []).map(normalizeAreaKey));
    return `
      <div class="area-checklist-box" data-checklist="${escapeHtml(prefix)}">
        ${catalog.map(area => {
          const checked = selectedKeys.has(normalizeAreaKey(area));
          return `
            <label class="area-check-row">
              <input type="checkbox" class="area-check-input" data-area-check="${escapeHtml(prefix)}" value="${escapeHtml(area)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
              <span>${escapeHtml(area)}</span>
            </label>
          `;
        }).join('')}
        ${!disabled ? (
          customOpen
            ? `
              <div class="add-area-inline-row">
                <input type="text" id="${escapeHtml(prefix)}NewAreaInput" class="add-area-input" value="${escapeHtml(customDraft)}" placeholder="Nombre del área (ej. Everest)" maxlength="100" aria-label="Nombre de nueva área responsable">
                <button type="button" class="btn btn-primary btn-compact" id="${escapeHtml(prefix)}ConfirmAddArea">Agregar</button>
                <button type="button" class="btn btn-secondary btn-compact" id="${escapeHtml(prefix)}CancelAddArea">Cancelar</button>
              </div>
            `
            : `<button type="button" class="btn-add-area-inline" data-open-add-area="${escapeHtml(prefix)}">+ Agregar área</button>`
        ) : ''}
      </div>
    `;
  }

  function bindAreaChecklistEvents(container, prefix, getList, setList, getOpen, setOpen, getDraft, setDraft) {
    container.querySelectorAll(`[data-area-check="${prefix}"]`).forEach(cb => {
      cb.addEventListener('change', () => {
        const current = [...getList()];
        const val = cleanAreaName(cb.value);
        const key = normalizeAreaKey(val);
        if (cb.checked) {
          if (!current.some(x => normalizeAreaKey(x) === key)) current.push(val);
        } else {
          const filtered = current.filter(x => normalizeAreaKey(x) !== key);
          setList(filtered);
          return;
        }
        setList(current);
      });
    });

    container.querySelector(`[data-open-add-area="${prefix}"]`)?.addEventListener('click', () => {
      setOpen(true);
      renderDrawerContent();
      document.getElementById(`${prefix}NewAreaInput`)?.focus();
    });

    const inputEl = document.getElementById(`${prefix}NewAreaInput`);
    if (inputEl) {
      inputEl.addEventListener('input', () => setDraft(inputEl.value));
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          document.getElementById(`${prefix}ConfirmAddArea`)?.click();
        }
      });
    }

    document.getElementById(`${prefix}ConfirmAddArea`)?.addEventListener('click', () => {
      const raw = cleanAreaName(getDraft());
      if (!raw) {
        showToast('Escribí el nombre del área que querés agregar.');
        document.getElementById(`${prefix}NewAreaInput`)?.focus();
        return;
      }
      const key = normalizeAreaKey(raw);
      const catalog = TicketStore.getAreaCatalog();
      const existing = catalog.find(a => normalizeAreaKey(a) === key);
      const chosen = existing || raw;
      if (!existing) {
        if (online) {
          areaCatalog.push(chosen);
        } else {
          TicketStore.registerAreasLocally([chosen]);
        }
      }
      const current = [...getList()];
      if (!current.some(x => normalizeAreaKey(x) === key)) current.push(chosen);
      setList(current);
      setOpen(false);
      setDraft('');
      renderDrawerContent();
    });

    document.getElementById(`${prefix}CancelAddArea`)?.addEventListener('click', () => {
      setOpen(false);
      setDraft('');
      renderDrawerContent();
    });
  }

  function renderTimelineEntryHtml(entry, ticket, canEditTime) {
    const isAdmin = canManage();
    const isUpdate = entry.type === 'actualizacion';
    const isPublic = entry.visibility === 'public';
    const badgeLabel = isUpdate
      ? (isPublic ? 'Visible para la UCA' : 'Nota interna')
      : entry.type === 'derivacion'
        ? 'Derivación · Visible para la UCA'
        : entry.type === 'cancelacion'
          ? 'Cancelación · Visible para la UCA'
          : entry.type === 'finalizacion'
            ? 'Finalización · Visible para la UCA'
            : entry.type === 'espera'
              ? 'En espera · Visible para la UCA'
              : 'Evento del sistema';

    const badgeClass = isUpdate && !isPublic ? 'tl-badge-internal' : isUpdate ? 'tl-badge-public' : 'tl-badge-event';

    let bodyHtml = `<div class="tl-text">${escapeHtml(entry.text || '')}</div>`;
    if (entry.type === 'gestion' && entry.metadata?.changes) {
      const ch = entry.metadata.changes;
      const diffs = [];
      if (ch.estado) diffs.push(`Estado: ${ch.estado.from} → ${ch.estado.to}`);
      if (ch.prioridad) {
        const pFrom = getPriorityMeta(ch.prioridad.from)?.label || 'Pendiente';
        const pTo = getPriorityMeta(ch.prioridad.to)?.label || 'Pendiente';
        diffs.push(`Prioridad: ${pFrom} → ${pTo}`);
      }
      if (ch.categoria) diffs.push(`Área: ${getCategoryMeta(ch.categoria.from).fullName} → ${getCategoryMeta(ch.categoria.to).fullName}`);
      if (ch.responsables) diffs.push(`Responsables: ${formatAreaList(ch.responsables.from)} → ${formatAreaList(ch.responsables.to)}`);
      if (diffs.length) {
        bodyHtml = `<div class="tl-text">${escapeHtml(diffs.join(' · '))}</div>`;
      }
    } else if (entry.type === 'inicio' && entry.metadata) {
      const pLabel = getPriorityMeta(entry.metadata.prioridad)?.label || '';
      const rLabel = formatAreaList(entry.metadata.responsables || []);
      bodyHtml = `
        <div class="tl-text">${escapeHtml(entry.text)}</div>
        <div class="tl-sub-meta">Estado: En ejecución${pLabel ? ` · Prioridad: ${escapeHtml(pLabel)}` : ''}${rLabel ? ` · Responsables: ${escapeHtml(rLabel)}` : ''}</div>
      `;
    } else if (entry.type === 'espera') {
      bodyHtml = `
        <div class="tl-text"><strong>Motivo de espera:</strong> ${escapeHtml(entry.text)}</div>
        <div class="tl-sub-meta">Estado: En espera</div>
      `;
    } else if (entry.type === 'derivacion') {
      bodyHtml = `
        <div class="tl-text">${escapeHtml(entry.text)}</div>
        <div class="tl-sub-meta">Derivado a: ${escapeHtml(formatAreaList(entry.metadata?.areasDerivacion || ticket.derivationAreas || []))}</div>
      `;
    } else if (entry.type === 'correccion_horas' && entry.metadata) {
      const m = entry.metadata;
      const dateStr = m.prevDate === m.newDate
        ? formatShortDate(m.newDate)
        : `${formatShortDate(m.prevDate)} → ${formatShortDate(m.newDate)}`;
      bodyHtml = `
        <div class="tl-text">Se corrigió un registro de horas · Fecha: ${escapeHtml(dateStr)} · Anterior: ${escapeHtml(formatDurationHuman(m.prevMinutes))} → Nuevo: ${escapeHtml(formatDurationHuman(m.newMinutes))}</div>
        ${isAdmin && m.reason ? `<div class="tl-sub-meta">Motivo interno: ${escapeHtml(m.reason)}</div>` : ''}
      `;
    }

    const attHtml = renderAttachmentRowList(entry.attachments || []);
    const mins = Number(entry.durationMinutes) || 0;
    const hasTimeRecord = !isSystems() && (mins > 0 || (entry.corrections || []).length > 0);
    const timeText = hasTimeRecord
      ? formatDurationHuman(mins)
      : (isUpdate && !isSystems() ? 'Sin horas registradas' : '');

    const isCorrectingThis = isAdmin && drawerState.activeInlinePanel?.type === 'correct' && String(drawerState.activeInlinePanel.entryId) === String(entry.id);

    const correctionBoxHtml = isCorrectingThis ? `
      <div class="inline-correction-box" id="inlineCorrectionBox">
        <div class="inline-correction-head">Corregir registro de horas</div>
        <p class="drawer-subtle-note">Valor actual: ${escapeHtml(formatShortDate(entry.workDate))} · ${escapeHtml(formatDurationHuman(mins))}. Se conservará el historial de auditoría y se recalcularán los saldos desde el mes afectado.</p>
        <div class="form-grid" style="margin-top: 0.65rem;">
          <div class="form-group">
            <label for="corrDateInput">Fecha del trabajo <span class="req">*</span></label>
            <input type="date" id="corrDateInput" value="${escapeHtml(drawerState.correctDate)}" max="${escapeHtml(argentinaNow().slice(0, 10))}">
          </div>
          <div class="form-group">
            <div class="hm-pair">
              <div>
                <label for="corrHoursInput">Horas</label>
                <input type="number" id="corrHoursInput" min="0" max="500" step="1" value="${escapeHtml(drawerState.correctHours)}">
              </div>
              <div>
                <label for="corrMinutesInput">Minutos</label>
                <input type="number" id="corrMinutesInput" min="0" max="59" step="1" value="${escapeHtml(drawerState.correctMinutes)}">
              </div>
            </div>
          </div>
          <div class="form-group col-full">
            <label for="corrReasonInput">Motivo de la corrección <span class="req">*</span></label>
            <input type="text" id="corrReasonInput" maxlength="1000" value="${escapeHtml(drawerState.correctReason)}" placeholder="Explicá por qué se corrige este registro (auditoría interna)">
          </div>
        </div>
        ${drawerState.blockError ? `<div class="inline-alert-banner danger" style="margin-top:0.65rem;">${escapeHtml(drawerState.blockError)}</div>` : ''}
        <div class="inline-panel-actions">
          <button type="button" class="btn btn-secondary btn-compact" id="btnCancelCorrection">Cancelar</button>
          <button type="button" class="btn btn-primary btn-compact" id="btnSaveCorrection" ${drawerState.isBusy ? 'disabled' : ''}>Guardar corrección</button>
        </div>
      </div>
    ` : '';

    return `
      <li class="timeline-row ${isUpdate && !isPublic ? 'is-internal' : ''}" data-entry-id="${escapeHtml(entry.id)}">
        <div class="timeline-main">
          <div class="timeline-head">
            <span class="tl-author">${escapeHtml(entry.authorName || 'Karín')}</span>
            <span class="tl-sep">·</span>
            <time class="tl-date">${escapeHtml(formatTimelineDateTime(entry.createdAt))}</time>
            ${isAdmin ? `<span class="tl-badge ${badgeClass}">${escapeHtml(badgeLabel)}</span>` : ''}
          </div>
          ${bodyHtml}
          ${attHtml}
          ${correctionBoxHtml}
        </div>
        ${timeText ? `
          <div class="timeline-time-col">
            ${hasTimeRecord ? `<span class="tl-time-label">Tiempo registrado:</span>` : ''}
            <span class="tl-time-val ${hasTimeRecord ? 'has-hours' : ''}">${escapeHtml(timeText)}</span>
            ${hasTimeRecord && entry.workDate ? `<span class="tl-work-date">${escapeHtml(formatShortDate(entry.workDate))}</span>` : ''}
            ${isAdmin && canEditTime && hasTimeRecord && !entry.isLegacy && !isCorrectingThis ? `
              <button type="button" class="btn-correct-time" data-correct-entry="${escapeHtml(entry.id)}">Corregir registro</button>
            ` : ''}
          </div>
        ` : ''}
      </li>
    `;
  }

  function renderDrawerContent() {
    const ticket = TicketStore.getTicketById(drawerState.ticketId);
    if (!ticket) return;

    const st = normalizeTicketStatus(ticket.status);
    const stClass = statusTextClass(st);
    const prio = getPriorityMeta(ticket.priority);
    const isAdmin = canManage();

    document.getElementById('drawerHeaderMeta').innerHTML = `
      <span class="ticket-code">#${escapeHtml(ticket.id)}</span>
      <span class="status-pill-inline ${escapeHtml(stClass)}">${escapeHtml(st)}</span>
    `;
    document.getElementById('drawerTicketTitle').textContent = ticket.title;

    document.getElementById('drawerConflictBanner').hidden = !drawerState.conflictDetected;

    const container = document.getElementById('drawerDynamicContent');
    const footer = document.getElementById('drawerFooter');

    if (!isAdmin) {
      renderUcaReadonlyDrawer(ticket, st, prio, container, footer);
      return;
    }

    if (st === 'Pendiente de revisión') {
      renderKarinPendingDrawer(ticket, container, footer);
      return;
    }

    if (st === 'En ejecución' || st === 'En espera') {
      renderKarinExecutionDrawer(ticket, st, prio, container, footer);
      return;
    }

    renderKarinClosedDrawer(ticket, st, prio, container, footer);
  }

  function renderUcaReadonlyDrawer(ticket, st, prio, container, footer) {
    const cat = getCategoryMeta(ticket.category);
    const origCat = getCategoryMeta(ticket.originalCategory || ticket.category);
    const totalMins = ticket.totalMinutes || 0;
    const isDerived = st === 'Derivada para presupuesto';
    const isCancelledUnassigned = st === 'Cancelado' && !prio && !(ticket.responsibles || []).length;

    let priorityDisplay = 'Pendiente';
    if (isDerived || isCancelledUnassigned) priorityDisplay = 'No aplica';
    else if (prio) priorityDisplay = `${prio.label} · ${prio.sla}`;

    let respLabel = isDerived ? 'Derivado a' : 'Responsables';
    let respDisplay = 'Pendiente de asignación';
    if (isDerived) respDisplay = (ticket.derivationAreas || []).length ? formatAreaList(ticket.derivationAreas) : 'No aplica';
    else if (isCancelledUnassigned) respDisplay = 'No aplica';
    else if ((ticket.responsibles || []).length) respDisplay = formatAreaList(ticket.responsibles);

    const firstRespText = ticket.firstResponseAt ? formatDateTime(ticket.firstResponseAt) : 'Pendiente';
    const hoursDisplay = isDerived && totalMins === 0 ? 'No aplica' : formatHoursFromMinutes(totalMins);
    const hoursSub = isDerived && totalMins === 0 ? 'Evaluación fuera de bolsa' : 'Tiempo registrado para este ticket';

    const attHtml = renderAttachmentRowList(ticket.attachments || []);
    const timelineItems = ticket.timeline || [];

    let closureBanner = '';
    if (isDerived && ticket.derivationReason) {
      closureBanner = `
        <section class="drawer-section closure-summary-box">
          <div class="drawer-section-title"><span>DERIVACIÓN PARA PRESUPUESTO</span></div>
          <p><strong>Derivado a:</strong> ${escapeHtml(formatAreaList(ticket.derivationAreas || []))}</p>
          <p style="margin-top: 0.4rem;"><strong>Motivo de la derivación:</strong> ${escapeHtml(ticket.derivationReason)}</p>
        </section>
      `;
    } else if (st === 'Cancelado' && ticket.cancellationReason) {
      closureBanner = `
        <section class="drawer-section closure-summary-box danger">
          <div class="drawer-section-title"><span>TICKET CANCELADO</span></div>
          <p><strong>Motivo de cancelación:</strong> ${escapeHtml(ticket.cancellationReason)}</p>
        </section>
      `;
    } else if (st === 'Finalizado' && ticket.closureResult) {
      closureBanner = `
        <section class="drawer-section closure-summary-box success">
          <div class="drawer-section-title"><span>RESULTADO DEL TRABAJO</span></div>
          <p>${escapeHtml(ticket.closureResult)}</p>
        </section>
      `;
    }

    container.innerHTML = `
      <div class="drawer-view-heading">DETALLE DEL TICKET</div>

      <section class="drawer-section">
        <div class="drawer-section-title"><span>INFORMACIÓN DE LA SOLICITUD</span></div>
        <div class="detail-grid-3">
          <div class="detail-item">
            <span class="detail-label">Solicitado por</span>
            <span class="detail-value">${escapeHtml(ticket.requesterName || 'Usuario UCA')}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Área de atención</span>
            <span class="detail-value">${escapeHtml(cat.fullName)}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">${escapeHtml(respLabel)}</span>
            <span class="detail-value">${escapeHtml(respDisplay)}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Fecha de solicitud</span>
            <span class="detail-value">${escapeHtml(formatDateTime(ticket.createdAt))}</span>
          </div>
          <div class="detail-item">
            <span class="detail-label">Prioridad</span>
            <span class="detail-value">${escapeHtml(priorityDisplay)}${prio && !isDerived ? `<small class="detail-sub-hint">Plazo de primera respuesta</small>` : ''}</span>
          </div>
          ${!isSystems() ? `
            <div class="detail-item">
              <span class="detail-label">Primera respuesta</span>
              <span class="detail-value">${escapeHtml(firstRespText)}</span>
            </div>
          ` : ''}
          <div class="detail-item">
            <span class="detail-label">Estado</span>
            <span class="detail-value ${escapeHtml(statusTextClass(st))}" style="font-weight:700;">${escapeHtml(st)}</span>
          </div>
          ${!isSystems() ? `
            <div class="detail-item">
              <span class="detail-label">Horas utilizadas</span>
              <span class="detail-value"><strong>${escapeHtml(hoursDisplay)}</strong><small class="detail-sub-hint">${escapeHtml(hoursSub)}</small></span>
            </div>
          ` : ''}
        </div>
      </section>

      <section class="drawer-section">
        <div class="drawer-section-title"><span>DESCRIPCIÓN DE LA SOLICITUD</span></div>
        <div class="detail-value" style="white-space: pre-wrap;">${escapeHtml(ticket.description)}</div>
        ${ticket.originalCategory !== ticket.category ? `
          <p class="drawer-subtle-note" style="margin-top: 0.65rem;">Área seleccionada al enviar el pedido: ${escapeHtml(origCat.fullName)}</p>
        ` : ''}
      </section>

      ${attHtml ? `
        <section class="drawer-section">
          <div class="drawer-section-title"><span>IMÁGENES ADJUNTAS</span></div>
          ${attHtml}
        </section>
      ` : ''}

      ${closureBanner}

      <section class="drawer-section">
        <div class="drawer-section-title"><span>HISTORIAL DEL TICKET</span></div>
        <p class="drawer-subtle-note" style="margin-bottom: 0.85rem;">Actualizaciones del equipo de soporte</p>
        ${timelineItems.length > 0
          ? `<ul class="timeline-list">${timelineItems.map(e => renderTimelineEntryHtml(e, ticket, false)).join('')}</ul>`
          : '<p class="drawer-subtle-note">Todavía no hay actualizaciones registradas.</p>'}
      </section>

      ${!isSystems() ? `
        <div class="drawer-total-box">
          <strong>Total de horas utilizadas: ${escapeHtml(hoursDisplay)}</strong>
          <span>${isDerived && totalMins === 0 ? 'Las derivaciones para presupuesto aparte no consumen horas de la bolsa mensual.' : 'El total incluye el trabajo registrado por soporte.'}</span>
        </div>
      ` : ''}
    `;

    bindAttachmentViewButtons(container);

    footer.innerHTML = `
      <div></div>
      <div class="drawer-footer-actions">
        <button type="button" class="btn btn-secondary" id="btnCloseDrawerFooter">Cerrar</button>
      </div>
    `;
    document.getElementById('btnCloseDrawerFooter').addEventListener('click', requestCloseDrawer);
  }

  function renderKarinPendingDrawer(ticket, container, footer) {
    const catalog = TicketStore.getAreaCatalog();
    const isDeriv = drawerState.reviewFrame === 'presupuesto_aparte';
    const isCancelOpen = drawerState.activeInlinePanel === 'cancel';
    const formLocked = isCancelOpen || drawerState.isBusy;

    container.innerHTML = `
      <div class="drawer-view-heading">REVISIÓN DE SOLICITUD</div>

      ${renderOriginalRequestBlock(ticket)}

      <section class="drawer-section ${formLocked ? 'is-muted-readonly' : ''}">
        <div class="form-group">
          <span class="field-label">ENCUADRE DE LA SOLICITUD <span class="req">*</span></span>
          <div class="frame-choice-grid" role="radiogroup" aria-label="Encuadre de la solicitud">
            <label class="frame-choice-card ${!isDeriv ? 'selected' : ''}">
              <input type="radio" name="reviewFrame" value="mantenimiento" ${!isDeriv ? 'checked' : ''} ${formLocked ? 'disabled' : ''}>
              <span>
                <strong>Dentro del mantenimiento</strong>
                <small>Se gestiona dentro de la bolsa mensual.</small>
              </span>
            </label>
            <label class="frame-choice-card ${isDeriv ? 'selected' : ''}">
              <input type="radio" name="reviewFrame" value="presupuesto_aparte" ${isDeriv ? 'checked' : ''} ${formLocked ? 'disabled' : ''}>
              <span>
                <strong>Requiere presupuesto aparte</strong>
                <small>Se deriva para evaluar alcance y presupuesto.</small>
              </span>
            </label>
          </div>
        </div>

        ${!isDeriv ? `
          <div style="margin-top: 1.25rem;">
            <span class="field-label">PRIORIDAD <span class="req">*</span></span>
            <div class="priority-card-grid" role="radiogroup" aria-label="Prioridad de primera respuesta">
              ${CONFIG.priorities.map(p => `
                <label class="priority-choice-card ${drawerState.reviewMaintPriority === p.id ? 'selected' : ''}">
                  <input type="radio" name="reviewPriority" value="${escapeHtml(p.id)}" ${drawerState.reviewMaintPriority === p.id ? 'checked' : ''} ${formLocked ? 'disabled' : ''}>
                  <span>
                    <strong>${escapeHtml(p.label.toUpperCase())}</strong>
                    <small>${escapeHtml(p.sla.toUpperCase())}</small>
                  </span>
                </label>
              `).join('')}
            </div>
            <p class="drawer-subtle-note" style="margin-top: 0.4rem;">Los plazos corresponden a la primera respuesta.</p>
          </div>

          <div style="margin-top: 1.25rem;">
            <span class="field-label">ÁREAS RESPONSABLES <span class="req">*</span></span>
            ${renderAreaMultiChecklist(catalog, drawerState.reviewMaintResponsibles, 'revMaint', drawerState.reviewCustomAreaOpen, drawerState.reviewCustomAreaDraft, formLocked)}
          </div>
        ` : `
          <div style="margin-top: 1.35rem;">
            <h3 class="drawer-sub-heading">DERIVACIÓN PARA PRESUPUESTO</h3>
            <span class="field-label">ÁREA DE DERIVACIÓN <span class="req">*</span></span>
            <p class="drawer-subtle-note" style="margin-bottom: 0.45rem;">Seleccioná una o más áreas.</p>
            ${renderAreaMultiChecklist(catalog, drawerState.reviewDerivAreas, 'revDeriv', drawerState.reviewCustomAreaOpen, drawerState.reviewCustomAreaDraft, formLocked)}

            <div class="form-group" style="margin-top: 1.15rem;">
              <label for="reviewDerivReasonInput">MOTIVO DE LA DERIVACIÓN <span class="req">*</span></label>
              <span class="field-hint">Será visible para la UCA.</span>
              <textarea id="reviewDerivReasonInput" maxlength="4000" placeholder="Explicá por qué esta solicitud requiere evaluación y presupuesto aparte." ${formLocked ? 'disabled' : ''}>${escapeHtml(drawerState.reviewDerivReason)}</textarea>
              <p class="drawer-subtle-note">No descuenta horas de la bolsa mensual. La derivación no implica la aprobación del presupuesto.</p>
            </div>
          </div>
        `}

        ${!isCancelOpen && drawerState.blockError ? `<div class="inline-alert-banner danger" style="margin-top: 1rem;">${escapeHtml(drawerState.blockError)}</div>` : ''}
      </section>

      ${isCancelOpen ? renderInlineCancelBlock(ticket) : ''}
    `;

    bindAttachmentViewButtons(container);

    if (!formLocked) {
      container.querySelectorAll('input[name="reviewFrame"]').forEach(r => {
        r.addEventListener('change', () => {
          drawerState.reviewFrame = r.value;
          drawerState.reviewCustomAreaOpen = false;
          drawerState.blockError = '';
          renderDrawerContent();
        });
      });

      container.querySelectorAll('input[name="reviewPriority"]').forEach(r => {
        r.addEventListener('change', () => {
          drawerState.reviewMaintPriority = r.value;
          drawerState.blockError = '';
          renderDrawerContent();
        });
      });

      if (!isDeriv) {
        bindAreaChecklistEvents(
          container, 'revMaint',
          () => drawerState.reviewMaintResponsibles,
          v => { drawerState.reviewMaintResponsibles = v; },
          () => drawerState.reviewCustomAreaOpen,
          v => { drawerState.reviewCustomAreaOpen = v; },
          () => drawerState.reviewCustomAreaDraft,
          v => { drawerState.reviewCustomAreaDraft = v; }
        );
      } else {
        bindAreaChecklistEvents(
          container, 'revDeriv',
          () => drawerState.reviewDerivAreas,
          v => { drawerState.reviewDerivAreas = v; },
          () => drawerState.reviewCustomAreaOpen,
          v => { drawerState.reviewCustomAreaOpen = v; },
          () => drawerState.reviewCustomAreaDraft,
          v => { drawerState.reviewCustomAreaDraft = v; }
        );
        document.getElementById('reviewDerivReasonInput')?.addEventListener('input', (e) => {
          drawerState.reviewDerivReason = e.target.value;
          drawerState.blockError = '';
        });
      }
    }

    if (isCancelOpen) {
      bindInlineCancelEvents(ticket, footer);
      return;
    }

    footer.innerHTML = `
      <div class="drawer-footer-left">
        <button type="button" class="btn btn-danger-square" id="btnOpenCancelBlock">Cancelar ticket</button>
        <span class="drawer-footer-hint">${!isDeriv ? 'Al iniciar, el estado pasa a <strong>En ejecución</strong>.' : 'Estado al confirmar: <strong>Derivada para presupuesto</strong>'}</span>
      </div>
      <div class="drawer-footer-actions">
        ${!isDeriv
          ? `<button type="button" class="btn btn-primary" id="btnStartMaintenance" ${drawerState.isBusy ? 'disabled' : ''}>INICIAR SOLICITUD</button>`
          : `<button type="button" class="btn btn-primary" id="btnDeriveBudget" ${drawerState.isBusy ? 'disabled' : ''}>DERIVAR Y CERRAR SOLICITUD</button>`
        }
      </div>
    `;

    document.getElementById('btnOpenCancelBlock').addEventListener('click', () => {
      drawerState.activeInlinePanel = 'cancel';
      drawerState.blockError = '';
      renderDrawerContent();
      document.getElementById('inlineCancelBox')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById('cancelReasonInput')?.focus();
    });

    document.getElementById('btnStartMaintenance')?.addEventListener('click', () => submitStartMaintenance(ticket));
    document.getElementById('btnDeriveBudget')?.addEventListener('click', () => submitDeriveBudget(ticket));
  }

  function renderKarinExecutionDrawer(ticket, st, prio, container, footer) {
    const catalog = TicketStore.getAreaCatalog();
    const totalMins = ticket.totalMinutes || 0;
    const isCancelOpen = drawerState.activeInlinePanel === 'cancel';
    const isFinalizeOpen = drawerState.activeInlinePanel === 'finalize';
    const closingOpen = isCancelOpen || isFinalizeOpen;
    const blocksLocked = closingOpen || drawerState.isBusy;
    const timelineItems = ticket.timeline || [];

    container.innerHTML = `
      <div class="drawer-view-heading">GESTIÓN DEL TICKET</div>

      ${renderOriginalRequestBlock(ticket, true)}

      ${closingOpen ? `
        <section class="drawer-section">
          <div class="detail-grid-4">
            <div class="detail-item"><span class="detail-label">Estado</span><span class="detail-value ${escapeHtml(statusTextClass(st))}" style="font-weight:700;">${escapeHtml(st)}</span></div>
            <div class="detail-item"><span class="detail-label">Prioridad</span><span class="detail-value">${prio ? escapeHtml(`${prio.label} · ${prio.sla}`) : 'Pendiente'}</span></div>
            <div class="detail-item"><span class="detail-label">Responsables</span><span class="detail-value">${escapeHtml(formatAreaList(ticket.responsibles || []))}</span></div>
            <div class="detail-item"><span class="detail-label">Horas utilizadas</span><span class="detail-value"><strong>${escapeHtml(formatHoursFromMinutes(totalMins))}</strong></span></div>
          </div>
        </section>
      ` : `
        <div class="drawer-exec-grid">
          <section class="drawer-section">
            <div class="drawer-section-title"><span>REGISTRAR ACTUALIZACIÓN</span></div>

            <div class="form-group">
              <span class="field-label">VISIBILIDAD</span>
              <div class="visibility-radios" role="radiogroup" aria-label="Visibilidad de la actualización">
                <label class="radio-inline-label">
                  <input type="radio" name="updVisibility" value="public" ${drawerState.updVisibility === 'public' ? 'checked' : ''} ${blocksLocked ? 'disabled' : ''}>
                  <span>Visible para la UCA</span>
                </label>
                <label class="radio-inline-label">
                  <input type="radio" name="updVisibility" value="internal" ${drawerState.updVisibility === 'internal' ? 'checked' : ''} ${blocksLocked ? 'disabled' : ''}>
                  <span>Solo equipo interno</span>
                </label>
              </div>
            </div>

            <div class="form-group" style="margin-top: 0.9rem;">
              <label for="updTextInput">DETALLE DE LA ACTUALIZACIÓN <span class="req">*</span></label>
              <textarea id="updTextInput" maxlength="8000" placeholder="Contá qué se hizo, qué falta o qué necesitás confirmar." ${blocksLocked ? 'disabled' : ''}>${escapeHtml(drawerState.updText)}</textarea>
            </div>

            <div class="form-group" style="margin-top: 0.75rem;">
              <input type="file" id="updFileInput" class="visually-hidden" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf" multiple>
              <button type="button" class="btn-inline-attach" id="btnUpdAttach" ${blocksLocked ? 'disabled' : ''}>+ Adjuntar archivo</button>
              ${drawerState.updAttachments.length ? `
                <div class="staged-files-list">
                  ${drawerState.updAttachments.map(a => `
                    <div class="staged-file-chip ${a.status === 'error' ? 'is-error' : a.status === 'uploaded' ? 'is-ok' : ''}">
                      <span>${escapeHtml(a.name)} (${escapeHtml(formatBytes(a.size))})${a.status === 'error' ? ` — Error: ${escapeHtml(a.errorMsg)}` : a.status === 'uploaded' ? ' — Listo' : ''}</span>
                      ${a.status !== 'uploaded' ? `<button type="button" class="btn-chip-remove" data-rm-upd-att="${escapeHtml(a.localId)}" aria-label="Quitar ${escapeHtml(a.name)}">×</button>` : ''}
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>

            <div class="form-group" style="margin-top: 0.95rem;">
              <span class="field-label">TIEMPO (OPCIONAL)</span>
              <div class="time-row-3">
                <div>
                  <label for="updDateInput" class="mini-label">Fecha</label>
                  <input type="date" id="updDateInput" value="${escapeHtml(drawerState.updWorkDate)}" max="${escapeHtml(argentinaNow().slice(0, 10))}" ${blocksLocked ? 'disabled' : ''}>
                </div>
                <div>
                  <label for="updHoursInput" class="mini-label">Horas</label>
                  <input type="number" id="updHoursInput" min="0" max="500" step="1" value="${escapeHtml(drawerState.updHours)}" ${blocksLocked ? 'disabled' : ''}>
                </div>
                <div>
                  <label for="updMinutesInput" class="mini-label">Minutos</label>
                  <input type="number" id="updMinutesInput" min="0" max="59" step="1" value="${escapeHtml(drawerState.updMinutes)}" ${blocksLocked ? 'disabled' : ''}>
                </div>
              </div>
              <span class="field-hint">Dejalo en cero si solo estás informando un avance.</span>
            </div>

            ${drawerState.blockError && drawerState.blockErrorTarget === 'update' ? `<div class="inline-alert-banner danger" style="margin-top:0.75rem;">${escapeHtml(drawerState.blockError)}</div>` : ''}

            <div style="display:flex; justify-content:flex-end; margin-top: 1rem;">
              <button type="button" class="btn btn-primary btn-compact" id="btnSaveUpdate" ${blocksLocked ? 'disabled' : ''}>GUARDAR ACTUALIZACIÓN</button>
            </div>
          </section>

          <div class="drawer-right-col">
            <section class="drawer-section">
              <div class="drawer-section-title"><span>GESTIÓN</span></div>
              <div class="form-group">
                <label for="mgmtStatusSelect">ESTADO</label>
                <select id="mgmtStatusSelect" ${blocksLocked ? 'disabled' : ''}>
                  <option value="En ejecución" ${drawerState.mgmtStatus === 'En ejecución' ? 'selected' : ''}>En ejecución</option>
                  <option value="En espera" ${drawerState.mgmtStatus === 'En espera' ? 'selected' : ''}>En espera</option>
                </select>
              </div>

              ${drawerState.mgmtStatus === 'En espera' ? `
                <div class="form-group" style="margin-top: 0.75rem;">
                  <label for="mgmtWaitReasonInput">MOTIVO DE LA ESPERA <span class="req">*</span></label>
                  <span class="field-hint">Será visible para la UCA.</span>
                  <textarea id="mgmtWaitReasonInput" rows="2" maxlength="4000" placeholder="Explicá qué falta o qué respuesta se espera." ${blocksLocked ? 'disabled' : ''}>${escapeHtml(drawerState.mgmtWaitReason)}</textarea>
                </div>
              ` : ''}

              <div class="form-group" style="margin-top: 0.75rem;">
                <label for="mgmtPrioritySelect">PRIORIDAD</label>
                <select id="mgmtPrioritySelect" ${blocksLocked ? 'disabled' : ''}>
                  ${CONFIG.priorities.map(p => `<option value="${escapeHtml(p.id)}" ${drawerState.mgmtPriority === p.id ? 'selected' : ''}>${escapeHtml(p.label)} · ${escapeHtml(p.sla)}</option>`).join('')}
                </select>
              </div>

              <div class="form-group" style="margin-top: 0.75rem;">
                <label for="mgmtCategorySelect">ÁREA DE ATENCIÓN</label>
                <select id="mgmtCategorySelect" ${blocksLocked ? 'disabled' : ''}>
                  ${CONFIG.serviceCategories.map(c => `<option value="${escapeHtml(c.id)}" ${drawerState.mgmtCategory === c.id ? 'selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}
                </select>
              </div>

              <div class="form-group" style="margin-top: 0.75rem;">
                <span class="field-label">ÁREAS RESPONSABLES</span>
                ${renderAreaMultiChecklist(catalog, drawerState.mgmtResponsibles, 'mgmt', drawerState.mgmtCustomAreaOpen, drawerState.mgmtCustomAreaDraft, blocksLocked)}
              </div>

              ${drawerState.blockError && drawerState.blockErrorTarget === 'mgmt' ? `<div class="inline-alert-banner danger" style="margin-top:0.75rem;">${escapeHtml(drawerState.blockError)}</div>` : ''}

              <div style="display:flex; justify-content:flex-end; margin-top: 0.9rem;">
                <button type="button" class="btn btn-secondary btn-compact" id="btnSaveManagement" ${blocksLocked ? 'disabled' : ''}>GUARDAR GESTIÓN</button>
              </div>
            </section>

            <section class="drawer-section drawer-hours-card">
              <div class="drawer-section-title" style="margin-bottom:0.35rem;"><span>HORAS UTILIZADAS</span></div>
              <div class="drawer-hours-big">${escapeHtml(formatHoursFromMinutes(totalMins))}</div>
              <p class="drawer-subtle-note">Tiempo registrado para este ticket</p>
            </section>
          </div>
        </div>
      `}

      <section class="drawer-section">
        <div class="drawer-section-title"><span>HISTORIAL</span></div>
        ${timelineItems.length > 0
          ? `<ul class="timeline-list">${timelineItems.map(e => renderTimelineEntryHtml(e, ticket, !closingOpen)).join('')}</ul>`
          : '<p class="drawer-subtle-note">Todavía no se registraron actualizaciones.</p>'}
      </section>

      ${isCancelOpen ? renderInlineCancelBlock(ticket) : ''}
      ${isFinalizeOpen ? renderInlineFinalizeBlock(ticket) : ''}
    `;

    bindAttachmentViewButtons(container);
    bindTimelineCorrectionButtons(container, ticket);

    if (!closingOpen) {
      container.querySelectorAll('input[name="updVisibility"]').forEach(r => {
        r.addEventListener('change', () => {
          drawerState.updVisibility = r.value;
        });
      });

      document.getElementById('updTextInput')?.addEventListener('input', (e) => {
        drawerState.updText = e.target.value;
        if (drawerState.blockErrorTarget === 'update') drawerState.blockError = '';
      });
      document.getElementById('updDateInput')?.addEventListener('change', (e) => {
        drawerState.updWorkDate = e.target.value;
      });
      document.getElementById('updHoursInput')?.addEventListener('input', (e) => {
        drawerState.updHours = e.target.value;
      });
      document.getElementById('updMinutesInput')?.addEventListener('input', (e) => {
        drawerState.updMinutes = e.target.value;
      });

      const updFileInput = document.getElementById('updFileInput');
      document.getElementById('btnUpdAttach')?.addEventListener('click', () => updFileInput?.click());
      updFileInput?.addEventListener('change', () => {
        const files = [...(updFileInput.files || [])];
        for (const f of files) {
          if (drawerState.updAttachments.length >= CONFIG.attachments.maxFiles) {
            showToast(`Podés adjuntar hasta ${CONFIG.attachments.maxFiles} archivos por actualización.`);
            break;
          }
          if (!CONFIG.attachments.allowedUpdateMimes.includes(f.type)) {
            showToast(`"${f.name}" no es un formato permitido (PNG, JPG, WebP, GIF o PDF).`);
            continue;
          }
          if (f.size <= 0 || f.size > CONFIG.attachments.maxBytesPerFile) {
            showToast(`"${f.name}" supera el límite de 5 MB.`);
            continue;
          }
          attachmentSeq += 1;
          drawerState.updAttachments.push({
            localId: `upd-att-${attachmentSeq}`,
            file: f,
            name: f.name || `adjunto-${attachmentSeq}`,
            mime: f.type,
            size: f.size,
            previewUrl: URL.createObjectURL(f),
            status: 'pending',
            errorMsg: '',
            stagedId: null
          });
        }
        updFileInput.value = '';
        renderDrawerContent();
      });

      container.querySelectorAll('[data-rm-upd-att]').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.rmUpdAtt;
          const idx = drawerState.updAttachments.findIndex(a => a.localId === id);
          if (idx !== -1) {
            URL.revokeObjectURL(drawerState.updAttachments[idx].previewUrl);
            drawerState.updAttachments.splice(idx, 1);
            renderDrawerContent();
          }
        });
      });

      document.getElementById('mgmtStatusSelect')?.addEventListener('change', (e) => {
        drawerState.mgmtStatus = e.target.value;
        drawerState.blockError = '';
        renderDrawerContent();
      });
      document.getElementById('mgmtWaitReasonInput')?.addEventListener('input', (e) => {
        drawerState.mgmtWaitReason = e.target.value;
      });
      document.getElementById('mgmtPrioritySelect')?.addEventListener('change', (e) => {
        drawerState.mgmtPriority = e.target.value;
      });
      document.getElementById('mgmtCategorySelect')?.addEventListener('change', (e) => {
        drawerState.mgmtCategory = e.target.value;
      });

      bindAreaChecklistEvents(
        container, 'mgmt',
        () => drawerState.mgmtResponsibles,
        v => { drawerState.mgmtResponsibles = v; },
        () => drawerState.mgmtCustomAreaOpen,
        v => { drawerState.mgmtCustomAreaOpen = v; },
        () => drawerState.mgmtCustomAreaDraft,
        v => { drawerState.mgmtCustomAreaDraft = v; }
      );

      document.getElementById('btnSaveManagement')?.addEventListener('click', () => submitManagementUpdate(ticket));
      document.getElementById('btnSaveUpdate')?.addEventListener('click', () => submitAddUpdate(ticket));
    }

    if (isCancelOpen) {
      bindInlineCancelEvents(ticket, footer);
      return;
    }

    if (isFinalizeOpen) {
      bindInlineFinalizeEvents(ticket, footer);
      return;
    }

    footer.innerHTML = `
      <div class="drawer-footer-left">
        <button type="button" class="btn btn-danger-square" id="btnOpenCancelBlock">Cancelar ticket</button>
      </div>
      <div class="drawer-footer-actions">
        <button type="button" class="btn btn-primary" id="btnOpenFinalizeBlock">FINALIZAR TICKET</button>
      </div>
    `;

    document.getElementById('btnOpenCancelBlock').addEventListener('click', () => {
      drawerState.activeInlinePanel = 'cancel';
      drawerState.blockError = '';
      renderDrawerContent();
      document.getElementById('inlineCancelBox')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById('cancelReasonInput')?.focus();
    });

    document.getElementById('btnOpenFinalizeBlock').addEventListener('click', () => {
      drawerState.activeInlinePanel = 'finalize';
      drawerState.blockError = '';
      renderDrawerContent();
      document.getElementById('inlineFinalizeBox')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      document.getElementById('finalizeResultInput')?.focus();
    });
  }

  function renderKarinClosedDrawer(ticket, st, prio, container, footer) {
    const cat = getCategoryMeta(ticket.category);
    const totalMins = ticket.totalMinutes || 0;
    const isDerived = st === 'Derivada para presupuesto';
    const isCancelledUnassigned = st === 'Cancelado' && !prio && !(ticket.responsibles || []).length;

    let priorityDisplay = 'Pendiente';
    if (isDerived || isCancelledUnassigned) priorityDisplay = 'No aplica';
    else if (prio) priorityDisplay = `${prio.label} · ${prio.sla}`;

    let respLabel = isDerived ? 'Derivado a' : 'Responsables';
    let respDisplay = isDerived
      ? ((ticket.derivationAreas || []).length ? formatAreaList(ticket.derivationAreas) : 'No aplica')
      : isCancelledUnassigned
        ? 'No aplica'
        : formatAreaList(ticket.responsibles || []);

    const hoursDisplay = isDerived && totalMins === 0 ? 'No aplica' : formatHoursFromMinutes(totalMins);
    const timelineItems = ticket.timeline || [];

    let closureBox = '';
    if (isDerived) {
      closureBox = `
        <section class="drawer-section closure-summary-box">
          <div class="drawer-section-title"><span>DERIVACIÓN PARA PRESUPUESTO</span></div>
          <p><strong>Derivado a:</strong> ${escapeHtml(formatAreaList(ticket.derivationAreas || []))}</p>
          <p style="margin-top: 0.4rem;"><strong>Motivo de la derivación:</strong> ${escapeHtml(ticket.derivationReason || '')}</p>
          <p class="drawer-subtle-note" style="margin-top: 0.45rem;">Cerrado por ${escapeHtml(ticket.closedBy || 'Karín')} · ${escapeHtml(formatDateTime(ticket.closedAt))}. No descuenta horas de la bolsa mensual.</p>
        </section>
      `;
    } else if (st === 'Cancelado') {
      closureBox = `
        <section class="drawer-section closure-summary-box danger">
          <div class="drawer-section-title"><span>TICKET CANCELADO</span></div>
          <p><strong>Motivo de cancelación:</strong> ${escapeHtml(ticket.cancellationReason || '')}</p>
          <p class="drawer-subtle-note" style="margin-top: 0.45rem;">Cancelado por ${escapeHtml(ticket.closedBy || 'Karín')} · ${escapeHtml(formatDateTime(ticket.closedAt))}</p>
        </section>
      `;
    } else if (st === 'Finalizado') {
      closureBox = `
        <section class="drawer-section closure-summary-box success">
          <div class="drawer-section-title"><span>RESULTADO DEL TRABAJO</span></div>
          <p>${escapeHtml(ticket.closureResult || '')}</p>
          <p class="drawer-subtle-note" style="margin-top: 0.45rem;">Finalizado por ${escapeHtml(ticket.closedBy || 'Karín')} · ${escapeHtml(formatDateTime(ticket.closedAt))}</p>
        </section>
      `;
    }

    container.innerHTML = `
      <div class="drawer-view-heading">CONSULTA DE TICKET CERRADO</div>

      ${renderOriginalRequestBlock(ticket, true)}

      <section class="drawer-section">
        <div class="detail-grid-3">
          <div class="detail-item"><span class="detail-label">Estado</span><span class="detail-value ${escapeHtml(statusTextClass(st))}" style="font-weight:700;">${escapeHtml(st)}</span></div>
          <div class="detail-item"><span class="detail-label">Prioridad</span><span class="detail-value">${escapeHtml(priorityDisplay)}</span></div>
          <div class="detail-item"><span class="detail-label">Área de atención</span><span class="detail-value">${escapeHtml(cat.fullName)}</span></div>
          <div class="detail-item"><span class="detail-label">${escapeHtml(respLabel)}</span><span class="detail-value">${escapeHtml(respDisplay)}</span></div>
          <div class="detail-item"><span class="detail-label">Primera respuesta</span><span class="detail-value">${escapeHtml(ticket.firstResponseAt ? formatDateTime(ticket.firstResponseAt) : 'Pendiente')}</span></div>
          <div class="detail-item"><span class="detail-label">Horas utilizadas</span><span class="detail-value"><strong>${escapeHtml(hoursDisplay)}</strong><small class="detail-sub-hint">Tiempo registrado para este ticket</small></span></div>
        </div>
      </section>

      ${closureBox}

      <section class="drawer-section">
        <div class="drawer-section-title"><span>HISTORIAL</span></div>
        ${timelineItems.length > 0
          ? `<ul class="timeline-list">${timelineItems.map(e => renderTimelineEntryHtml(e, ticket, !isDerived)).join('')}</ul>`
          : '<p class="drawer-subtle-note">Sin registros.</p>'}
      </section>
    `;

    bindAttachmentViewButtons(container);
    bindTimelineCorrectionButtons(container, ticket);

    footer.innerHTML = `
      <div></div>
      <div class="drawer-footer-actions">
        <button type="button" class="btn btn-secondary" id="btnCloseDrawerFooter">Cerrar</button>
      </div>
    `;
    document.getElementById('btnCloseDrawerFooter').addEventListener('click', requestCloseDrawer);
  }

  function renderInlineCancelBlock(ticket) {
    const totalMins = ticket.totalMinutes || 0;
    const isPending = normalizeTicketStatus(ticket.status) === 'Pendiente de revisión';
    const hoursMsg = isPending
      ? 'El ticket se cerrará sin prioridad, responsables ni horas registradas.'
      : `Las ${formatHoursFromMinutes(totalMins)} ya registradas se conservan y no se reintegran automáticamente a la bolsa mensual.`;

    return `
      <section class="drawer-section inline-cancel-box" id="inlineCancelBox">
        <div class="drawer-section-title danger-title"><span>CANCELAR TICKET</span></div>
        <p class="drawer-subtle-note">Indicá por qué se cancela. El motivo quedará en el historial y será visible para la UCA.</p>
        <div class="form-group" style="margin-top: 0.75rem;">
          <label for="cancelReasonInput">MOTIVO DE LA CANCELACIÓN <span class="req">*</span></label>
          <textarea id="cancelReasonInput" maxlength="4000" placeholder="Explicá el motivo de la cancelación." ${drawerState.isBusy ? 'disabled' : ''}>${escapeHtml(drawerState.cancelReason)}</textarea>
        </div>
        <p class="drawer-subtle-note" style="margin-top: 0.55rem;">${escapeHtml(hoursMsg)}</p>
        <p class="drawer-subtle-note">El estado cambiará a <strong>Cancelado</strong> al confirmar.</p>
        ${drawerState.blockError && drawerState.blockErrorTarget === 'cancel' ? `<div class="inline-alert-banner danger" style="margin-top:0.75rem;">${escapeHtml(drawerState.blockError)}</div>` : ''}
      </section>
    `;
  }

  function bindInlineCancelEvents(ticket, footer) {
    document.getElementById('cancelReasonInput')?.addEventListener('input', (e) => {
      drawerState.cancelReason = e.target.value;
      if (drawerState.blockErrorTarget === 'cancel') drawerState.blockError = '';
    });

    footer.innerHTML = `
      <div class="drawer-footer-left">
        <button type="button" class="btn btn-secondary" id="btnCancelBack">Volver sin cancelar</button>
      </div>
      <div class="drawer-footer-actions">
        <button type="button" class="btn btn-danger-fill" id="btnConfirmCancel" ${drawerState.isBusy ? 'disabled' : ''}>Confirmar cancelación</button>
      </div>
    `;

    document.getElementById('btnCancelBack').addEventListener('click', () => {
      if (hasInlinePanelDirty(ticket)) {
        showUnsavedBanner({ kind: 'leaveInlinePanel' });
        return;
      }
      drawerState.activeInlinePanel = null;
      drawerState.blockError = '';
      renderDrawerContent();
    });

    document.getElementById('btnConfirmCancel').addEventListener('click', () => submitCancelTicket(ticket));
  }

  function renderInlineFinalizeBlock(ticket) {
    const totalMins = ticket.totalMinutes || 0;
    const att = drawerState.finalizeAttachment;

    return `
      <section class="drawer-section inline-finalize-box" id="inlineFinalizeBox">
        <div class="drawer-section-title"><span>FINALIZAR TICKET</span></div>
        <p class="drawer-subtle-note">Registrá el resultado. Este cierre será visible para la UCA.</p>
        <div class="form-group" style="margin-top: 0.75rem;">
          <label for="finalizeResultInput">RESULTADO DEL TRABAJO <span class="req">*</span></label>
          <textarea id="finalizeResultInput" maxlength="8000" placeholder="Describí la solución aplicada o el resultado obtenido." ${drawerState.isBusy ? 'disabled' : ''}>${escapeHtml(drawerState.finalizeResult)}</textarea>
        </div>

        <div class="form-group" style="margin-top: 0.7rem;">
          <input type="file" id="finalizeFileInput" class="visually-hidden" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf">
          <button type="button" class="btn-inline-attach" id="btnFinalizeAttach" ${drawerState.isBusy ? 'disabled' : ''}>+ Adjuntar comprobante</button>
          ${att ? `
            <div class="staged-files-list">
              <div class="staged-file-chip ${att.status === 'error' ? 'is-error' : att.status === 'uploaded' ? 'is-ok' : ''}">
                <span>${escapeHtml(att.name)} (${escapeHtml(formatBytes(att.size))})${att.status === 'error' ? ` — Error: ${escapeHtml(att.errorMsg)}` : ''}</span>
                ${att.status !== 'uploaded' ? `<button type="button" class="btn-chip-remove" id="btnRemoveFinalizeAtt" aria-label="Quitar comprobante">×</button>` : ''}
              </div>
            </div>
          ` : ''}
        </div>

        <div class="finalize-total-strip">
          <strong>Total registrado: ${escapeHtml(formatHoursFromMinutes(totalMins))}</strong>
        </div>
        <p class="drawer-subtle-note" style="margin-top: 0.45rem;">Si faltan horas por cargar, volvé a la gestión y registralas antes de finalizar.</p>
        <p class="drawer-subtle-note">El estado cambiará a <strong>Finalizado</strong> al confirmar.</p>
        ${drawerState.blockError && drawerState.blockErrorTarget === 'finalize' ? `<div class="inline-alert-banner danger" style="margin-top:0.75rem;">${escapeHtml(drawerState.blockError)}</div>` : ''}
      </section>
    `;
  }

  function bindInlineFinalizeEvents(ticket, footer) {
    document.getElementById('finalizeResultInput')?.addEventListener('input', (e) => {
      drawerState.finalizeResult = e.target.value;
      if (drawerState.blockErrorTarget === 'finalize') drawerState.blockError = '';
    });

    const finFileInput = document.getElementById('finalizeFileInput');
    document.getElementById('btnFinalizeAttach')?.addEventListener('click', () => finFileInput?.click());
    finFileInput?.addEventListener('change', () => {
      const f = finFileInput.files?.[0];
      if (!f) return;
      if (!CONFIG.attachments.allowedUpdateMimes.includes(f.type)) {
        showToast('Formato no permitido (usá PNG, JPG, WebP, GIF o PDF).');
        finFileInput.value = '';
        return;
      }
      if (f.size <= 0 || f.size > CONFIG.attachments.maxBytesPerFile) {
        showToast('El archivo supera el límite de 5 MB.');
        finFileInput.value = '';
        return;
      }
      if (drawerState.finalizeAttachment?.previewUrl) URL.revokeObjectURL(drawerState.finalizeAttachment.previewUrl);
      drawerState.finalizeAttachment = {
        localId: 'fin-att',
        file: f,
        name: f.name || 'comprobante',
        mime: f.type,
        size: f.size,
        previewUrl: URL.createObjectURL(f),
        status: 'pending',
        errorMsg: '',
        stagedId: null
      };
      finFileInput.value = '';
      renderDrawerContent();
    });

    document.getElementById('btnRemoveFinalizeAtt')?.addEventListener('click', () => {
      if (drawerState.finalizeAttachment?.previewUrl) URL.revokeObjectURL(drawerState.finalizeAttachment.previewUrl);
      drawerState.finalizeAttachment = null;
      renderDrawerContent();
    });

    footer.innerHTML = `
      <div class="drawer-footer-left">
        <button type="button" class="btn btn-secondary" id="btnFinalizeBack">Volver a la gestión</button>
      </div>
      <div class="drawer-footer-actions">
        <button type="button" class="btn btn-primary" id="btnConfirmFinalize" ${drawerState.isBusy ? 'disabled' : ''}>Confirmar finalización</button>
      </div>
    `;

    document.getElementById('btnFinalizeBack').addEventListener('click', () => {
      if (hasInlinePanelDirty(ticket)) {
        showUnsavedBanner({ kind: 'leaveInlinePanel' });
        return;
      }
      drawerState.activeInlinePanel = null;
      drawerState.blockError = '';
      renderDrawerContent();
    });

    document.getElementById('btnConfirmFinalize').addEventListener('click', () => submitFinalizeTicket(ticket));
  }

  function bindTimelineCorrectionButtons(container, ticket) {
    container.querySelectorAll('[data-correct-entry]').forEach(btn => {
      btn.addEventListener('click', () => {
        const entryId = btn.dataset.correctEntry;
        const entry = (ticket.timeline || []).find(e => String(e.id) === String(entryId));
        if (!entry) return;
        const mins = Number(entry.durationMinutes) || 0;
        drawerState.activeInlinePanel = { type: 'correct', entryId };
        drawerState.correctDate = entry.workDate || argentinaNow().slice(0, 10);
        drawerState.correctHours = String(Math.floor(mins / 60));
        drawerState.correctMinutes = String(mins % 60);
        drawerState.correctReason = '';
        drawerState.blockError = '';
        renderDrawerContent();
        document.getElementById('inlineCorrectionBox')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        document.getElementById('corrReasonInput')?.focus();
      });
    });

    if (drawerState.activeInlinePanel?.type === 'correct') {
      document.getElementById('corrDateInput')?.addEventListener('change', (e) => { drawerState.correctDate = e.target.value; });
      document.getElementById('corrHoursInput')?.addEventListener('input', (e) => { drawerState.correctHours = e.target.value; });
      document.getElementById('corrMinutesInput')?.addEventListener('input', (e) => { drawerState.correctMinutes = e.target.value; });
      document.getElementById('corrReasonInput')?.addEventListener('input', (e) => { drawerState.correctReason = e.target.value; });

      document.getElementById('btnCancelCorrection')?.addEventListener('click', () => {
        if (hasInlinePanelDirty(ticket)) {
          showUnsavedBanner({ kind: 'leaveInlinePanel' });
          return;
        }
        drawerState.activeInlinePanel = null;
        drawerState.blockError = '';
        renderDrawerContent();
      });

      document.getElementById('btnSaveCorrection')?.addEventListener('click', () => submitTimeCorrection(ticket));
    }
  }

  /* ========================================================================
   * ACCIONES DE GUARDADO ATÓMICAS POR BLOQUE (KARÍN)
   * ======================================================================== */
  function refreshDemoData() {
    updateNavCounter();
    if (currentView === 'dashboard') renderDashboard();
    if (currentView === 'report' && isReportAllowed()) renderReport();

    if (!document.getElementById('detailDialog').open || drawerState.isBusy) return;
    const raw = TicketStore.getRawTickets().find(t => t.id === drawerState.ticketId);
    if (raw && JSON.stringify(raw) === drawerState.version) return;
    // Comparar con la versión que abrió el editor, antes de reemplazar sus controles.
    if (canManage() && (drawerState.activeInlinePanel || hasDirtyChanges(JSON.parse(drawerState.version)))) {
      drawerState.conflictDetected = true;
      document.getElementById('drawerConflictBanner').hidden = false;
      return;
    }
    const ticket = TicketStore.getTicketById(drawerState.ticketId);
    if (!ticket) {
      closeDrawerNow();
      return;
    }
    const body = document.getElementById('drawerBody');
    const scroll = body.scrollTop;
    syncDrawerStateWithTicket(ticket);
    renderDrawerContent();
    body.scrollTop = scroll;
  }

  function refreshAfterMutation(updatedTicket) {
    const savedScroll = document.getElementById('drawerBody')?.scrollTop || 0;
    const rawCurrent = online ? updatedTicket : (TicketStore.getRawTickets().find(t => t.id === updatedTicket.id) || updatedTicket);
    drawerState.version = online ? updatedTicket.version : JSON.stringify(rawCurrent);
    drawerState.conflictDetected = false;
    drawerState.blockError = '';
    drawerState.blockErrorTarget = '';
    updateNavCounter();
    renderDashboard();
    if (isReportAllowed()) renderReport();
    renderDrawerContent();
    const body = document.getElementById('drawerBody');
    if (body) body.scrollTop = savedScroll;
  }

  function handleMutationError(error, targetBlock) {
    if (error.status === 409) {
      drawerState.conflictDetected = true;
    }
    drawerState.blockError = error.message;
    drawerState.blockErrorTarget = targetBlock;
    renderDrawerContent();
    showToast(error.message);
  }

  async function submitStartMaintenance(ticket) {
    if (drawerState.isBusy) return;
    if (!drawerState.reviewMaintPriority) {
      drawerState.blockError = 'Seleccioná una prioridad para iniciar la solicitud.';
      drawerState.blockErrorTarget = 'review';
      renderDrawerContent();
      return;
    }
    if (drawerState.reviewMaintResponsibles.length === 0) {
      drawerState.blockError = 'Seleccioná al menos un área responsable.';
      drawerState.blockErrorTarget = 'review';
      renderDrawerContent();
      return;
    }

    drawerState.isBusy = true;
    renderDrawerContent();
    try {
      const res = await TicketStore.mutateTicket(ticket.id, 'start_maintenance', {
        version: drawerState.version,
        priority: drawerState.reviewMaintPriority,
        responsibles: drawerState.reviewMaintResponsibles
      });
      syncDrawerStateWithTicket(res.ticket);
      refreshAfterMutation(res.ticket);
      showToast(`Ticket #${ticket.id} iniciado en ejecución.`);
    } catch (error) {
      handleMutationError(error, 'review');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  async function submitDeriveBudget(ticket) {
    if (drawerState.isBusy) return;
    if (drawerState.reviewDerivAreas.length === 0) {
      drawerState.blockError = 'Seleccioná al menos un área de derivación.';
      drawerState.blockErrorTarget = 'review';
      renderDrawerContent();
      return;
    }
    if (!drawerState.reviewDerivReason.trim()) {
      drawerState.blockError = 'Indicá el motivo de la derivación (será visible para la UCA).';
      drawerState.blockErrorTarget = 'review';
      renderDrawerContent();
      return;
    }

    drawerState.isBusy = true;
    renderDrawerContent();
    try {
      const res = await TicketStore.mutateTicket(ticket.id, 'derive_budget', {
        version: drawerState.version,
        derivationAreas: drawerState.reviewDerivAreas,
        derivationReason: drawerState.reviewDerivReason.trim()
      });
      syncDrawerStateWithTicket(res.ticket);
      refreshAfterMutation(res.ticket);
      showToast(`Ticket #${ticket.id} derivado para presupuesto.`);
    } catch (error) {
      handleMutationError(error, 'review');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  async function submitManagementUpdate(ticket) {
    if (drawerState.isBusy) return;
    if (!drawerState.mgmtPriority) {
      drawerState.blockError = 'Seleccioná una prioridad.';
      drawerState.blockErrorTarget = 'mgmt';
      renderDrawerContent();
      return;
    }
    if (drawerState.mgmtResponsibles.length === 0) {
      drawerState.blockError = 'Seleccioná al menos un área responsable.';
      drawerState.blockErrorTarget = 'mgmt';
      renderDrawerContent();
      return;
    }
    if (drawerState.mgmtStatus === 'En espera' && !drawerState.mgmtWaitReason.trim()) {
      drawerState.blockError = 'Indicá el motivo de la espera (será visible para la UCA).';
      drawerState.blockErrorTarget = 'mgmt';
      renderDrawerContent();
      return;
    }

    drawerState.isBusy = true;
    renderDrawerContent();
    try {
      const res = await TicketStore.mutateTicket(ticket.id, 'update_management', {
        version: drawerState.version,
        status: drawerState.mgmtStatus,
        priority: drawerState.mgmtPriority,
        category: drawerState.mgmtCategory,
        responsibles: drawerState.mgmtResponsibles,
        waitingReason: drawerState.mgmtStatus === 'En espera' ? drawerState.mgmtWaitReason.trim() : ''
      });
      // Preservar los borradores pendientes de "Registrar actualización"
      const updated = res.ticket;
      drawerState.mgmtStatus = normalizeTicketStatus(updated.status) === 'En espera' ? 'En espera' : 'En ejecución';
      drawerState.mgmtPriority = updated.priority || 'normal';
      drawerState.mgmtCategory = resolveCategoryId(updated.category);
      drawerState.mgmtResponsibles = [...(updated.responsibles || [])];
      drawerState.mgmtWaitReason = updated.waitingReason || '';
      refreshAfterMutation(updated);
      showToast(res.noChanges ? 'No hubo cambios nuevos en la gestión.' : `Gestión guardada en #${ticket.id}.`);
    } catch (error) {
      handleMutationError(error, 'mgmt');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  async function submitAddUpdate(ticket) {
    if (drawerState.isBusy) return;
    const text = drawerState.updText.trim();
    if (!text) {
      drawerState.blockError = 'Escribí el detalle de la actualización antes de guardar.';
      drawerState.blockErrorTarget = 'update';
      renderDrawerContent();
      return;
    }

    const hrsStr = String(drawerState.updHours ?? '0').trim();
    const minsStr = String(drawerState.updMinutes ?? '0').trim();
    const hrs = Number(hrsStr);
    const mins = Number(minsStr);
    if (!Number.isInteger(hrs) || hrs < 0 || !Number.isInteger(mins) || mins < 0 || mins > 59) {
      drawerState.blockError = 'Ingresá horas enteras no negativas y minutos de 0 a 59.';
      drawerState.blockErrorTarget = 'update';
      renderDrawerContent();
      return;
    }

    const totalMins = hrs * 60 + mins;
    const today = argentinaNow().slice(0, 10);
    if (totalMins > 0) {
      if (!drawerState.updWorkDate || drawerState.updWorkDate > today) {
        drawerState.blockError = 'Indicá una fecha del trabajo válida y no futura.';
        drawerState.blockErrorTarget = 'update';
        renderDrawerContent();
        return;
      }
      if (!inTerm(drawerState.updWorkDate.slice(0, 7), TicketStore.openingMonth())) {
        drawerState.blockError = 'La fecha del trabajo debe estar dentro de la vigencia acordada.';
        drawerState.blockErrorTarget = 'update';
        renderDrawerContent();
        return;
      }
    }

    if (!drawerState.updOperationKey) drawerState.updOperationKey = crypto.randomUUID();
    drawerState.isBusy = true;
    drawerState.blockError = '';
    renderDrawerContent();

    try {
      const stagedIds = [];
      const localAttachments = [];
      let anyFailed = false;

      for (const item of drawerState.updAttachments) {
        if (item.status === 'uploaded') {
          if (item.stagedId) stagedIds.push(item.stagedId);
          if (item.serverAttachment) localAttachments.push(item.serverAttachment);
          continue;
        }
        try {
          if (online) {
            const uploaded = await uploadSingleAttachmentOnline(ticket.id, item, {
              mode: 'staged',
              operationKey: drawerState.updOperationKey,
              visibility: drawerState.updVisibility
            });
            item.status = 'uploaded';
            item.errorMsg = '';
            item.stagedId = uploaded.id;
            stagedIds.push(uploaded.id);
          } else {
            const dataUrl = await readFileAsDataUrl(item.file);
            item.status = 'uploaded';
            item.errorMsg = '';
            item.serverAttachment = {
              id: item.localId,
              name: item.name,
              mime: item.mime,
              size: item.size,
              visibility: drawerState.updVisibility,
              url: dataUrl
            };
            localAttachments.push(item.serverAttachment);
          }
        } catch (attErr) {
          item.status = 'error';
          item.errorMsg = attErr.message || 'Falló la carga del archivo.';
          anyFailed = true;
        }
      }

      if (anyFailed) {
        drawerState.blockError = 'Falló la carga de uno o más adjuntos. No se publicó el avance ni se descontaron horas; reintentá para completar la misma operación.';
        drawerState.blockErrorTarget = 'update';
        return;
      }

      const res = await TicketStore.mutateTicket(ticket.id, 'add_update', {
        version: drawerState.version,
        operationKey: drawerState.updOperationKey,
        text,
        visibility: drawerState.updVisibility,
        workDate: totalMins > 0 ? drawerState.updWorkDate : null,
        hours: hrs,
        minutes: mins,
        stagedAttachmentIds: stagedIds,
        localAttachments
      });

      // Limpiar ÚNICAMENTE el formulario de actualización, dejando intactos borradores de Gestión
      drawerState.updAttachments.forEach(a => a.previewUrl && URL.revokeObjectURL(a.previewUrl));
      drawerState.updVisibility = 'internal';
      drawerState.updText = '';
      drawerState.updWorkDate = argentinaNow().slice(0, 10);
      drawerState.updHours = '0';
      drawerState.updMinutes = '0';
      drawerState.updAttachments = [];
      drawerState.updOperationKey = null;

      refreshAfterMutation(res.ticket);
      showToast(`Actualización registrada en #${ticket.id}.`);
    } catch (error) {
      handleMutationError(error, 'update');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  async function submitCancelTicket(ticket) {
    if (drawerState.isBusy) return;
    if (!drawerState.cancelReason.trim()) {
      drawerState.blockError = 'Indicá el motivo de la cancelación (será visible para la UCA).';
      drawerState.blockErrorTarget = 'cancel';
      renderDrawerContent();
      return;
    }

    drawerState.isBusy = true;
    renderDrawerContent();
    try {
      const res = await TicketStore.mutateTicket(ticket.id, 'cancel_ticket', {
        version: drawerState.version,
        reason: drawerState.cancelReason.trim()
      });
      syncDrawerStateWithTicket(res.ticket);
      refreshAfterMutation(res.ticket);
      showToast(`Ticket #${ticket.id} cancelado.`);
    } catch (error) {
      handleMutationError(error, 'cancel');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  async function submitFinalizeTicket(ticket) {
    if (drawerState.isBusy) return;
    const resultText = drawerState.finalizeResult.trim();
    if (!resultText) {
      drawerState.blockError = 'Indicá el resultado del trabajo para finalizar el ticket.';
      drawerState.blockErrorTarget = 'finalize';
      renderDrawerContent();
      return;
    }

    if (!drawerState.finalizeOperationKey) drawerState.finalizeOperationKey = crypto.randomUUID();
    drawerState.isBusy = true;
    drawerState.blockError = '';
    renderDrawerContent();

    try {
      const stagedIds = [];
      const localAttachments = [];
      const att = drawerState.finalizeAttachment;

      if (att) {
        if (att.status === 'uploaded') {
          if (att.stagedId) stagedIds.push(att.stagedId);
          if (att.serverAttachment) localAttachments.push(att.serverAttachment);
        } else {
          try {
            if (online) {
              const uploaded = await uploadSingleAttachmentOnline(ticket.id, att, {
                mode: 'staged',
                operationKey: drawerState.finalizeOperationKey,
                visibility: 'public'
              });
              att.status = 'uploaded';
              att.errorMsg = '';
              att.stagedId = uploaded.id;
              stagedIds.push(uploaded.id);
            } else {
              const dataUrl = await readFileAsDataUrl(att.file);
              att.status = 'uploaded';
              att.errorMsg = '';
              att.serverAttachment = {
                id: att.localId,
                name: att.name,
                mime: att.mime,
                size: att.size,
                visibility: 'public',
                url: dataUrl
              };
              localAttachments.push(att.serverAttachment);
            }
          } catch (attErr) {
            att.status = 'error';
            att.errorMsg = attErr.message || 'Falló la carga del comprobante.';
            drawerState.blockError = `No se pudo subir "${att.name}". El cierre no se confirmó; reintentá o quitalo.`;
            drawerState.blockErrorTarget = 'finalize';
            return;
          }
        }
      }

      const res = await TicketStore.mutateTicket(ticket.id, 'finalize_ticket', {
        version: drawerState.version,
        operationKey: drawerState.finalizeOperationKey,
        result: resultText,
        stagedAttachmentIds: stagedIds,
        localAttachments
      });
      syncDrawerStateWithTicket(res.ticket);
      refreshAfterMutation(res.ticket);
      showToast(`Ticket #${ticket.id} finalizado.`);
    } catch (error) {
      handleMutationError(error, 'finalize');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  async function submitTimeCorrection(ticket) {
    if (drawerState.isBusy) return;
    const entryId = drawerState.activeInlinePanel?.entryId;
    if (!entryId) return;

    const hrs = Number(String(drawerState.correctHours ?? '0').trim());
    const mins = Number(String(drawerState.correctMinutes ?? '0').trim());
    const today = argentinaNow().slice(0, 10);

    if (!drawerState.correctDate || drawerState.correctDate > today) {
      drawerState.blockError = 'Indicá una fecha válida y no futura.';
      renderDrawerContent();
      return;
    }
    if (!Number.isInteger(hrs) || hrs < 0 || !Number.isInteger(mins) || mins < 0 || mins > 59) {
      drawerState.blockError = 'Ingresá horas enteras no negativas y minutos de 0 a 59.';
      renderDrawerContent();
      return;
    }
    if (!drawerState.correctReason.trim()) {
      drawerState.blockError = 'Indicá el motivo obligatorio de la corrección.';
      renderDrawerContent();
      return;
    }

    drawerState.isBusy = true;
    drawerState.blockError = '';
    renderDrawerContent();

    try {
      const res = await TicketStore.mutateTicket(ticket.id, 'correct_time', {
        version: drawerState.version,
        entryId,
        newDate: drawerState.correctDate,
        newHours: hrs,
        newMinutes: mins,
        reason: drawerState.correctReason.trim()
      });
      drawerState.activeInlinePanel = null;
      drawerState.correctReason = '';
      refreshAfterMutation(res.ticket);
      showToast('Corrección de horas registrada y saldos recalculados.');
    } catch (error) {
      handleMutationError(error, 'correction');
    } finally {
      drawerState.isBusy = false;
      renderDrawerContent();
    }
  }

  /* ========================================================================
   * AJUSTE DE SALDO INICIAL / CORRECCIÓN (EXCLUSIVO KARÍN)
   * ======================================================================== */
  function renderBalanceAdjustHistory() {
    const list = document.getElementById('balanceAdjustHistoryList');
    if (!list) return;
    list.replaceChildren();
    const items = TicketStore.getBalanceAdjustments();
    items.forEach(entry => {
      const li = document.createElement('li');
      li.className = 'balance-history-item';
      const prevText = entry.prevHours === null || entry.prevHours === undefined
        ? 'Sin registro previo'
        : formatHoursFromMinutes(Math.round(Number(entry.prevHours) * 60));
      li.innerHTML = `
        <strong>${escapeHtml(formatMonthLabel(entry.period))} · ${escapeHtml(prevText)} → ${escapeHtml(formatHoursFromMinutes(Math.round(Number(entry.newHours) * 60)))}</strong>
        <span>${escapeHtml(entry.reason)}</span>
        <small style="color: var(--text-dim);">${escapeHtml(entry.actor)} · ${escapeHtml(formatDateTime(entry.createdAt))}</small>
      `;
      list.appendChild(li);
    });
  }

  function openBalanceAdjustDialog() {
    if (!canManage()) return;
    document.getElementById('adjustPeriod').value = activeMonth;
    document.getElementById('adjustHours').value = roundHours(TicketStore.getCarryoverMinutesForMonth(activeMonth) / 60);
    document.getElementById('adjustReason').value = '';
    renderBalanceAdjustHistory();
    document.getElementById('balanceAdjustDialog').showModal();
  }

  async function handleBalanceAdjustSubmit(event) {
    event.preventDefault();
    if (!canManage()) return;

    const periodEl = document.getElementById('adjustPeriod');
    const hoursEl = document.getElementById('adjustHours');
    const reasonEl = document.getElementById('adjustReason');
    const period = periodEl.value;
    const hoursVal = Number(hoursEl.value);
    const reason = reasonEl.value.trim();

    if (!/^\d{4}-\d{2}$/.test(period)) {
      showToast('Indicá un período válido.');
      periodEl.focus();
      return;
    }
    if (!Number.isFinite(hoursVal) || hoursVal < 0 || hoursVal > CONFIG.contract.maxCarryoverHours) {
      showToast(`Las horas trasladadas deben estar entre 0 y ${CONFIG.contract.maxCarryoverHours} h.`);
      hoursEl.focus();
      return;
    }
    if (!reason) {
      showToast('Indicá el motivo del ajuste para dejar registro.');
      reasonEl.focus();
      return;
    }

    const btn = document.getElementById('btnSaveBalanceAdjust');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      await TicketStore.saveBalanceAdjustment(period, hoursVal, reason);
      renderBalanceAdjustHistory();
      renderDashboard();
      if (isReportAllowed()) renderReport();
      document.getElementById('balanceAdjustDialog').close('');
      showToast(`Ajuste registrado para ${formatMonthLabel(period)}: ${formatHoursFromMinutes(Math.round(hoursVal * 60))}.`);
    } catch (error) {
      showToast(error.message);
    } finally {
      btn.disabled = false;
    }
  }

  /* ========================================================================
   * VISTA 4: REPORTE MENSUAL DE HORAS Y EXPORTACIÓN CSV / PDF
   * ======================================================================== */
  function syncMonthInputs() {
    const dashMonth = document.getElementById('dashboardMonthSelect');
    const repMonth = document.getElementById('reportMonthSelect');
    if (dashMonth && dashMonth.value !== activeMonth) dashMonth.value = activeMonth;
    if (repMonth && repMonth.value !== activeMonth) repMonth.value = activeMonth;
  }

  function renderReport() {
    if (!isReportAllowed()) return;
    syncMonthInputs();

    const ledger = computeMonthlyHoursLedger(activeMonth);
    const isInTerm = inTerm(activeMonth, TicketStore.openingMonth());

    document.body.classList.toggle('outside-term', !isInTerm);
    document.getElementById('reportPeriodHeading').textContent = formatMonthLabel(activeMonth);

    document.getElementById('reportSummaryGrid').innerHTML = `
      <div class="report-kpi">
        <div class="report-kpi-val">${escapeHtml(formatHoursFromMinutes(ledger.carryoverMinutes))}</div>
        <div class="report-kpi-label">Trasladadas del mes anterior</div>
      </div>
      <div class="report-kpi">
        <div class="report-kpi-val">${escapeHtml(formatHoursFromMinutes(ledger.monthlyQuotaMinutes))}</div>
        <div class="report-kpi-label">Bolsa mensual incluida</div>
      </div>
      <div class="report-kpi">
        <div class="report-kpi-val">${escapeHtml(formatHoursFromMinutes(ledger.totalPoolConsumedMinutes))}</div>
        <div class="report-kpi-label">Horas utilizadas de la bolsa</div>
      </div>
      <div class="report-kpi">
        <div class="report-kpi-val accent">${escapeHtml(formatHoursFromMinutes(ledger.totalRemainingMinutes))}</div>
        <div class="report-kpi-label">Saldo disponible</div>
      </div>
      <div class="report-kpi">
        <div class="report-kpi-val">${escapeHtml(formatHoursFromMinutes(ledger.nextMonthCarryoverMinutes))}</div>
        <div class="report-kpi-label">Traslado estimado al próximo mes</div>
      </div>
      <div class="report-kpi">
        <div class="report-kpi-val">${escapeHtml(formatHoursFromMinutes(ledger.totalMajorMinutes))}</div>
        <div class="report-kpi-label">Desarrollos aparte</div>
      </div>
      <div class="report-kpi">
        <div class="report-kpi-val">${escapeHtml(formatHoursFromMinutes(ledger.excessMinutes))}</div>
        <div class="report-kpi-label">Excedente pendiente de aprobación</div>
      </div>
    `;

    const tbody = document.getElementById('reportTableBody');
    if (ledger.rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="report-table-empty">No hay trabajos imputados para el período seleccionado.</td></tr>';
    } else {
      tbody.innerHTML = ledger.rows.map(row => {
        const cat = getCategoryMeta(row.category);
        const stClass = statusTextClass(row.currentStatus);
        const appLabel = !isInTerm && row.billingMode === 'bolsa'
          ? 'Vigencia a confirmar'
          : row.imputationLabel;
        const balanceLabel = isInTerm
          ? `Saldo: ${formatHoursFromMinutes(row.runningBalanceMinutes)}`
          : 'Saldo: Pendiente';

        return `
          <tr>
            <th scope="row">
              <strong>#${escapeHtml(row.ticketId)} · ${escapeHtml(row.ticketTitle)}</strong><br>
              <small class="report-task-sub">${escapeHtml(row.publicTaskText)}</small>
            </th>
            <td>${escapeHtml(formatShortDate(row.workDate))}</td>
            <td>${escapeHtml(cat.fullName)}</td>
            <td><strong>${escapeHtml(formatHoursFromMinutes(row.durationMinutes))}</strong></td>
            <td>${escapeHtml(formatAreaList(row.responsibles))}</td>
            <td><span class="report-status-text ${escapeHtml(stClass)}">${escapeHtml(row.currentStatus)}</span></td>
            <td>
              ${escapeHtml(appLabel)}<br>
              <small class="report-balance-sub">${escapeHtml(balanceLabel)}</small>
            </td>
          </tr>
        `;
      }).join('');
    }

    if (!online || signedUser) {
      document.querySelectorAll('.no-contract-notice').forEach(el => {
        el.hidden = isSystems() || isInTerm;
        el.textContent = TicketStore.openingMonth()
          ? 'Este período está fuera de la vigencia configurada.'
          : 'Falta confirmar el inicio del contrato. El saldo está pendiente.';
      });
    }

    const footnote = document.getElementById('reportFootnote');
    if (!isInTerm) {
      footnote.textContent = TicketStore.openingMonth()
        ? 'Período fuera de la vigencia configurada. Verificá la vigencia contractual antes de imputar horas.'
        : 'Falta configurar el mes de inicio acordado. Los saldos y excedentes no están disponibles.';
      return;
    }

    let carrySentence = '';
    if (ledger.carryoverMinutes > 0 && ledger.carryExpiredMinutes > 0) {
      carrySentence = `De las ${formatHoursFromMinutes(ledger.carryoverMinutes)} recibidas, quedan ${formatHoursFromMinutes(ledger.carryExpiredMinutes)} que vencen al finalizar el mes y no vuelven a trasladarse.`;
    } else if (ledger.carryoverMinutes > 0) {
      carrySentence = `Se utilizaron por completo las ${formatHoursFromMinutes(ledger.carryoverMinutes)} recibidas del mes anterior.`;
    } else {
      carrySentence = 'Este período no registra horas trasladadas del mes anterior.';
    }

    const excessSentence = ledger.excessMinutes > 0
      ? ` Se registran ${formatHoursFromMinutes(ledger.excessMinutes)} de excedente pendientes de aprobación.`
      : '';

    footnote.textContent =
      `Las horas trasladadas se utilizan primero y vencen al finalizar el mes. ${carrySentence} Solo las horas sin utilizar de la bolsa mensual actual pasan al mes siguiente, hasta un máximo de ${CONFIG.contract.maxCarryoverHours} h. Cada fila muestra el área de atención y los responsables vigentes al momento del trabajo junto con el estado actual del ticket.${excessSentence}`;
  }

  function buildMonthlyCsvString(monthKey) {
    const ledger = computeMonthlyHoursLedger(monthKey);
    const isInTerm = inTerm(monthKey, TicketStore.openingMonth());
    const headers = [
      'ID', 'Ticket', 'Tarea', 'Fecha', 'Área de atención', 'Prioridad',
      'Horas utilizadas', 'Responsable', 'Estado', 'Aplicación',
      'Saldo disponible tras tarea', 'Ref. presupuesto aparte'
    ];

    const lines = [headers.join(';')];
    ledger.rows.forEach(row => {
      const cat = getCategoryMeta(row.category);
      const prio = getPriorityMeta(row.priority);
      const prioLabel = row.currentStatus === 'Derivada para presupuesto' ? 'No aplica' : (prio ? prio.label : 'Pendiente');
      const hoursStr = String(roundHours(row.durationMinutes / 60)).replace('.', ',');
      const balanceStr = isInTerm
        ? String(roundHours(row.runningBalanceMinutes / 60)).replace('.', ',')
        : 'Pendiente';

      const cols = [
        row.ticketId,
        row.ticketTitle,
        row.publicTaskText,
        formatShortDate(row.workDate),
        cat.fullName,
        prioLabel,
        hoursStr,
        formatAreaList(row.responsibles),
        row.currentStatus,
        !isInTerm && row.billingMode === 'bolsa' ? 'Vigencia a confirmar' : row.imputationLabel,
        balanceStr,
        row.quoteRef || ''
      ].map(value => {
        let text = String(value).replace(/[\r\n\t]/g, ' ');
        if (/^\s*[=+@＝＋－＠-]/u.test(text)) text = '\t' + text.trimStart();
        return '"' + text.replace(/"/g, '""') + '"';
      });
      lines.push(cols.join(';'));
    });

    return '\uFEFF' + lines.join('\r\n');
  }

  function exportMonthlyCsv() {
    if (!isReportAllowed()) return;
    const ledger = computeMonthlyHoursLedger(activeMonth);
    if (!ledger.rows.length) {
      showToast('No hay trabajos registrados en este período para exportar.');
      return;
    }
    const csv = buildMonthlyCsvString(activeMonth);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Reporte_ElDerecho_UCA_${activeMonth}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Reporte CSV de ${activeMonth} descargado.`);
  }

  /* ========================================================================
   * EVENT LISTENERS E INICIALIZACIÓN
   * ======================================================================== */
  function bindEvents() {
    document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);

    document.getElementById('demoProfileSwitch').addEventListener('change', (e) => {
      if (online) return;
      demoRole = e.target.value;
      try { localStorage.setItem(STORAGE.demoRole, demoRole); } catch {}
      if (document.getElementById('detailDialog').open) closeDrawerNow();
      currentFilter = 'todos';
      syncAuthUI();
      updateNavCounter();
      if (demoRole === 'admin' || demoRole === 'sistemas_uca') {
        switchView('dashboard');
      } else {
        switchView(currentView === 'report' ? 'report' : currentView === 'dashboard' ? 'dashboard' : 'newTicket');
      }
    });

    document.getElementById('logoutBtn').addEventListener('click', async () => {
      try {
        await request(CONFIG.auth.loginEndpoint, 'DELETE');
        sessionEvents?.postMessage('cambio');
        clearPrivateView();
        showToast('Sesión cerrada.');
      } catch (error) {
        showToast(error.message);
      }
    });

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        if (btn.dataset.view === 'report' && !isReportAllowed()) return;
        if (online && signedUser && btn.dataset.view !== 'newTicket') {
          try {
            await loadSharedTickets();
            syncAuthUI();
            updateNavCounter();
          } catch (error) {
            showToast(error.message);
            return;
          }
        }
        switchView(btn.dataset.view);
      });
    });

    document.getElementById('ticketForm').addEventListener('submit', handleTicketSubmit);
    document.getElementById('btnNewAnotherTicket').addEventListener('click', resetTicketForm);
    document.getElementById('btnGoToDashboard').addEventListener('click', () => {
      resetTicketForm();
      switchView('dashboard');
    });

    document.getElementById('loginForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const emailEl = document.getElementById('loginEmail');
      const passEl = document.getElementById('loginPass');
      const errBox = document.getElementById('loginErrorBox');
      errBox.style.display = 'none';

      if (!emailEl.checkValidity() || !passEl.checkValidity()) {
        emailEl.dispatchEvent(new Event('invalid', { cancelable: true }));
        passEl.dispatchEvent(new Event('invalid', { cancelable: true }));
        return;
      }

      try {
        const session = await request(CONFIG.auth.loginEndpoint, 'POST', {
          email: emailEl.value.trim(),
          password: passEl.value
        });
        passEl.value = '';
        sessionEvents?.postMessage('cambio');
        await startSession(session);
      } catch (error) {
        errBox.textContent = error.message;
        errBox.style.display = 'block';
      }
    });

    // Filtros horizontales + scroll arrows + buscador
    const tabsEl = document.getElementById('dashboardFilterTabs');
    tabsEl.querySelectorAll('.filter-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        currentFilter = tab.dataset.filter;
        syncFilterButtons();
        tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
        renderDashboard();
      });
    });

    tabsEl.addEventListener('scroll', updateFilterRailOverflow, { passive: true });
    window.addEventListener('resize', updateFilterRailOverflow);

    document.getElementById('filterScrollPrev').addEventListener('click', () => {
      tabsEl.scrollBy({ left: -170, behavior: 'smooth' });
    });
    document.getElementById('filterScrollNext').addEventListener('click', () => {
      tabsEl.scrollBy({ left: 170, behavior: 'smooth' });
    });

    document.getElementById('searchTicketsInput').addEventListener('input', renderDashboard);

    const onMonthChange = (e) => {
      if (!e.target.value) return;
      activeMonth = e.target.value;
      renderDashboard();
      if (isReportAllowed()) renderReport();
    };
    document.getElementById('dashboardMonthSelect').addEventListener('change', onMonthChange);
    document.getElementById('reportMonthSelect').addEventListener('change', onMonthChange);

    document.getElementById('btnExportCsv').addEventListener('click', exportMonthlyCsv);
    document.getElementById('btnPrintReport').addEventListener('click', () => {
      if (isReportAllowed()) window.print();
    });

    // Ajuste de saldo (solo Karín)
    document.getElementById('btnOpenBalanceAdjust').addEventListener('click', openBalanceAdjustDialog);
    document.getElementById('btnCloseBalanceAdjust').addEventListener('click', () => document.getElementById('balanceAdjustDialog').close(''));
    document.getElementById('btnCancelBalanceAdjust').addEventListener('click', () => document.getElementById('balanceAdjustDialog').close(''));
    document.getElementById('balanceAdjustForm').addEventListener('submit', handleBalanceAdjustSubmit);

    // Visor de imágenes
    const lightboxDlg = document.getElementById('imageLightboxDialog');
    document.getElementById('btnCloseLightbox').addEventListener('click', () => lightboxDlg.close(''));
    lightboxDlg.addEventListener('close', () => document.getElementById('lightboxImg').removeAttribute('src'));

    // Drawer de detalle/gestión (sin cierre en backdrop; guardia de cambios sin guardar)
    const detailDlg = document.getElementById('detailDialog');
    document.getElementById('btnCloseDetailDialog').addEventListener('click', requestCloseDrawer);
    detailDlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      requestCloseDrawer();
    });

    document.getElementById('btnKeepEditingUnsaved').addEventListener('click', hideUnsavedBanner);
    document.getElementById('btnDiscardUnsaved').addEventListener('click', () => {
      const pending = drawerState.pendingExitAction;
      hideUnsavedBanner();
      if (!pending) return;
      if (pending.kind === 'closeDrawer') {
        closeDrawerNow();
      } else if (pending.kind === 'leaveInlinePanel') {
        if (drawerState.finalizeAttachment?.previewUrl) URL.revokeObjectURL(drawerState.finalizeAttachment.previewUrl);
        drawerState.activeInlinePanel = null;
        drawerState.cancelReason = '';
        drawerState.finalizeResult = '';
        drawerState.finalizeAttachment = null;
        drawerState.correctReason = '';
        drawerState.blockError = '';
        renderDrawerContent();
      }
    });

    document.getElementById('btnRefreshConflictTicket').addEventListener('click', async () => {
      try {
        if (online) await loadSharedTickets();
        const fresh = TicketStore.getTicketById(drawerState.ticketId);
        if (!fresh) {
          closeDrawerNow();
          renderDashboard();
          return;
        }
        syncDrawerStateWithTicket(fresh);
        updateNavCounter();
        renderDashboard();
        if (isReportAllowed()) renderReport();
        renderDrawerContent();
        showToast('Datos del ticket actualizados.');
      } catch (err) {
        showToast(err.message);
      }
    });
  }

  window.addEventListener('DOMContentLoaded', async () => {
    buildControls();
    bindDropzoneEvents();
    initAccessibleValidation();
    initDialogLightDismissFallback();
    initToggletips();
    bindEvents();
    if (!online) {
      const dataKeys = new Set([STORAGE.tickets, STORAGE.carryoverByMonth, STORAGE.balanceAdjustments, STORAGE.areaCatalog]);
      window.addEventListener('storage', event => {
        if (dataKeys.has(event.key)) refreshDemoData();
      });
      document.addEventListener('uca-refresh-demo', refreshDemoData);
    }
    syncMonthInputs();
    syncAuthUI();

    if (online) {
      try {
        await startSession(await request(CONFIG.auth.loginEndpoint));
      } catch (error) {
        if (error.status !== 401) {
          const box = document.getElementById('loginErrorBox');
          box.textContent = error.message;
          box.style.display = 'block';
        }
      }
    } else {
      try {
        updateNavCounter();
        switchView(canManage() || isSystems() ? 'dashboard' : 'newTicket');
        renderReport();
      } catch (error) {
        showToast(error.message);
      }
    }
  });

  // Exposición de utilidades puras para pruebas automatizadas
  window.__UCA_TICKETERA_TEST_API__ = {
    computeMonthlyHoursLedger,
    formatDurationHuman,
    formatHoursFromMinutes,
    buildMonthlyCsvString,
    sanitizeTicketForRole,
    TicketStore
  };
})();
