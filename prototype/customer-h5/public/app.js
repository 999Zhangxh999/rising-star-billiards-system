'use strict';
/*
 * 明日之星台球俱乐部 · 顾客端 1:1 复刻页面
 * 视觉层：按 84 屏原型逐屏导出的底图（/assets/bg）+ 文字坐标（/assets/layout），每屏一次的模板渲染
 * 业务层：全部调用真实后端 /api/v1（登录、首页、地图、球台详情、预约、支付演示、票根、申诉）
 */
(function () {
  const API = '/api/v1';
  const ASSET_V = '?v=r9';   // 底图/布局素材版本号，改图后强制刷新缓存
  const bgEl = document.getElementById('bg');
  const textsEl = document.getElementById('texts');
  const extraEl = document.getElementById('extra');
  const hitsEl = document.getElementById('hits');
  const toastEl = document.getElementById('toast');
  const phoneEl = document.getElementById('phone');
  const wrapEl = document.getElementById('phoneWrap');
  const fxEl = document.getElementById('fx');

  const app = { route: null, params: {}, stack: [], busy: false, token: null, account: localStorage.getItem('rs_acct') || '1234', user: null, skew: 0, home: null, stageH: 844, striking: false, tabMeta: null, homeFx: null };
  const layoutCache = {};
  let timers = [];
  let toastTimer = null;

  /* ------------------------------------------------------------------ 基础工具 */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) { try { return crypto.randomUUID(); } catch (e) { /* ignore */ } }
    const b = new Uint8Array(16); (window.crypto || window.msCrypto).getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmtDur(total) {
    const s = Math.max(0, Math.floor(total));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h > 0 ? `${h}:${pad2(m)}:${pad2(sec)}` : `${pad2(m)}:${pad2(sec)}`;
  }
  function serverNow() { return Date.now() + app.skew; }
  function syncClock(d) { if (d && d.serverTime) { const t = Date.parse(d.serverTime); if (!isNaN(t)) app.skew = t - Date.now(); } }
  function money2(v) { return '¥' + Number(v || 0).toFixed(2); }
  function moneyInt(v) { const n = Number(v || 0); return '¥' + (Number.isInteger(n) ? String(n) : n.toFixed(2)); }
  function dateSpaced(label) { return String(label || '').replace(/^(\d+)月(\d+)日$/, '$1 月$2 日'); }
  function todayMMDD() {
    const d = new Date(serverNow() + 8 * 3600 * 1000);
    return pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate());
  }
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms || 1700);
  }
  function parseFillColor(c) { return c || '#888888'; }

  /* 台型 / 台名口径：麻将室(MJ) 与球台共用同一套预约流程，展示名单独处理 */
  function isMj(t) {
    return !!t && (t.ballKind === 'MAHJONG' || t.typeCode === 'MAHJONG' || t.typeLabel === '麻将' || t.tableCode === 'MJ' || t.code === 'MJ');
  }
  function tableNameOf(code) { return code === 'MJ' ? '麻将室' : `${code} 号台`; }
  function tableName(t) {
    if (!t) return '';
    const c = t.tableCode || t.code;
    return (isMj(t) || c === 'MJ') ? '麻将室' : `${c} 号台`;
  }
  function isTplName(name) { return /^map_mj/.test(name || ''); }

  /* ------------------------------------------------------------------ 网络 */
  async function api(method, path, body, opts) {
    opts = opts || {};
    const headers = {};
    if (app.token) headers['authorization'] = 'Bearer ' + app.token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (opts.idem || (method !== 'GET' && !path.startsWith('/auth/'))) {
      opts.key ||= uuid();
      headers['idempotency-key'] = opts.key;
    }
    let res;
    try {
      res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) {
      throw Object.assign(new Error('网络异常，请稍后重试'), { code: 'NETWORK' });
    }
    let json = null;
    try { json = await res.json(); } catch (e) { /* ignore */ }
    if (!json || json.code !== 'OK') {
      const err = new Error((json && json.message) || '请求失败');
      err.code = json && json.code; err.data = json && json.data; err.status = res.status;
      if (!opts.retry && ['AUTH_TOKEN_INVALID', 'AUTH_TOKEN_EXPIRED', 'AUTH_REQUIRED'].includes(err.code)) {
        await login(app.account);
        return api(method, path, body, Object.assign({}, opts, { retry: true }));
      }
      throw err;
    }
    const d = json.data;
    if (d && d.serverTime) syncClock(d);
    return d;
  }

  async function login(code) {
    const d = await api('POST', '/auth/wx-login', { code }, { retry: true });
    app.account = code; localStorage.setItem('rs_acct', code);
    app.token = d.accessToken; app.user = d.user; syncClock(d);
    document.querySelectorAll('#devbar [data-acct]').forEach((b) => b.classList.toggle('on', b.dataset.acct === code));
  }
  async function refreshUser() {
    const d = await api('GET', '/customer/me'); if (d && d.user) app.user = d.user; return app.user;
  }

  /* ------------------------------------------------------------------ 舞台 / 渲染 */
  function fit() {
    const bar = document.getElementById('devbar');
    const barH = bar ? bar.offsetHeight : 0;
    const availW = window.innerWidth - 20;
    const availH = window.innerHeight - barH - 20;
    const H = app.stageH || 844;
    const s = Math.max(0.4, Math.min(1.18, availW / 390, availH / H));
    phoneEl.style.transform = 'scale(' + s + ')';
    wrapEl.style.width = (390 * s) + 'px';
    wrapEl.style.height = (H * s) + 'px';
  }
  /** 舞台高度：所有页面统一 844（选台页压缩原平面图、顶部横带放麻将室，不再加长） */
  function setStageH(h) {
    const hh = h || 844;
    app.stageH = hh;
    phoneEl.style.height = hh + 'px';
    bgEl.style.height = hh + 'px';
    fxEl.style.height = hh + 'px';
    fit();
  }

  function resetStage() {
    timers.forEach((t) => clearInterval(t)); timers = [];
    textsEl.innerHTML = ''; extraEl.innerHTML = ''; hitsEl.innerHTML = ''; fxEl.innerHTML = '';
    bgEl.style.clipPath = ''; bgEl.style.webkitClipPath = '';
    phoneEl.style.background = '';
    app.striking = false;
    toastEl.classList.add('hidden');
  }
  function setBg(name) {
    const src = '/assets/bg/' + name + '.jpg' + ASSET_V;
    return new Promise((resolve) => {
      if (bgEl.getAttribute('data-name') === name && bgEl.complete) { resolve(); return; }
      const done = () => { bgEl.setAttribute('data-name', name); resolve(); };
      bgEl.onload = done; bgEl.onerror = done;
      bgEl.src = src;
    });
  }
  async function getTpl(name) {
    if (!layoutCache[name]) {
      layoutCache[name] = await fetch('/assets/layout/' + name + '.json' + ASSET_V).then((r) => r.json());
    }
    return layoutCache[name].map((r) => Object.assign({}, r));
  }
  function addCountdown(el, seconds, opts) {
    opts = opts || {};
    const base = Date.now();
    const prefix = opts.prefix || '';
    let fired = false;
    const tick = () => {
      const elapsed = Math.floor((Date.now() - base) / 1000);
      const rem = Math.max(0, seconds - elapsed);
      el.textContent = prefix + fmtDur(rem);
      if (rem <= 0 && !fired) { fired = true; if (opts.onZero) { try { opts.onZero(); } catch (e) { /* ignore */ } } }
    };
    tick();
    timers.push(setInterval(tick, 1000));
  }
  function addText(r) {
    const el = document.createElement('div');
    el.className = r.mahjong ? 't mj-badge' : 't';
    el.textContent = r.t == null ? '' : r.t;
    if (r.t === '19:38') {
      const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      const tick = () => { el.textContent = clock.format(serverNow()); };
      tick();
      timers.push(setInterval(tick, 10000));
    }
    if (r.right != null) el.style.right = r.right + 'px';
    else el.style.left = r.x + 'px';
    el.style.top = (r.y - 1) + 'px';
    el.style.fontSize = r.s + 'px';
    el.style.color = parseFillColor(r.color);
    if (r.bold) el.style.fontWeight = '600';
    if (r.ls) el.style.letterSpacing = r.ls + 'px';
    if (r.rot) { el.style.transform = 'rotate(' + (-r.rot) + 'deg)'; el.style.transformOrigin = '0 0'; }
    textsEl.appendChild(el);
    if (r._cd) addCountdown(el, r._cd.seconds, { prefix: r._cd.prefix || '', onZero: r._cd.onZero });
    return el;
  }
  function addHit(h) {
    const el = document.createElement(h.label ? 'button' : 'div');
    el.className = 'hit';
    if (h.label) {
      el.type = 'button';
      el.setAttribute('aria-label', h.label);
      el.classList.add('room-hit');
    }
    el.style.left = h.x + 'px'; el.style.top = h.y + 'px'; el.style.width = h.w + 'px'; el.style.height = h.h + 'px';
    if (h.round) el.style.borderRadius = '24px';
    el.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      if (app.busy) return;
      app.busy = true;
      try { await h.onTap(ev); }
      catch (e) { toast((e && e.message) || '操作失败'); }
      finally { setTimeout(() => { app.busy = false; }, 120); }
    });
    hitsEl.appendChild(el);
  }
  async function paint(tplName, rows, opts) {
    opts = opts || {};
    await setBg(opts.bg || tplName);
    setStageH(opts.h || 844);
    textsEl.innerHTML = ''; hitsEl.innerHTML = ''; extraEl.innerHTML = ''; fxEl.innerHTML = '';
    timers.forEach((t) => clearInterval(t)); timers = [];

    if (opts.tab) rows = rows.filter((r) => !(r.y > 755 && (r.t === '首页' || r.t === '我的')));
    rows.forEach(addText);
    if (opts.tab) renderTabBar(extraEl, opts.tab);
    if (opts.extra) { try { opts.extra(extraEl); } catch (e) { console.error(e); } }
    (opts.hits || []).forEach(addHit);
    fit();
  }
  /** rows 替换：map = { 原文: 新文本 | {..覆盖} | null(删) } */
  function rep(rows, map) {
    return rows.map((r) => {
      if (!Object.prototype.hasOwnProperty.call(map, r.t)) return r;
      const v = map[r.t];
      if (v === null || v === undefined) return null;
      if (typeof v === 'string') return Object.assign(r, { t: v });
      return Object.assign(r, v);
    }).filter(Boolean);
  }
  function drop(rows, fn) { return rows.filter((r) => !fn(r)); }

  /* ------------------------------------------------------------------ 展示口径（对齐 PDF 文案） */
  function pdfType(t) { return isMj(t) ? '麻将' : t.typeLabel || '球台'; }
  function shortKind(t) {
    const k = t && t.ballKind;
    if (k === 'SNOOKER') return '斯诺克';
    if (k === 'CHINESE_EIGHT') return '中式八球';
    if (k === 'MAHJONG' || (t && t.typeLabel === '麻将')) return '麻将';
    if (t && /斯诺克/.test(t.typeLabel || '')) return '斯诺克';
    return '中式八球';
  }
  function ballNo(code) { return String(parseInt(code, 10)); }

  const CONFLICT_HEAD = {
    TABLE_RESERVED: '该球台已被占用', TABLE_IN_USE: '该球台已被占用', TABLE_PAUSED: '该球台已暂停预约',
    TABLE_CLOSED: '该球台暂不可约', STORE_CLOSED: '门店已结束营业', PAY_TIMEOUT: '支付已超时', DUPLICATE_ACTIVE: '你已有一笔有效预约'
  };

  /* ------------------------------------------------------------------ 路由 */
  async function go(route, params, opts) {
    opts = opts || {};
    if (!opts.replace && app.route) app.stack.push({ route: app.route, params: app.params });
    app.route = route; app.params = params || {};
    await render();
  }
  async function goHome() {
    app.stack = []; app.route = 'home'; app.params = {};
    await render();
  }
  async function back(fallback) {
    const prev = app.stack.pop();
    if (prev) { app.route = prev.route; app.params = prev.params; }
    else { app.route = fallback || 'home'; app.params = {}; }
    await render();
  }
  async function refresh() { await render(); }
  async function render() {
    const fn = SCREENS[app.route];
    if (!fn) { app.route = 'home'; return render(); }
    try { await fn(app.params); }
    catch (e) {
      console.error(e);
      if (e && e.code === 'AUTH_TOKEN_INVALID') { try { await login(app.account); return await render(); } catch (e2) { /* ignore */ } }
      toast((e && e.message) || '加载失败');
    }
  }

  const HIT_BACK = (onTap) => ({ x: 6, y: 42, w: 48, h: 46, onTap: onTap || (() => back()) });

  /* ================================================================== 界面动效层 */
  /* ---------- 底部标签栏（矢量/切图重绘，替代被抹除的烘焙底图） ---------- */
  const TAB_CFG = {
    home: {
      track: [70, 757.6, 250, 56.3, '#fff9eb', 28.15],
      pill: [75.4, 763.1, 164.5, 45.3, '#005339', 22.65],
      items: [
        { icon: 'home_on', ix: 116.0, iy: 771.2, label: '首页', lx: 154.6, ly: 775.8, color: '#f4ffff' },
        { icon: 'me_off', ix: 286.4, iy: 771.2, label: '我的', lx: 247.0, ly: 775.8, color: '#174a29' }
      ]
    },
    my: {
      shadow: [53.5, 759.0, 283, 70.0, '#16412a', 35.0],
      track: [60, 757.5, 269.5, 54, '#fbf2e3', 27],
      pill: [151.2, 762.3, 172.7, 46.7, '#174a29', 23.35],
      items: [
        { icon: 'home_off', ix: 69.2, iy: 767.8, label: '首页', lx: 111.4, ly: 775.8, color: '#174a29' },
        { icon: 'me_on', ix: 197.3, iy: 767.4, label: '我的', lx: 242.2, ly: 775.8, color: '#fafff4' }
      ]
    }
  };
  function renderTabBar(el, kind) {
    const cfg = TAB_CFG[kind]; if (!cfg) return;
    const wrap = document.createElement('div'); wrap.className = 'tabwrap';
    const rect = (b) => {
      const d = document.createElement('div'); d.className = 'tb';
      d.style.left = b[0] + 'px'; d.style.top = b[1] + 'px'; d.style.width = b[2] + 'px'; d.style.height = b[3] + 'px';
      d.style.background = b[4]; d.style.borderRadius = b[5] + 'px';
      wrap.appendChild(d);
    };
    if (cfg.shadow) rect(cfg.shadow);
    rect(cfg.track); rect(cfg.pill);
    cfg.items.forEach((it) => {
      const m = app.tabMeta && app.tabMeta[it.icon];
      if (m) {
        const img = document.createElement('img'); img.className = 'tabIco'; img.src = m.file; img.alt = ''; img.draggable = false;
        img.style.left = it.ix + 'px'; img.style.top = it.iy + 'px'; img.style.width = m.w + 'px'; img.style.height = m.h + 'px';
        wrap.appendChild(img);
      }
      const lb = document.createElement('div'); lb.className = 'tabLbl'; lb.textContent = it.label;
      lb.style.left = it.lx + 'px'; lb.style.top = it.ly + 'px'; lb.style.fontSize = '17px'; lb.style.color = it.color;
      wrap.appendChild(lb);
    });
    el.appendChild(wrap);
  }

  /* ---------- 首页：球杆出杆击打白球（点击「立即预约 / 查看球台」或白球触发，≤0.5s 后进入选台） ---------- */
  function cueGeo(cue) {
    const a = cue.angle * Math.PI / 180, ux = Math.cos(a), uy = Math.sin(a);
    return { ux, uy, mx: cue.tipX - ux * cue.len / 2, my: cue.tipY - uy * cue.len / 2 };
  }
  function ensureHomeFx(el, active) {
    el = el || extraEl;
    const meta = app.homeFx; if (!meta) return null;
    const ball = Object.assign({}, active ? meta.ballActive : meta.ball);
    const cue = Object.assign({}, active ? meta.cueActive : meta.cue);
    let img = el.querySelector('.ballSprite'), cueEl = el.querySelector('.cueStick');
    if (!img) {
      img = document.createElement('img'); img.className = 'ballSprite'; img.src = ball.file; img.alt = ''; img.draggable = false;
      img.style.left = ball.x + 'px'; img.style.top = ball.y + 'px'; img.style.width = ball.w + 'px'; img.style.height = ball.h + 'px';
      img.style.filter = 'drop-shadow(0 10px 14px rgba(0, 0, 0, .30))';
      el.appendChild(img);
    }
    if (!cueEl) {
      const g = cueGeo(cue);
      cueEl = document.createElement('div'); cueEl.className = 'cueStick';
      cueEl.style.left = (g.mx - cue.len / 2) + 'px'; cueEl.style.top = (g.my - cue.w / 2) + 'px';
      cueEl.style.width = cue.len + 'px'; cueEl.style.height = cue.w + 'px';
      cueEl.style.transform = 'rotate(' + cue.angle + 'deg)';
      el.appendChild(cueEl);
    }
    return { img, cueEl, ball, cue };
  }
  function playHomeStrike(active) {
    return new Promise((resolve) => {
      if (app.striking) { resolve(); return; }
      const refs = ensureHomeFx(extraEl, active); if (!refs) { resolve(); return; }
      app.striking = true;
      const { img, cueEl, ball, cue } = refs;
      const g = cueGeo(cue);
      const DUR = 430, T_HIT = 0.46;
      const reach = Math.hypot(ball.cx - cue.tipX, ball.cy - cue.tipY) - ball.r + 1.5;
      const tr = (v) => 'translate(' + (g.ux * v).toFixed(2) + 'px, ' + (g.uy * v).toFixed(2) + 'px)';
      const rot = 'rotate(' + cue.angle + 'deg) ';
      cueEl.animate([
        { transform: rot + tr(0) },
        { transform: rot + tr(-15), offset: 0.2, easing: 'cubic-bezier(.35, 0, .85, .5)' },
        { transform: rot + tr(reach), offset: T_HIT, easing: 'cubic-bezier(.1, .75, .3, 1)' },
        { transform: rot + tr(reach + 13), offset: 0.56 },
        { transform: rot + tr(reach - 14), offset: 1 }
      ], { duration: DUR, easing: 'linear', fill: 'forwards' });
      const dx = g.ux, dy = g.uy;
      img.animate([
        { transform: 'translate(0px, 0px) scale(1)', filter: 'blur(0px)' },
        { transform: 'translate(0px, 0px) scale(1)', filter: 'blur(0px)', offset: T_HIT, easing: 'cubic-bezier(.5, 0, .95, .55)' },
        { transform: 'translate(' + (dx * 26).toFixed(1) + 'px, ' + (dy * 26 - 2).toFixed(1) + 'px) scale(1.05, .95)', filter: 'blur(0px)', offset: 0.5 },
        { transform: 'translate(' + (dx * 340).toFixed(1) + 'px, ' + (dy * 340).toFixed(1) + 'px) scale(.88)', filter: 'blur(1.4px)', offset: 1 }
      ], { duration: DUR, easing: 'linear', fill: 'forwards' });
      // 击球点高光
      const flash = document.createElement('div'); flash.className = 'hitFlash';
      const fx0 = ball.cx - dx * ball.r * 0.72, fy0 = ball.cy - dy * ball.r * 0.72;
      flash.style.left = (fx0 - 34) + 'px'; flash.style.top = (fy0 - 34) + 'px';
      flash.style.width = '68px'; flash.style.height = '68px';
      fxEl.appendChild(flash);
      flash.animate([
        { transform: 'scale(.2)', opacity: 0 },
        { transform: 'scale(.55)', opacity: .95, offset: 0.12 },
        { transform: 'scale(1.7)', opacity: 0 }
      ], { duration: 220, delay: Math.round(DUR * T_HIT) - 24, easing: 'ease-out', fill: 'both' });
      setTimeout(() => { app.striking = false; resolve(); }, DUR);
    });
  }

  /* ================================================================== 屏幕实现 */
  const SCREENS = {};

  /* ---------- 首页 ---------- */
  SCREENS.home = async function () {
    resetStage();
    const d = await api('GET', '/customer/home'); syncClock(d); app.home = d;
    if (d.user) app.user = d.user;
    app.snapshot = storeSnapshot(d);
    const a = d.active;
    const hits = [];
    const strikeGo = async (ev) => {
      if (ev) { ev.preventDefault(); ev.stopPropagation(); }
      if (app.striking) return;
      await playHomeStrike(!!a);
      await go('map');
    };
    const meta = app.homeFx || {};
    const ball = a ? meta.ballActive : meta.ball;
    if (a) {
      let rows = await getTpl('home_active');
      rows = rep(rows, {
        '营业中': d.store.statusText,
        '3': String(d.queueCount),
        '查看预约券': a.status === 'WAIT_PAY' ? '继续支付' : '查看预约券',
        '剩余24:36': { t: '剩余', _cd: { prefix: '剩余 ', seconds: a.remainingSeconds, onZero: () => refresh() } }
      });
      if (ball) hits.push({ x: Math.round(ball.cx - 68), y: Math.round(ball.cy - 68), w: 136, h: 136, onTap: strikeGo }); // 白球
      hits.push({ x: 190, y: 250, w: 190, h: 62, onTap: strikeGo });                          // 查看球台
      hits.push({ x: 24, y: 446, w: 346, h: 74, onTap: () => go('ticket', { id: a.bookingId, mode: 'mine' }) }); // 查看预约券卡片
      hits.push({ x: 140, y: 690, w: 130, h: 34, onTap: () => go('notice') });
      hits.push({ x: 62, y: 752, w: 132, h: 68, onTap: () => refresh() });    // 首页
      hits.push({ x: 194, y: 752, w: 138, h: 68, onTap: () => go('mytab') }); // 我的
      await paint('home_active', rows, { hits, tab: 'home', extra: (el) => { ensureHomeFx(el, true); } });
    } else {
      let rows = await getTpl('home_empty');
      rows = rep(rows, { '营业中': d.store.statusText });
      if (ball) hits.push({ x: Math.round(ball.cx - 68), y: Math.round(ball.cy - 68), w: 136, h: 136, onTap: strikeGo }); // 白球
      hits.push({ x: 140, y: 240, w: 232, h: 72, onTap: strikeGo });          // 立即预约
      hits.push({ x: 26, y: 452, w: 340, h: 66, onTap: () => go('myres') });  // 我的预约卡片
      hits.push({ x: 140, y: 690, w: 130, h: 34, onTap: () => go('notice') });
      hits.push({ x: 62, y: 752, w: 132, h: 68, onTap: () => refresh() });    // 首页
      hits.push({ x: 194, y: 752, w: 138, h: 68, onTap: () => go('mytab') }); // 我的
      await paint('home_empty', rows, { hits, tab: 'home', extra: (el) => { ensureHomeFx(el, false); } });
    }
  };

  /* ---------- 选台预约（地图） ---------- */
  const TILE = {
    '03': { code: [66.9, 343.4, 18], state: [61.0, 365.4, 12], tlabel: [77.9, 382.4], hit: [45, 315.4, 66, 86.2] },
    '02': { code: [151.2, 343.4, 18], state: [144.8, 365.4, 12], tlabel: [160.2, 382.4], hit: [128, 315.4, 65, 86.2] },
    '01': { code: [236.3, 343.4, 18], state: [229.1, 365.4, 12], tlabel: [242.9, 382.4], hit: [211, 315.4, 64, 86.2] },
    '04': { label: [58.3, 462.4, 12.5], tlabel: [85.2, 475.1, 7.6], hit: [41, 433.9, 88, 62.8] },
    '06': { code: [171.1, 474.5, 18], state: [165.1, 496.5, 12], tlabel: [178.8, 513.4], hit: [149, 442.0, 60, 91.6] },
    '07': { code: [248.6, 474.5, 18], state: [242.2, 496.5, 12], tlabel: [256.6, 513.4], hit: [226, 442.0, 61, 91.6] },
    '08': { code: [325.2, 474.5, 18], state: [314.2, 496.0, 11], tlabel: [332.9, 513.4], hit: [301, 442.0, 62, 91.6] },
    '05': { label: [58.3, 540.0, 12.5], tlabel: [85.2, 552.7, 7.6], hit: [41, 512.9, 88, 61.0] },
    '11': { code: [173.0, 582.2, 18], state: [165.1, 604.2, 12], tlabel: [178.8, 621.2], hit: [149, 545.2, 60, 91.6] },
    '10': { code: [252.4, 582.2, 18], state: [242.2, 604.2, 12], tlabel: [256.6, 621.2], hit: [226, 545.2, 61, 91.6] },
    '09': { code: [324.8, 582.2, 18], state: [318.9, 604.2, 12], tlabel: [332.9, 621.2], hit: [301, 545.2, 62, 91.6] }
  };
  const STATE_TEXT = { FREE: '可预约', OCCUPIED: '已占用', HELD: '已保留', RESERVED: '已预约', PAUSED: '暂停预约', CLOSED: '暂不可约' };
  const STATE_COLOR = { FREE: '#a8f6c0', OCCUPIED: '#f7e9dd', HELD: '#f3e3a9', RESERVED: '#f3e3a7', PAUSED: '#c7d3c9', CLOSED: '#c7d3c9' };
  // The artwork is a 390 × 844 fixed stage. Reuse its mahjong icon in the new interactive slot.
  const MJ_TILE = { x: 33, y: 236, w: 142, h: 62 };
  function mapDecorations(el, data) {
    const layer = document.createElement('div');
    layer.className = 'map-live';
    layer.style.setProperty('--plan', 'url("' + bgEl.src + '")');
    if (!data.myActive) {
      const deposit = document.createElement('span');
      deposit.className = 'map-deposit';
      deposit.textContent = '预约押金 ' + moneyInt(data.store.depositAmount);
      layer.appendChild(deposit);
    }
    const room = data.tables.find(isMj);
    if (room) {
      const card = document.createElement('div');
      card.className = 'map-room';
      card.dataset.state = room.pendingPayment ? 'RESERVED' : room.state;
      const { x, y, w, h } = MJ_TILE;
      Object.assign(card.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      const title = document.createElement('strong');
      title.textContent = '麻将室';
      const status = document.createElement('span');
      status.textContent = room.pendingPayment ? '待支付' : STATE_TEXT[room.state];
      card.append(title, status);
      layer.appendChild(card);
    }
    el.appendChild(layer);
  }

  function centeredX(cx, text, s, ls) { const w = String(text).length * s + (String(text).length - 1) * (ls || 0); return Math.round((cx - w / 2) * 10) / 10; }

  SCREENS.map = async function () {
    resetStage();
    const d = await api('GET', '/customer/map'); syncClock(d);
    app.snapshot = storeSnapshot(d);
    const mine = d.myActive;
    const myCode = mine ? mine.tableCode : null;
    const banner = !!mine;
    const tplName = banner ? (myCode === '03' ? 'map_03' : myCode === '06' ? 'map_06' : 'map_mj') : 'map_none';
    const base = await getTpl(tplName);
    const freeCount = d.tables.filter((t) => t.state === 'FREE').length;
    // 模板只保留：头部(y<140)、底部说明(y>=740)、固定艺术字(fix)；台位文字全部按实时数据生成
    let rows = base.filter((r) => r.fix || r.y < 140 || r.y >= 740);
    rows = rows.map((r) => {
      const t = r.t;
      if (t === '点选绿灯球台查看详情') return Object.assign(r, { t: '点选球台或麻将室查看详情' });
      if (t === '2 张可订') return banner ? null : Object.assign(r, { t: freeCount + ' 个可订' });
      if (banner && mine.status === 'WAIT_PAY') {
        if (/^已为你保留/.test(t)) return Object.assign(r, { t: tableNameOf(myCode) + ' 待支付' });
        if (t === '查看预约券') return Object.assign(r, { t: '继续支付' });
      }
      if (/^已为你保留/.test(t)) return Object.assign(r, { t: '已为你保留' + tableNameOf(myCode) });
      if (t === '剩余24:36') return Object.assign(r, { t: '剩余', _cd: { prefix: '剩余 ', seconds: mine ? mine.remainingSeconds : 0, onZero: () => refresh() } });
      if (banner && r.y >= 740 && (t === '03 号台' || t === '06 号台' || t === '麻将桌')) return Object.assign(r, { t: tableNameOf(myCode) });
      if (banner && r.y >= 740 && (t === '脸谱斯诺克' || t === '银腿斯诺克' || t === '麻将')) return Object.assign(r, { t: pdfType(mine) });
      return r;
    }).filter(Boolean);
    const hits = [HIT_BACK(() => go('home', {}, { replace: true }))];
    for (const t of d.tables) {
      const st = t.state;
      const stText = t.pendingPayment ? '待支付' : STATE_TEXT[st] || st;
      const stColor = STATE_COLOR[st] || STATE_COLOR.CLOSED;
      if (isMj(t)) {
        hits.push({ ...MJ_TILE, label: '麻将室 · ' + stText, onTap: () => go('detail', { tableId: t.id }) });
        continue;
      }
      const spec = TILE[t.code]; if (!spec) continue;
      if (spec.label) {
        rows.push({ t: t.code + ' ' + stText, x: spec.label[0], y: spec.label[1], s: spec.label[2], rot: 0, color: stColor });
        // 横向窄卡(04/05)同样在状态下方空余处标台型
        const tl = t.typeLabel || pdfType(t);
        rows.push({ t: tl, x: centeredX(spec.tlabel[0], tl, spec.tlabel[2], 0.02), y: spec.tlabel[1], s: spec.tlabel[2], rot: 0, color: '#d6efe2', ls: 0.02 });
      } else {
        rows.push({ t: t.code, x: spec.code[0], y: spec.code[1], s: spec.code[2], rot: 0, color: '#f8fff5' });
        rows.push({ t: stText, x: spec.state[0], y: spec.state[1], s: spec.state[2], rot: 0, color: stColor });
        if (st === 'HELD') {
          if (t.code === '06') rows.push({ t: '06为你保留', x: 245, y: 478.8, s: 13, rot: 0, color: '#fbfff5' });
          else rows.push({ t: t.code + '为你保留', x: 73, y: 391.7, s: 13, rot: 0, color: '#8f6538' });
        }
        // 台型小字：标在「可预约/已预约…」下面的空余处
        const typeText = t.typeLabel || pdfType(t);
        rows.push({ t: typeText, x: centeredX(spec.tlabel[0], typeText, 9.2, 0.05), y: spec.tlabel[1], s: 9.2, rot: 0, color: '#d6efe2', ls: 0.05 });
      }
      const h = spec.hit;
      hits.push({ x: h[0], y: h[1], w: h[2], h: h[3], onTap: () => go('detail', { tableId: t.code }) });
    }
    // 底部操作
    if (banner) {
      hits.push({ x: 20, y: 88, w: 350, h: 40, onTap: () => go('ticket', { id: mine.bookingId, mode: 'mine' }) });
      hits.push({ x: 24, y: 778, w: 342, h: 58, onTap: () => go('ticket', { id: mine.bookingId, mode: 'mine' }) });
    } else {
      hits.push({ x: 294, y: 744, w: 76, h: 30, onTap: () => go('notice') });
    }
    await paint(tplName, rows, { hits, extra: (el) => mapDecorations(el, d) });
  };

  /* ---------- 球台详情 ---------- */
  async function fetchTable(id) { const d = await api('GET', '/customer/tables/' + encodeURIComponent(id)); syncClock(d); return d; }

  SCREENS.detail = async function (p) {
    resetStage();
    const t = await fetchTable(p.tableId);
    if (t.state === 'FREE' && t.action === 'VIEW_ACTIVE') return go('blocked', {}, { replace: true });
    if (t.state === 'HELD' && t.action === 'VIEW_TICKET') {
      const act = await api('GET', '/customer/reservations/active'); syncClock(act);
      if (act.booking) return go('ticket', { id: act.booking.bookingId, mode: 'mine' }, { replace: true });
    }
    const kind = t.ballKind === 'SNOOKER' ? 'snooker' : (isMj(t) ? 'mj' : 'cn8');
    let tplName;
    if (t.state === 'FREE' && (t.canReserve || t.action === 'AUTHORIZE_PHONE')) tplName = 'detail_' + kind + '_avail';
    else if (t.state === 'RESERVED') tplName = 'detail_' + kind + '_reserved';
    else if (t.state === 'PAUSED') tplName = kind === 'mj' ? 'detail_mj_paused' : 'detail_snooker_paused';
    else tplName = 'detail_' + kind + '_plain';

    let rows = await getTpl(tplName);
    const isCn8 = kind === 'cn8';
    const map = {
      '03 号台': `${t.code} 号台`, '01 号台': `${t.code} 号台`, '10 号台': `${t.code} 号台`, '04 号台': `${t.code} 号台`, '08 号台': `${t.code} 号台`,
      '麻将桌': '麻将室', '球台详情': isMj(t) ? '房间详情' : '球台详情', '麻将': pdfType(t),
      '预约人微信名': isMj(t) ? '房间预约人' : '预约人微信名',
      '脸谱斯诺克': pdfType(t), '星牌斯诺克': pdfType(t), '银腿斯诺克': pdfType(t), '金腿斯诺克': pdfType(t),
      '中式八球': pdfType(t), '普台· 中式八球': pdfType(t),
      '可预约': STATE_TEXT[t.state] || '可预约', '已占用': STATE_TEXT[t.state] || '已占用', '已预约': STATE_TEXT[t.state] || '已预约', '暂停预约': STATE_TEXT[t.state] || '暂停预约',
      '小林': t.reserverName || '已隐藏', '阿远': t.reserverName || '已隐藏',
      '¥20': { t: moneyInt(t.depositAmount), right: 44 }
    };
    rows = rep(rows, map);
    // 点缀 · 颜色修正（PDF 取色失败）
    rows.forEach((r) => { if (r.t === '·') { r.color = '#a8e6c4'; } if (isCn8 && r.s === 9) r.color = '#fbf6e8'; });
    const hits = [HIT_BACK(() => back('map'))];
    const isAvail = tplName.endsWith('_avail');
    if (isAvail) {
      hits.push({ x: 24, y: 712, w: 342, h: 58, onTap: () => go('rule', { tableId: t.code, table: t }) });
      if (isCn8) {
        // 球台插画上的编号小字仅作装饰：保留
      }
    } else if (t.state === 'OCCUPIED' || t.state === 'CLOSED') {
      hits.push({ x: 96, y: 616, w: 198, h: 86, onTap: () => go('tip', { kind: t.state === 'CLOSED' ? 'closed' : 'occupied' }) });
    } else if (t.state === 'PAUSED') {
      hits.push({ x: 90, y: 616, w: 210, h: 86, onTap: () => go('tip', { kind: 'paused' }) });
    } else if (t.state === 'RESERVED') {
      hits.push({ x: 120, y: 640, w: 150, h: 110, onTap: () => toast(isMj(t) ? '这张麻将室已被其他顾客预约' : '这张球台已被其他顾客预约') });
    }
    await paint(tplName, rows, { hits });
  };

  /* ---------- 规则确认弹层 ---------- */
  SCREENS.rule = async function (p) {
    resetStage();
    const t = await fetchTable(p.tableId);
    p.table = t;
    let checked = p.checked === true;
    const paintRule = async () => {
      const code = t.code;
      const tplName = code === '06' ? 'rule_sheet_06' : 'rule_sheet';
      let rows = await getTpl(tplName);
      const dep = moneyInt(t.depositAmount);
      rows = rep(rows, {
        '03 号台': tableName(t), '06 号台': tableName(t),
        '超时未到，球台释放，押金不予退还。': isMj(t) ? '超时未到，房间释放，押金不予退还。' : '超时未到，球台释放，押金不予退还。',
        '脸谱斯诺克': pdfType(t), '银腿斯诺克': pdfType(t),
        '押金¥20': { t: '押金' + dep, right: 24 },
        '确认并支付¥20': `确认并支付${dep}`
      });
      const hits = [
        { x: 0, y: 96, w: 390, h: 248, onTap: () => back(p.from || 'detail') },
        { x: 322, y: 306, w: 48, h: 48, onTap: () => back(p.from || 'detail') }
      ];
      if (!checked) hits.push({ x: 26, y: 656, w: 228, h: 34, onTap: async () => { p.checked = true; checked = true; await paintRule(); } });
      else hits.push({ x: 26, y: 656, w: 228, h: 34, onTap: async () => { p.checked = false; checked = false; await paintRule(); } });
      hits.push({
        x: 24, y: 726, w: 342, h: 52, onTap: async () => {
          if (!checked) { toast('请先阅读并同意预约规则'); return; }
          await confirmRule(t, p.from === 'booking');
        }
      });
      await paint(tplName, rows, { hits, extra: (el) => { if (!checked) { const c = document.createElement('div'); c.className = 'cbx'; el.appendChild(c); } } });
    };
    await paintRule();
  };

  async function confirmRule(table, fromBooking) {
    await refreshUser();
    if (!app.user || !app.user.phoneAuthorized) {
      await go('booking', { tableId: table.code, table });
      return;
    }
    await createBooking(table);
  }
  async function createBooking(table) {
    try {
      const t = await api('POST', '/customer/reservations', { tableId: table.id, name: app.user.nickname, expectedDepositAmount: table.depositAmount }, { idem: true });
      syncClock(t);
      app.stack = [];
      await go('pay', { ticket: t }, { replace: true });
    } catch (e) {
      if (e.code === 'DEPOSIT_CHANGED') {
        await go('rule', { tableId: table.id, checked: false }, { replace: true });
        toast(e.message);
        return;
      }
      if (e.code === 'USER_HAS_ACTIVE_BOOKING') { await go('blocked'); return; }
      if (e.code === 'PHONE_NOT_AUTHORIZED') { await go('booking', { tableId: table.code, table }); return; }
      if (e.code === 'TABLE_NOT_AVAILABLE' || e.code === 'TABLE_RESERVATION_PAUSED' || e.code === 'BUSINESS_DAY_NOT_OPEN') {
        await go('tip', { kind: e.code === 'TABLE_RESERVATION_PAUSED' ? 'paused' : (e.code === 'TABLE_NOT_AVAILABLE' ? 'occupied' : 'closed') });
        return;
      }
      throw e;
    }
  }

  /* ---------- 预约信息（下单前草稿页） ---------- */
  SCREENS.booking = async function (p) {
    resetStage();
    const t = p.table || await fetchTable(p.tableId);
    p.table = t;
    await refreshUser();
    const u = app.user;
    const tplName = u.phoneAuthorized ? 'booking_info_filled' : 'booking_info';
    let rows = await getTpl(tplName);
    const ticketNo = `${todayMMDD()}-${t.code}`;
    const dep = Number(t.depositAmount);
    const mj = isMj(t);
    rows = rep(rows, {
      '1228-03': ticketNo,
      '03 号台': mj ? { t: '麻将室', x: 123 } : tableName(t),
      '3': mj ? { t: '中', mahjong: true } : ballNo(t.code),
      '脸谱斯诺克': pdfType(t),
      '¥20.00': money2(dep),
      '小林': u.nickname || '小林',
      '尾号8629': `尾号 ${u.phoneLast4 || '0000'}`
    });
    // 微信名一行用输入框代替静态文字
    rows = drop(rows, (r) => (r.t === '请输入微信名') || (r.y > 378 && r.y < 402 && r.x < 75));

    const hits = [HIT_BACK(() => back('detail'))];
    if (u.phoneAuthorized) {
      hits.push({ x: 36, y: 444, w: 330, h: 46, onTap: () => toast('已授权微信手机号 尾号' + (u.phoneLast4 || '')) });
    } else {
      hits.push({ x: 36, y: 444, w: 330, h: 46, onTap: () => go('authSheet', {}) });
    }
    hits.push({ x: 24, y: 698, w: 342, h: 58, onTap: () => go('rule', { tableId: t.code, table: t, from: 'booking' }) });

    await paint(tplName, rows, {
      hits,
      extra: (el) => {
        const inp = document.createElement('input');
        inp.className = 'nameInput'; inp.maxLength = 20; inp.placeholder = '请输入微信名';
        inp.style.left = '46px'; inp.style.top = '368px'; inp.style.width = '302px';
        inp.value = u.nickname || '';
        inp.addEventListener('change', async () => {
          const v = inp.value.trim();
          if (!v) { inp.value = u.nickname || ''; toast('微信名不能为空'); return; }
          if (v === u.nickname) return;
          try {
            const r = await api('PATCH', '/customer/me', { nickname: v });
            if (r && r.user) { app.user = r.user; u.nickname = r.user.nickname; }
            toast('微信名已保存');
          } catch (e) { inp.value = u.nickname || ''; toast(e.message || '保存失败'); }
        });
        inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') inp.blur(); });
        el.appendChild(inp);
      }
    });
  };

  /* ---------- 授权微信手机号弹层 ---------- */
  SCREENS.authSheet = async function () {
    resetStage();
    const rows = await getTpl('auth_sheet');
    rows.forEach((r) => { if (r.t === '。') r.color = '#5b6757'; });
    const hits = [
      { x: 0, y: 60, w: 390, h: 420, onTap: () => back('booking') },
      {
        x: 24, y: 690, w: 344, h: 58, onTap: async () => {
          const r = await api('POST', '/customer/phone/authorize', { code: app.account }, { idem: true });
          syncClock(r);
          if (r && r.user) app.user = r.user;
          toast('手机号已授权');
          await back('booking');
        }
      },
      { x: 60, y: 748, w: 270, h: 44, onTap: () => back('booking') }
    ];
    await paint('auth_sheet', rows, { hits });
  };

  /* ---------- 支付演示 ---------- */
  SCREENS.pay = async function (p) {
    resetStage();
    const t = p.ticket;
    let rows = await getTpl('pay');
    const dep = Number(t.depositAmount);
    const mj = isMj(t);
    rows = rep(rows, {
      '¥20.00': money2(dep),
      '03 号台· 预约押金': mj ? { t: '麻将室 · 预约押金', x: 113 } : { t: `${t.tableCode} 号台 · 预约押金` }
    });
    const hits = [
      { x: 24, y: 550, w: 342, h: 52, onTap: () => payNow(t) },
      { x: 140, y: 622, w: 112, h: 40, onTap: () => cancelPay(t) },
      HIT_BACK(() => cancelPay(t))
    ];
    rows = rep(rows, { '到店请由吧台开台': {
      t: '支付剩余 ', _cd: { prefix: '支付剩余 ', seconds: t.payRemainingSeconds, onZero: () => goHome() }
    } });
    await paint('pay', rows, { hits });
  };
  async function payNow(t) {
    const res = await api('POST', '/dev/payments/' + encodeURIComponent(t.paymentNo) + '/simulate-success', {});
    syncClock(res);
    if (res.status === 'ACTIVE') {
      app.stack = [{ route: 'home', params: {} }];
      toast('预约成功，等待到店', 1800);
      await go('ticket', { id: res.bookingId, mode: 'mine' }, { replace: true });
    } else {
      app.stack = [{ route: 'home', params: {} }];
      await go('payFail', { ticket: res }, { replace: true });
    }
  }
  async function cancelPay(t) {
    if (t && t.paymentNo) await api('POST', '/customer/payments/' + encodeURIComponent(t.paymentNo) + '/cancel', {}, { idem: true });
    toast('已取消支付');
    await goHome();
  }

  SCREENS.payFail = async function (p) {
    resetStage();
    const t = p.ticket || {};
    let rows = await getTpl('pay_result_fail');
    rows = rep(rows, {
      '该球台已被占用': CONFLICT_HEAD[t.conflictReason] || '预约未成立',
      '已支付的押金处理结果待确认。': t.depositStateText || '押金状态待确认'
    });
    const hits = [{ x: 24, y: 672, w: 342, h: 56, onTap: () => goHome() }, HIT_BACK(() => goHome())];
    await paint('pay_result_fail', rows, { hits });
  };

  /* ---------- 票根 / 预约券 ---------- */
  function stampOf(t) {
    if (t.status === 'FULFILLED' || t.status === 'FULFILLED_LATE') return { text: '已验券', cls: 'ok' };
    if (t.status === 'CANCELLED') return t.refundStatus === 'REFUNDING' ? { text: '退款中', cls: 'grey' } : { text: '已取消', cls: 'grey' };
    if (t.status === 'TIMED_OUT') return { text: '已超时', cls: 'red' };
    if (t.status === 'PAY_CONFLICT') return { text: '未成立', cls: 'grey' };
    return null;
  }
  /** 票根/预约券通用文案替换：兼容球台与麻将室（麻将室无球号徽标，台名显示「麻将室」） */
  function ticketTextMap(t) {
    const mj = isMj(t);
    return {
      '1228-03': t.ticketNo,
      '03 号台': mj ? { t: '麻将室', x: 127 } : tableName(t),
      '3': mj ? { t: '中', mahjong: true } : ballNo(t.tableCode),
      '脸谱斯诺克': pdfType(t),
      '银腿斯诺克': pdfType(t),
      '¥20.00': money2(t.depositAmount)
    };
  }
  SCREENS.ticket = async function (p) {
    resetStage();
    const t = await api('GET', '/customer/reservations/' + encodeURIComponent(p.id)); syncClock(t);
    app.snapshot = storeSnapshot(t);
    const mode = p.mode || 'mine';
    const code = t.tableCode, dep = Number(t.depositAmount);
    const hits = [HIT_BACK(() => back('home'))];
    const extra = [];

    if (t.status === 'WAIT_PAY' || t.status === 'PAY_CLOSED') {
      // 未支付：回到预约信息或支付页
      if (t.status === 'WAIT_PAY' && t.paymentNo) return go('pay', { ticket: t }, { replace: true });
      await goHome(); return toast('支付已关闭');
    }
    if (t.status === 'PAY_CONFLICT') {
      return go('payFail', { ticket: t }, { replace: true });
    }

    if (t.status === 'ACTIVE') {
      const baseMap = ticketTextMap(t);
      if (mode === 'stub') {
        let rows = await getTpl('ticket_tocome');
        rows = drop(rows, (r) => ['报手', '机尾号', '到店请向吧台'].includes(r.t));
        rows.push({ t: '到店请向吧台报手机尾号', x: 107.5, y: 556.0, s: 15, rot: 6, color: '#596856', ls: 1.4 });
        rows = rep(rows, Object.assign({}, baseMap, {
          '小林': t.name,
          '20:03': t.arriveBy || '--:--',
          '剩余24:36': { t: '剩余', _cd: { prefix: '剩余 ', seconds: t.remainingSeconds || 0, onZero: () => refresh() } },
          '8629': { t: t.phoneLast4 || '----', ls: 27.4 },
          '验券联': { t: '验券联', ls: 2.6 }
        }));
        hits.push({ x: 286, y: 104, w: 90, h: 28, onTap: () => go('tickets') });
        await paint('ticket_tocome', rows, { hits });
      } else {
        let rows = await getTpl('my_ticket');
        rows = rep(rows, Object.assign({}, baseMap, {
          '20:03': t.arriveBy || '--:--',
          '剩余24:36': { t: '剩余', _cd: { prefix: '剩余 ', seconds: t.remainingSeconds || 0, onZero: () => refresh() } },
          '小林': t.name,
          '8629': t.phoneLast4 || '----'
        }));
        hits.push({ x: 286, y: 104, w: 90, h: 28, onTap: () => go('tickets') });
        hits.push({ x: 104, y: 742, w: 190, h: 38, onTap: () => go('cancelConfirm', { id: t.bookingId, ticket: t }) });
        await paint('my_ticket', rows, { hits });
      }
      return;
    }

    if (t.status === 'FULFILLED' || t.status === 'FULFILLED_LATE') {
      const refunding = t.refundStatus === 'REFUNDING';
      const tplName = refunding ? 'ticket_refunding' : 'ticket_checked';
      let rows = await getTpl(tplName);
      if (!refunding) rows = drop(rows, (r) => ['已', '验', '券'].includes(r.t) && r.y > 360 && r.y < 410);
      rows = rep(rows, Object.assign({}, ticketTextMap(t), {
        '19:52': t.fulfilledAtLabel || '--:--', '小林': t.name, '¥20.00': money2(dep)
      }));
      if (!refunding && t.depositState !== 'REFUNDED') {
        rows = rep(rows, { '押金已原路退回': t.depositStateText || '押金状态待确认' });
      }
      if (!refunding) extra.push({ cls: 'stamp big ok', text: '已验券', x: 281, y: 415 });
      hits.push({ x: 286, y: 104, w: 90, h: 28, onTap: () => go('tickets') });
      hits.push({ x: 120, y: 662, w: 150, h: 40, onTap: () => goHome() });
      hits.push({ x: 96, y: 736, w: 200, h: 34, onTap: () => openAppeal(t) });
      await paint(tplName, rows, { hits, extra: (el) => extra.forEach((s) => appendStamp(el, s)) });
      return;
    }

    if (t.status === 'CANCELLED') {
      let rows = await getTpl('ticket_cancelled');
      rows = drop(rows, (r) => ['已', '取', '消'].includes(r.t) && r.y > 330 && r.y < 380);
      const depText = t.refundStatus === 'REFUNDING' ? '原路退回中' : (t.depositState === 'REFUNDED' ? '已原路退回' : (t.refundStatusText || '已原路退回'));
      rows = rep(rows, Object.assign({}, ticketTextMap(t), {
        '12 月28 日': dateSpaced(t.dateLabel), '小林': t.name,
        '¥20 已原路退回': `${moneyInt(dep)} ${depText}`
      }));
      hits.push({ x: 286, y: 104, w: 90, h: 28, onTap: () => go('tickets') });
      hits.push({ x: 110, y: 704, w: 170, h: 42, onTap: () => goHome() });
      extra.push({ cls: 'stamp big grey', text: '已取消', x: 281, y: 371 });
      await paint('ticket_cancelled', rows, { hits, extra: (el) => extra.forEach((s) => appendStamp(el, s)) });
      return;
    }

    if (t.status === 'TIMED_OUT') {
      let rows = await getTpl('ticket_timeout');
      rows = drop(rows, (r) => ['已', '超', '时'].includes(r.t) && r.y > 330 && r.y < 380);
      const depText = t.depositState === 'REFUNDED' ? '已原路退回' : (t.depositState === 'REFUNDING' ? '原路退回中' : '已扣除');
      rows = rep(rows, Object.assign({}, ticketTextMap(t), {
        '12 月28 日': dateSpaced(t.dateLabel), '小林': t.name,
        '¥20 已扣除': `${moneyInt(dep)} ${depText}`
      }));
      if (t.appeal && t.appeal.status === 'PENDING') rows = rep(rows, { '申请押金申诉': '申诉处理中' });
      else if (t.appeal && t.appeal.status === 'ACCEPTED') rows = rep(rows, { '申请押金申诉': '申诉已通过' });
      else if (t.appeal && t.appeal.status === 'REJECTED') rows = rep(rows, { '申请押金申诉': '申诉未通过' });
      else if (!t.canAppeal) rows = drop(rows, (r) => r.t === '申请押金申诉');
      hits.push({ x: 286, y: 104, w: 90, h: 28, onTap: () => go('tickets') });
      hits.push({ x: 100, y: 704, w: 190, h: 42, onTap: () => openAppeal(t) });
      if (t.depositState === 'REFUNDED') extra.push({ cls: 'stamp big grey', text: '已超时', x: 281, y: 371 });
      else extra.push({ cls: 'stamp big red', text: '已超时', x: 281, y: 371 });
      await paint('ticket_timeout', rows, { hits, extra: (el) => extra.forEach((s) => appendStamp(el, s)) });
      return;
    }
    // 其他未知状态兜底
    await goHome(); toast('订单状态已变化，请刷新');
  };
  function appendStamp(el, s) {
    const d = document.createElement('div');
    d.className = s.cls; d.textContent = s.text;
    d.style.left = s.x + 'px'; d.style.top = s.y + 'px';
    el.appendChild(d);
  }
  function openAppeal(t) {
    if (t.canAppeal) return go('appealChoose', { id: t.bookingId, ticket: t });
    if (t.appeal) return toast(t.appeal.statusText || '已提交申诉');
    return toast('该预约已超过申诉期，无法提交申诉');
  }

  /* ---------- 取消确认 & 取消结果 ---------- */
  SCREENS.cancelConfirm = async function (p) {
    resetStage();
    const t = p.ticket || await api('GET', '/customer/reservations/' + encodeURIComponent(p.id));
    const dep = moneyInt(t.depositAmount);
    let rows = await getTpl('cancel_confirm');
    rows = rep(rows, {
      '确认取消03 号台预约？': `确认取消${tableName(t)}预约？`,
      '球台将立即释放，¥20 押金原路退回。': `${isMj(t) ? '麻将室' : '球台'}将立即释放，${dep} 押金原路退回。`
    });
    const hits = [
      { x: 8, y: 44, w: 46, h: 44, onTap: () => back('home') },
      { x: 40, y: 420, w: 310, h: 62, onTap: () => back('home') },      // 保留预约
      {
        x: 50, y: 490, w: 290, h: 52, onTap: async () => {                // 确认取消并退款
          const r = await api('POST', '/customer/reservations/' + encodeURIComponent(t.bookingId) + '/cancel', {}, { idem: true });
          syncClock(r);
          app.stack = [{ route: 'home', params: {} }];
          await go('cancelResult', { ticket: r }, { replace: true });
        }
      }
    ];
    await paint('cancel_confirm', rows, { hits });
  };

  SCREENS.cancelResult = async function (p) {
    resetStage();
    const t = p.ticket || {};
    let rows = await getTpl('cancel_result');
    const dep = moneyInt(t.depositAmount);
    rows = rep(rows, { '球台已释放，手机尾号已失效。': isMj(t) ? '麻将室已释放，手机尾号已失效。' : '球台已释放，手机尾号已失效。', '¥20 押金将原路退回。': `${dep} 押金将原路退回。` });
    const hits = [{ x: 24, y: 672, w: 342, h: 56, onTap: () => goHome() }, HIT_BACK(() => goHome())];
    await paint('cancel_result', rows, { hits });
  };

  /* ---------- 我的（底部 tab） ---------- */
  SCREENS.mytab = async function () {
    resetStage();
    const home = await api('GET', '/customer/home'); syncClock(home); app.home = home;
    const act = await api('GET', '/customer/reservations/active'); syncClock(act);
    const a = act.booking;
    const hits = [];
    if (a) {
      let rows = await getTpl('my_active');
      const mj = isMj(a);
      rows = rep(rows, {
        '小林': app.user.nickname || '小林',
        '03 号台': mj ? { t: '麻将室', x: 122 } : tableName(a),
        '3': mj ? { t: '中', mahjong: true } : ballNo(a.tableCode),
        '斯诺克': shortKind(a),
        '剩余 24:36': { t: '剩余', _cd: { prefix: '剩余 ', seconds: a.payRemainingSeconds ?? a.remainingSeconds ?? 0, onZero: () => refresh() } },
        '查看预约券': a.status === 'WAIT_PAY' ? '继续支付' : '查看预约券',
        '20:03 前到店': a.status === 'WAIT_PAY' ? '请尽快支付' : a.arriveBy + ' 前到店'
      });
      hits.push({ x: 30, y: 232, w: 336, h: 78, onTap: () => go('ticket', { id: a.bookingId, mode: 'mine' }) });
      hits.push({ x: 30, y: 360, w: 336, h: 54, onTap: () => go('tickets') });         // 预约记录
      hits.push({ x: 30, y: 430, w: 336, h: 54, onTap: () => go('notice') });          // 预约须知
      hits.push({ x: 30, y: 500, w: 336, h: 56, onTap: () => go('contact') });         // 联系门店
      hits.push({ x: 298, y: 692, w: 70, h: 70, onTap: () => go('contact') });         // 电话按钮
      hits.push({ x: 56, y: 752, w: 94, h: 66, onTap: () => goHome() });               // 首页
      hits.push({ x: 150, y: 752, w: 184, h: 66, onTap: () => refresh() });            // 我的
      await paint('my_active', rows, { hits, tab: 'my' });
    } else {
      let rows = await getTpl('my_empty');
      rows = rep(rows, { '小林': app.user.nickname || '小林' });
      hits.push({ x: 30, y: 232, w: 336, h: 78, onTap: () => go('map') });             // 去选台
      hits.push({ x: 30, y: 360, w: 336, h: 54, onTap: () => go('tickets') });
      hits.push({ x: 30, y: 430, w: 336, h: 54, onTap: () => go('notice') });
      hits.push({ x: 30, y: 500, w: 336, h: 56, onTap: () => go('contact') });
      hits.push({ x: 298, y: 692, w: 70, h: 70, onTap: () => go('contact') });
      hits.push({ x: 56, y: 752, w: 94, h: 66, onTap: () => goHome() });               // 首页
      hits.push({ x: 150, y: 752, w: 184, h: 66, onTap: () => refresh() });            // 我的
      await paint('my_empty', rows, { hits, tab: 'my' });
    }
  };

  /* ---------- 我的预约（独立页） ---------- */
  SCREENS.myres = async function () {
    resetStage();
    const act = await api('GET', '/customer/reservations/active'); syncClock(act);
    if (act.booking) return go('ticket', { id: act.booking.bookingId, mode: 'mine' }, { replace: true });
    const rows = await getTpl('myres_none');
    const hits = [
      HIT_BACK(() => back('home')),
      { x: 120, y: 672, w: 170, h: 44, onTap: () => go('map') },      // 去选台
      { x: 120, y: 742, w: 170, h: 36, onTap: () => goHome() }         // 返回首页
    ];
    await paint('myres_none', rows, { hits });
  };

  /* ---------- 我的票根（列表） ---------- */
  function cardMeta(t) {
    if (t.status === 'WAIT_PAY') return '待支付';
    if (t.status === 'PAY_CLOSED') return '支付已关闭';
    return t.depositStateText || t.refundStatusText || t.statusText;
  }
  function cardSvg() {
    const W = 343, H = 135, R = 22, Rb = 13, base = H - 6.5, tw = 23, dep = 6.5;
    let d = `M ${R} 0 H ${W - R} Q ${W} 0 ${W} ${R} V ${base - Rb} Q ${W} ${base} ${W - Rb} ${base}`;
    let x = W - Rb;
    while (x - tw >= Rb) { d += ` L ${(x - tw / 2).toFixed(1)} ${H} L ${x - tw} ${base.toFixed(1)}`; x -= tw; }
    d += ` H ${Rb} Q 0 ${base} 0 ${base - Rb} V ${R} Q 0 0 ${R} 0 Z`;
    return `<svg class="cardBg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="cardGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffef8"/><stop offset="1" stop-color="#fcf3dc"/></linearGradient></defs><path d="${d}" fill="url(#cardGrad)"/></svg>`;
  }
  function buildCard(t, top) {
    const c = document.createElement('div');
    c.className = 'tcard';
    c.style.top = top + 'px'; c.style.left = '23px';
    let html = cardSvg() + `<div class="tc-code">${esc(isMj(t) ? '麻将室' : (t.tableCode + ' 号台'))}</div><div class="tc-type">${esc(pdfType(t))}</div>`;
    if (t.status === 'ACTIVE') {
      html += `<div class="tc-status-text">待到店</div>`;
    } else {
      const s = stampOf(t);
      if (s) html += `<div class="stamp sm ${s.cls}" style="left:292px;top:70px">${s.text}</div>`;
    }
    const meta = t.status === 'ACTIVE' ? `${t.arriveBy || '--:--'} 前到店` : cardMeta(t);
    html += `<div class="tc-date">${esc(dateSpaced(t.dateLabel))}</div><div class="tc-dot">·</div><div class="tc-meta">${esc(meta)}</div><div class="divider"></div>`;
    c.innerHTML = html;
    return c;
  }
  SCREENS.tickets = async function () {
    resetStage();
    const page = app.params.page || 1;
    const d = await api('GET', '/customer/reservations?tab=ALL&size=4&page=' + page); syncClock(d);
    const rows = await getTpl('tickets_list');
    const items = d.items;
    const hits = [HIT_BACK(() => back('mytab'))];
    function pageButton(n, title, x) {
      rows.push({ t: title, x, y: 792, s: 15, rot: 0, color: '#19352b' });
      hits.push({ x: x - 16, y: 780, w: 88, h: 48, onTap: () => go('tickets', { page: n }, { replace: true }) });
    }
    if (page > 1) pageButton(page - 1, '上一页', 60);
    if (page * 4 < d.total) pageButton(page + 1, '下一页', 270);
    items.forEach((t, i) => {
      const top = 177 + 153 * i;
      hits.push({ x: 23, y: top, w: 343, h: t.status === 'ACTIVE' ? 128 : 132, round: true, onTap: () => go('ticket', { id: t.bookingId, mode: t.status === 'ACTIVE' ? 'stub' : 'mine' }) });
    });
    await paint('tickets_list', rows, {
      hits,
      extra: (el) => {
        if (!items.length) {
          const d2 = document.createElement('div');
          d2.className = 't'; d2.textContent = '暂无票根'; d2.style.left = '155px'; d2.style.top = '400px'; d2.style.fontSize = '16px'; d2.style.color = '#cfe3d6';
          el.appendChild(d2);
        }
        items.forEach((t, i) => el.appendChild(buildCard(t, 177 + 153 * i)));
      }
    });
  };

  /* ---------- 押金申诉 ---------- */
  SCREENS.appealChoose = async function (p) {
    resetStage();
    let t = p.ticket;
    if (!t || !t.appealReasons) t = await api('GET', '/customer/reservations/' + encodeURIComponent(p.id));
    const rows = await getTpl('appeal_choose');
    const submit = async (reason) => {
      if (!t.appealReasons || !t.appealReasons.includes(reason)) { toast('该预约暂不支持此申诉原因'); return; }
      const r = await api('POST', '/customer/reservations/' + encodeURIComponent(p.id) + '/appeals', { reason }, { idem: true });
      syncClock(r);
      app.stack = [{ route: 'home', params: {} }];
      await go('appealDone', { appeal: r, bookingId: p.id }, { replace: true });
    };
    const hits = [
      HIT_BACK(() => back('ticket')),
      { x: 30, y: 382, w: 330, h: 54, onTap: () => submit('OVERDUE_DISPUTE') },
      { x: 30, y: 446, w: 330, h: 54, onTap: () => submit('REFUND_NOT_RECEIVED') }
    ];
    await paint('appeal_choose', rows, { hits });
  };

  SCREENS.appealDone = async function (p) {
    resetStage();
    const rows = await getTpl('appeal_done');
    const hits = [
      HIT_BACK(() => goHome()),
      { x: 110, y: 468, w: 180, h: 42, onTap: () => { if (p.bookingId) return go('ticket', { id: p.bookingId, mode: 'mine' }, { replace: true }); return go('tickets', {}, { replace: true }); } }
    ];
    await paint('appeal_done', rows, { hits });
  };

  /* ---------- 预约须知 / 联系门店 / 拦截 / 提示 ---------- */
  SCREENS.notice = async function () {
    resetStage();
    const rows = await getTpl('notice');
    const hits = [HIT_BACK(() => back('home')), { x: 24, y: 722, w: 342, h: 54, onTap: () => back('home') }];
    await paint('notice', rows, { hits });
  };
  SCREENS.contact = async function () {
    resetStage();
    const rows = await getTpl('contact');
    const hits = [HIT_BACK(() => back('mytab')), { x: 24, y: 672, w: 342, h: 56, onTap: () => go('mytab', {}, { replace: true }) }];
    await paint('contact', rows, { hits });
  };
  SCREENS.blocked = async function () {
    resetStage();
    const rows = await getTpl('blocked');
    const hits = [HIT_BACK(() => back('map')), { x: 24, y: 672, w: 342, h: 56, onTap: () => go('map', {}, { replace: true }) }];
    await paint('blocked', rows, { hits });
  };
  SCREENS.tip = async function (p) {
    resetStage();
    const name = p.kind === 'paused' ? 'tip_paused' : 'tip_occupied';
    const rows = await getTpl(name);
    if (p.kind === 'closed') rep(rows, {
      '这张球台已被占用': '当前暂不可预约',
      '使用中或已被预约的球台无法再预约。': '请确认门店营业及球台开放状态。'
    });
    const hits = [HIT_BACK(() => back('map')), { x: 24, y: 672, w: 342, h: 56, onTap: () => go('map', {}, { replace: true }) }];
    await paint(name, rows, { hits });
  };

  /* ------------------------------------------------------------------ 演示工具条 */
  function bindDevbar() {
    document.querySelectorAll('#devbar [data-acct]').forEach((b) => {
      b.addEventListener('click', async () => {
        if (app.busy) return;
        app.busy = true;
        try { await login(b.dataset.acct); app.stack = []; await goHome(); toast('已切换账号：' + (app.user.nickname || b.dataset.acct)); }
        catch (e) { toast(e.message || '切换失败'); }
        finally { app.busy = false; }
      });
    });
  }

  // Poll only read-only screens. Never interrupt a form, a payment or an account switch.
  function watchStore() {
    let checking = false;
    setInterval(async () => {
      const { route, params, account } = app;
      if (checking || document.hidden || app.busy || app.striking || !['ticket', 'map', 'home'].includes(route)) return;
      checking = true;
      try {
        const path = route === 'ticket' ? '/customer/reservations/' + encodeURIComponent(params.id) : '/customer/' + route;
        const data = await api('GET', path);
        if (route !== app.route || params !== app.params || account !== app.account || app.busy || app.striking) return;
        if (storeSnapshot(data) !== app.snapshot) await refresh();
      } catch (e) {
        if (route === app.route) toast(e.message || '同步失败，请刷新重试');
      } finally { checking = false; }
    }, 5000);
  }
  function storeSnapshot(data) {
    return JSON.stringify(data, (key, value) =>
      ['serverTime', 'remainingSeconds', 'remainingLabel', 'businessDateTime'].includes(key) ? undefined : value);
  }

  /* ------------------------------------------------------------------ 启动 */
  async function boot() {
    fit();
    window.addEventListener('resize', fit);
    bindDevbar();
    watchStore();
    try {
      const [tabMeta, homeFx] = await Promise.all([
        fetch('/assets/icons/tab.json' + ASSET_V).then((r) => r.json()).catch(() => null),
        fetch('/assets/sprites/home_fx.json' + ASSET_V).then((r) => r.json()).catch(() => null)
      ]);
      app.tabMeta = tabMeta; app.homeFx = homeFx;
      await login(app.account);
      await go('home', {}, { replace: true });
    } catch (e) {
      toast('加载失败：' + (e.message || '请刷新重试'));
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
