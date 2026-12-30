'use strict';
/*
 * 明日之星 · 顾客端 1:1 复刻页面
 * 视觉层：按 84 屏原型逐屏导出的底图（/assets/bg）+ 文字坐标（/assets/layout），每屏一次的模板渲染
 * 业务层：全部调用真实后端 /api/v1（登录、首页、地图、球台详情、预约、支付演示、票根、申诉、dev 拨钟）
 */
(function () {
  const API = '/api/v1';
  const ASSET_V = '?v=r8';   // 底图/布局/撕票素材版本号，改图后强制刷新缓存
  const bgEl = document.getElementById('bg');
  const textsEl = document.getElementById('texts');
  const extraEl = document.getElementById('extra');
  const hitsEl = document.getElementById('hits');
  const toastEl = document.getElementById('toast');
  const phoneEl = document.getElementById('phone');
  const wrapEl = document.getElementById('phoneWrap');
  const fxEl = document.getElementById('fx');

  const app = { route: null, params: {}, stack: [], busy: false, token: null, account: localStorage.getItem('rs_acct') || '1234', user: null, skew: 0, home: null, stageH: 844, striking: false, tearTrigger: null, tabMeta: null, homeFx: null };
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

  /* 台型 / 台名口径：麻将桌(MJ) 与球台共用同一套预约流程，展示名单独处理 */
  function isMj(t) {
    return !!t && (t.ballKind === 'MAHJONG' || t.typeCode === 'MAHJONG' || t.typeLabel === '麻将' || t.tableCode === 'MJ' || t.code === 'MJ');
  }
  function tableNameOf(code) { return code === 'MJ' ? '麻将桌' : `${code} 号台`; }
  function tableName(t) {
    if (!t) return '';
    const c = t.tableCode || t.code;
    return (isMj(t) || c === 'MJ') ? '麻将桌' : `${c} 号台`;
  }
  function isTplName(name) { return /^map_mj/.test(name || ''); }

  /* ------------------------------------------------------------------ 网络 */
  async function api(method, path, body, opts) {
    opts = opts || {};
    const headers = {};
    if (app.token) headers['authorization'] = 'Bearer ' + app.token;
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (opts.idem) headers['idempotency-key'] = uuid();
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
    app.account = code; localStorage.setItem('rs_acct', code);
    const d = await api('POST', '/auth/wx-login', { code }, { retry: true });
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
  /** 舞台高度：所有页面统一 844（选台页压缩原平面图、顶部横带放麻将桌，不再加长） */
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
    app.striking = false; app.tearTrigger = null;
    if (app._tearCleanup) { try { app._tearCleanup(); } catch (e) { /* ignore */ } app._tearCleanup = null; }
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
    el.className = 't';
    el.textContent = r.t == null ? '' : r.t;
    el.style.left = r.x + 'px';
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
    const el = document.createElement('div');
    el.className = 'hit';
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
    app.tearTrigger = null;
    if (app._tearCleanup) { try { app._tearCleanup(); } catch (e) { /* ignore */ } app._tearCleanup = null; }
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
  function pdfType(t) {
    const code = t && (t.typeCode || t.type_code);
    switch (code) {
      case 'XINGPAI_SNOKER': return '星牌斯诺克';
      case 'LIANPU_SNOKER': return '脸谱斯诺克';
      case 'JINTUI': return '金腿斯诺克';
      case 'YINTUI': return '银腿斯诺克';
      case 'PUTAI': return '普台 · 中式八球';
      case 'MAHJONG': return '麻将';
      default: break;
    }
    const label = t && t.typeLabel;
    if (label === '麻将') return '麻将';
    if (label === '金腿中式八球') return '金腿斯诺克';
    if (label === '银腿中式八球') return '银腿斯诺克';
    if (label === '普台中式八球') return '普台 · 中式八球';
    return label || '斯诺克';
  }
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

  /* ---------- 验券撕票动效 ---------- */
  const TEAR_CFG = {
    my_ticket: {
      mode: 'line', bg: '/assets/bg/my_ticket.jpg' + ASSET_V, plate: '/assets/bg/my_ticket_plate.jpg' + ASSET_V,
      x0: 27.4, x1: 362.6, yTear: 517.8, yBot: 673.6, textTop: 520,
      zone: [14, 470, 362, 212], hintY: 684.5,
      hint: '沿虚线划一下 · 模拟到店验券撕票'
    },
    ticket_tocome: {
      mode: 'quad', bg: '/assets/bg/ticket_tocome.jpg' + ASSET_V, plate: '/assets/bg/ticket_tocome_plate.jpg' + ASSET_V,
      quad: [[17.2, 521.2], [358.3, 545.6], [341.6, 702.2], [18.3, 673.6]],
      textTop: 526, zone: [6, 512, 372, 204], hintY: 722,
      hint: '按住票根划一下 · 模拟验券撕下'
    }
  };
  function hash01(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function tooth(x, amp, seed) {
    if (amp <= 0.005) return 0;
    const L = 9.8;
    const u = x / L, k = Math.floor(u), f = u - k;
    const h = hash01(k + (seed || 0) * 17), h2 = hash01(k * 1.7 + 5 + (seed || 0) * 31);
    const peak = 0.55 + 0.75 * h2, skew = 0.58 + 0.22 * h;
    const v = f < skew ? (f / skew) : (1 - (f - skew) / (1 - skew));
    return amp * peak * (k % 2 === 0 ? 1 : -0.8) * v;
  }
  function polyStr(pts) { return 'polygon(' + pts.map((p) => p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px').join(',') + ')'; }

  function setupTear(t, tplName) {
    const cfg = TEAR_CFG[tplName]; if (!cfg) return;
    const tail = t.phoneLast4 || '';
    const pre = new Image(); pre.src = cfg.plate;
    const st = { built: false, cfg, t, tplName, done: false, detaching: false, dragging: false, p: 0, side: 1, moved: 0 };

    // 提示层
    const hint = document.createElement('div'); hint.className = 'tearHint';
    hint.style.top = cfg.hintY + 'px';
    hint.innerHTML = '<b>✧</b> ' + cfg.hint + ' <b>✧</b>';
    fxEl.appendChild(hint);

    // 触摸/鼠标热区
    const z = cfg.zone;
    const catcher = document.createElement('div'); catcher.className = 'tearCatch';
    catcher.style.left = z[0] + 'px'; catcher.style.top = z[1] + 'px'; catcher.style.width = z[2] + 'px'; catcher.style.height = z[3] + 'px';
    fxEl.appendChild(catcher);

    let layer, plate, top, rest, stubLayer, stubPiece, stubSvg, stubLine, spark, movedTexts = [], digitOrig = null, split = null, restBackup = [];
    let crackX = 0;

    function phoneXY(ev) {
      const r = phoneEl.getBoundingClientRect(); const s = r.width / 390;
      return { x: (ev.clientX - r.left) / s, y: (ev.clientY - r.top) / s };
    }
    function lineY(x) {
      const edge = Math.max(0, Math.min(1, (x - cfg.x0) / 5, (cfg.x1 - x) / 5));
      return cfg.yTear + tooth(x, 3.3 * edge, 1);
    }
    function movedNode(n) { movedTexts.push(n); }

    function build() {
      if (st.built) return;
      st.built = true;
      layer = document.createElement('div'); layer.className = 'tearLayer';
      fxEl.insertBefore(layer, hint);   // 先进文档，后面对文字量尺寸(offsetWidth/Left)才准
      plate = document.createElement('div'); plate.className = 'tearPlate'; plate.style.backgroundImage = 'url(' + cfg.plate + ')';
      layer.appendChild(plate);

      // 票面文字分流：上半部→top(随撕口裁切)；票根下半部→stubPiece(随手指撕下)；票根外页脚→plate(常驻不裁)
      const yBot = cfg.mode === 'line' ? cfg.yBot : 702.2;
      const allTxt = [...textsEl.querySelectorAll('.t')];
      const yOf = (e) => parseFloat(e.style.top) + 1;
      const txtsLow = allTxt.filter((e) => yOf(e) > cfg.textTop && yOf(e) <= yBot);
      const txtsHigh = allTxt.filter((e) => yOf(e) <= cfg.textTop);
      const txtsFoot = allTxt.filter((e) => yOf(e) > yBot);
      if (cfg.mode === 'line') {
        top = document.createElement('div'); top.className = 'tearTop'; top.style.backgroundImage = 'url(' + cfg.bg + ')'; layer.appendChild(top);
        rest = document.createElement('div'); rest.className = 'tearRest'; rest.style.backgroundImage = 'url(' + cfg.bg + ')'; layer.appendChild(rest);
        txtsLow.forEach((el) => rest.appendChild(el.cloneNode(true)));   // 未撕下的下半票静态文字副本
      } else {
        top = document.createElement('div'); top.className = 'tearTop'; top.style.backgroundImage = 'url(' + cfg.bg + ')';
        top.style.clipPath = polyStr([[0, 0], [390, 0], [390, 547.9], [358.3, 545.6], [17.2, 521.2], [0, 520.0]]);
        layer.appendChild(top);
      }
      txtsHigh.forEach((el) => { top.appendChild(el); movedTexts.push(el); });
      txtsFoot.forEach((el) => { plate.appendChild(el); movedTexts.push(el); });
      stubLayer = document.createElement('div'); stubLayer.className = 'stubLayer'; layer.appendChild(stubLayer);
      stubPiece = document.createElement('div'); stubPiece.className = 'stubPiece'; stubLayer.appendChild(stubPiece);
      const bgImg = document.createElement('div'); bgImg.className = 'stubBgImg'; bgImg.style.backgroundImage = 'url(' + cfg.bg + ')'; stubPiece.appendChild(bgImg);
      stubSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); stubSvg.setAttribute('class', 'tearSvg'); stubSvg.setAttribute('viewBox', '0 0 390 844');
      stubLine = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      stubLine.setAttribute('fill', 'none'); stubLine.setAttribute('stroke', 'rgba(255,248,232,.92)'); stubLine.setAttribute('stroke-width', '1.25'); stubLine.setAttribute('stroke-linejoin', 'round');
      stubSvg.appendChild(stubLine); stubPiece.appendChild(stubSvg);
      if (cfg.mode === 'quad') stubPiece.style.clipPath = polyStr(cfg.quad);

      // 移动文字（保持绝对定位原点一致）
      txtsLow.forEach((el) => { stubPiece.appendChild(el); movedTexts.push(el); });
      // 撕掉后需要隐藏/还原的容器
      split = splitDigits(tail);
      // 火花
      spark = document.createElement('div'); spark.className = 'tearSpark'; layer.appendChild(spark);
      // 把热区提到最上（仍位于 fx 内）
      layer.appendChild(catcher);
      if (cfg.mode === 'line') updateLine(0);
    }

    function splitDigits(tailText) {
      if (!tailText) return null;
      const el = [...stubPiece.querySelectorAll('.t')].find((e) => e.textContent === tailText && parseFloat(e.style.fontSize) >= 30);
      if (!el) return null;
      const w = el.offsetWidth, h = el.offsetHeight, left = el.offsetLeft, ttop = el.offsetTop;
      const rotT = el.style.transform || 'none', rotO = el.style.transformOrigin || '0px 0px';
      const cx = w * 0.58, N = 10, pts = [];
      for (let i = 0; i <= N; i++) {
        const y = h * i / N;
        const off = (i === 0 || i === N) ? 0 : (i % 2 ? 1 : -1) * (1.7 + hash01(i * 3.1) * 3.2);
        pts.push([Math.max(0.5, Math.min(w - 0.5, cx + off)), y]);
      }
      const mk = (poly, isLeft) => {
        const wrap = document.createElement('div'); wrap.className = 'dSplit';
        wrap.style.left = left + 'px'; wrap.style.top = ttop + 'px'; wrap.style.width = w + 'px'; wrap.style.height = h + 'px';
        wrap.style.clipPath = polyStr(poly);
        wrap.style.transformOrigin = cx.toFixed(1) + 'px ' + (h / 2).toFixed(1) + 'px';
        const c = el.cloneNode(true); c.style.left = '0px'; c.style.top = '0px'; c.style.transform = rotT; c.style.transformOrigin = rotO;
        wrap.appendChild(c);
        stubPiece.insertBefore(wrap, el);
        return wrap;
      };
      const wrapL = mk([[0, 0], ...pts, [0, h]], true);
      const wrapR = mk([[w, 0], [w, h], ...pts.slice().reverse()], false);
      el.remove();
      digitOrig = el;
      crackX = left + cx;
      return { wrapL, wrapR };
    }
    function applySplit(amt) {
      if (!split) return;
      const a = Math.max(0, Math.min(1, amt));
      split.wrapL.style.transform = 'translate(' + (-2.4 * a).toFixed(2) + 'px,' + (1.2 * a).toFixed(2) + 'px) rotate(' + (-1.7 * a).toFixed(2) + 'deg)';
      split.wrapR.style.transform = 'translate(' + (2.4 * a).toFixed(2) + 'px,' + (-0.7 * a).toFixed(2) + 'px) rotate(' + (1.5 * a).toFixed(2) + 'deg)';
    }

    /* ---- 线撕模式：沿虚线左→右（或右→左）撕开 ---- */
    function topPoly(frontX, side) {
      const Y = cfg.yTear, pts = [[0, 0], [390, 0], [390, Y]];
      if (side === 1) {
        pts.push([cfg.x1, Y]);
        if (frontX > cfg.x0 + 0.2) {
          for (let x = frontX; x > cfg.x0 + 0.2; x -= 2.4) pts.push([x, lineY(x)]);
          pts.push([cfg.x0, lineY(cfg.x0)]);
        }
        pts.push([cfg.x0, Y], [0, Y]);
      } else {
        for (let x = cfg.x1; x > frontX + 0.2; x -= 2.4) pts.push([x, lineY(x)]);
        pts.push([frontX, lineY(Math.max(frontX, cfg.x0))]);
        pts.push([Math.min(frontX, cfg.x0), Y], [0, Y]);
      }
      return pts;
    }
    function stubPoly(frontX, side) {
      const pts = [];
      if (side === 1) {
        for (let x = cfg.x0; x < frontX - 0.2; x += 2.4) pts.push([x, lineY(x)]);
        pts.push([frontX, lineY(frontX)], [frontX, cfg.yBot], [cfg.x0, cfg.yBot]);
      } else {
        for (let x = cfg.x1; x > frontX + 0.2; x -= 2.4) pts.push([x, lineY(x)]);
        pts.push([frontX, lineY(frontX)], [frontX, cfg.yBot], [cfg.x1, cfg.yBot]);
      }
      return pts;
    }
    function updateLine(p) {
      if (!st.built || cfg.mode !== 'line') return;
      st.p = p;
      const side = st.side;
      const frontX = side === 1 ? cfg.x0 + (cfg.x1 - cfg.x0) * p : cfg.x1 - (cfg.x1 - cfg.x0) * p;
      const on = p > 0.002;
      top.style.clipPath = polyStr(topPoly(frontX, side));
      if (!on) {
        rest.style.display = 'block';
        rest.style.clipPath = polyStr([[cfg.x0, cfg.yTear], [cfg.x1, cfg.yTear], [cfg.x1, cfg.yBot], [cfg.x0, cfg.yBot]]);
        stubPiece.style.clipPath = polyStr([[cfg.x0, cfg.yTear], [cfg.x0, cfg.yTear], [cfg.x0, cfg.yTear]]);
        stubLine.setAttribute('points', '');
        spark.style.opacity = '0';
        stubPiece.style.transform = 'none';
      } else {
        rest.style.display = p >= 0.999 ? 'none' : 'block';
        if (p < 0.999) {
          const rx = side === 1 ? frontX : cfg.x0;
          rest.style.clipPath = polyStr([[rx, cfg.yTear], [side === 1 ? cfg.x1 : frontX, cfg.yTear], [side === 1 ? cfg.x1 : frontX, cfg.yBot], [rx, cfg.yBot]]);
        }
        stubPiece.style.clipPath = polyStr(stubPoly(frontX, side));
        // 纸纤维亮边
        const fp = [];
        if (side === 1) { for (let x = cfg.x0 + 0.5; x <= frontX; x += 2.4) fp.push(x.toFixed(1) + ',' + lineY(x).toFixed(2)); }
        else { for (let x = cfg.x1 - 0.5; x >= frontX; x -= 2.4) fp.push(x.toFixed(1) + ',' + lineY(x).toFixed(2)); }
        stubLine.setAttribute('points', fp.join(' '));
        // 撕下部分的下垂
        const droop = side === 1 ? -(1.6 + 3.4 * p) * Math.min(1, p * 6) : (1.6 + 3.4 * p) * Math.min(1, p * 6);
        stubPiece.style.transformOrigin = frontX.toFixed(1) + 'px ' + cfg.yTear + 'px';
        stubPiece.style.transform = 'rotate(' + droop.toFixed(2) + 'deg)';
        // 火花随撕口移动
        const sy = side === 1 ? lineY(Math.max(cfg.x0, frontX - 2)) : lineY(Math.min(cfg.x1, frontX + 2));
        spark.style.transform = 'translate(' + frontX.toFixed(1) + 'px,' + sy.toFixed(1) + 'px)';
        spark.style.opacity = p > 0.01 && p < 0.985 ? '0.95' : '0';
        // 数字被撕口切开
        const sp = side === 1 ? (frontX - (crackX - 5)) / 18 : ((crackX + 5) - frontX) / 18;
        applySplit(sp);
      }
    }
    function tween(from, to, ms) {
      return new Promise((res) => {
        const t0 = performance.now();
        const step = (now) => {
          const k = Math.min(1, (now - t0) / Math.max(1, ms));
          const e = k * k * (3 - 2 * k);
          updateLine(from + (to - from) * e);
          if (k < 1) requestAnimationFrame(step); else res();
        };
        requestAnimationFrame(step);
      });
    }

    /* ---- 拖拽交互 ---- */
    let startX = 0, startY = 0, lastX = 0, lastT = 0, vel = 0, span = 200, moved = false, lastP = 0;

    catcher.addEventListener('pointerdown', (ev) => {
      if (st.done || st.detaching) return;
      ev.preventDefault(); ev.stopPropagation();
      try { catcher.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      catcher.classList.add('grabbing');
      build();
      hint.style.transition = 'opacity .2s'; hint.style.opacity = '0';
      const pt = phoneXY(ev);
      st.dragging = true; moved = false; st.moved = 0;
      startX = lastX = pt.x; startY = pt.y; lastT = performance.now(); vel = 0;
      if (cfg.mode === 'line') {
        st.side = pt.x <= (cfg.x0 + cfg.x1) / 2 ? 1 : -1;
        span = Math.max(40, st.side === 1 ? (cfg.x1 - Math.max(cfg.x0, pt.x)) : (Math.min(cfg.x1, pt.x) - cfg.x0));
        // 从任意位置起手：撕口从起手处开始推进
        st.startFront = st.side === 1 ? Math.max(cfg.x0, pt.x) : Math.min(cfg.x1, pt.x);
        updateLine(0);
      }
    });
    catcher.addEventListener('pointermove', (ev) => {
      if (!st.dragging || st.detaching) return;
      const pt = phoneXY(ev);
      const now = performance.now();
      const dx = pt.x - startX, dy = pt.y - startY;
      const dt = Math.max(1, now - lastT);
      if (cfg.mode === 'line') {
        const raw = dx * st.side;
        if (Math.abs(raw) > 3 || Math.abs(dy) > 3) moved = true;
        const p = Math.max(0, Math.min(1, raw / span));
        vel = (p - st.p) / dt;
        lastP = p;
        updateLine(p);
      } else {
        const dist = Math.hypot(dx, dy);
        if (dist > 5) moved = true;
        st.moved = dist;
        st.dx = dx; st.dy = dy;
        const tilt = Math.max(-13, Math.min(13, dx * 0.055));
        stubLayer.style.transformOrigin = '190px 610px';
        stubLayer.style.transform = 'translate(' + (dx * 0.94).toFixed(1) + 'px,' + (dy * 0.5 + Math.abs(dx) * 0.06).toFixed(1) + 'px) rotate(' + tilt.toFixed(2) + 'deg)';
        applySplit(Math.min(1, dist / 46));
      }
      lastX = pt.x; lastT = now;
    });
    function endDrag(ev) {
      if (!st.dragging) return;
      st.dragging = false;
      catcher.classList.remove('grabbing');
      if (cfg.mode === 'line') {
        const p = st.p;
        if (p >= 0.52 || (p >= 0.06 && vel > 0.0016)) detachLine();
        else if (!moved && p < 0.02) {
          // 轻点票面：切到「预约票根」出示联（保持原交互）
          cleanup();
          go('ticket', { id: t.bookingId, mode: 'stub' }, { replace: true });
        } else snapBack();
      } else {
        const dist = Math.hypot(st.dx || 0, st.dy || 0);
        if (dist > 46) detachQuad();
        else if (!moved) {
          cleanup();
          go('ticket', { id: t.bookingId, mode: 'mine' }, { replace: true });
        } else restoreQuad();
      }
    }
    catcher.addEventListener('pointerup', endDrag);
    catcher.addEventListener('pointercancel', endDrag);

    function cleanup() {
      if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
      movedTexts.forEach((el) => { textsEl.appendChild(el); });
      if (digitOrig) { if (split) { split.wrapL.remove(); split.wrapR.remove(); } textsEl.appendChild(digitOrig); }
      movedTexts = []; digitOrig = null; split = null; layer = null;
      st.built = false; st.p = 0;
    }
    function restoreLine() {
      return tween(st.p, 0, 150).then(() => { cleanup(); hint.style.opacity = '1'; });
    }
    function snapBack() {
      return tween(st.p, 0, 170).then(() => { cleanup(); hint.style.opacity = '1'; });
    }
    function restoreQuad() {
      if (!st.built) return;
      const from = stubLayer.style.transform || 'none';
      const an = stubLayer.animate([{ transform: from }, { transform: 'translate(0px,0px) rotate(0deg)' }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
      an.finished.then(() => { cleanup(); hint.style.opacity = '1'; }).catch(() => {});
    }
    async function doVerify() {
      try {
        const r = await api('POST', '/dev/staff/verify', { tail: t.phoneLast4, tableCode: t.tableCode });
        syncClock(r); return true;
      } catch (e) { toast((e && e.message) || '验券失败'); return false; }
    }
    async function afterTorn() {
      const ok = await doVerify();
      if (!ok) { cleanup(); hint.style.opacity = '1'; return; }
      app.tearTrigger = null;
      await go('ticket', { id: t.bookingId, mode: 'mine' }, { replace: true });
    }
    async function detachLine() {
      if (st.detaching || st.done) return; st.detaching = true;
      await tween(st.p, 1, 110);
      st.done = true;
      if (split) applySplit(1);
      spark.style.opacity = '0';
      const side = st.side;
      const sign = side === 1 ? 1 : -1;
      const pend = afterTorn();
      stubLayer.style.transformOrigin = '195px 600px';
      const fly = stubLayer.animate([
        { transform: 'translate(0px, 0px) rotate(0deg)', opacity: 1 },
        { transform: 'translate(' + (sign * 22) + 'px, 46px) rotate(' + (sign * 9) + 'deg)', opacity: 1, offset: 0.4 },
        { transform: 'translate(' + (sign * 52) + 'px, 178px) rotate(' + (sign * 21) + 'deg)', opacity: 0, offset: 1 }
      ], { duration: 520, easing: 'cubic-bezier(.36,.02,.72,.5)', fill: 'forwards' });
      await fly.finished.catch(() => {});
      await pend;
      void sign;
    }
    async function detachQuad() {
      if (st.detaching || st.done) return; st.detaching = true; st.done = true;
      const dx = st.dx || 0, dy = st.dy || 0, sign = dx >= 0 ? 1 : -1;
      applySplit(1);
      const pend = afterTorn();
      const from = stubLayer.style.transform || 'translate(0px,0px) rotate(0deg)';
      const fly = stubLayer.animate([
        { transform: from, opacity: 1 },
        { transform: 'translate(' + (dx + sign * 34) + 'px,' + (dy + 70) + 'px) rotate(' + (sign * 14) + 'deg)', opacity: 1, offset: 0.45 },
        { transform: 'translate(' + (dx + sign * 70) + 'px,' + (dy + 240) + 'px) rotate(' + (sign * 26) + 'deg)', opacity: 0, offset: 1 }
      ], { duration: 540, easing: 'cubic-bezier(.38,0,.74,.5)', fill: 'forwards' });
      await fly.finished.catch(() => {});
      await pend;
    }

    app.tearTrigger = () => {
      if (st.done || st.detaching) return;
      hint.style.opacity = '0';
      build();
      if (!st.built) return;
      if (cfg.mode === 'line') {
        st.side = 1; span = cfg.x1 - cfg.x0; updateLine(0);
        detachLine();
      } else detachQuad();
    };
    app._tearCleanup = () => { try { if (layer && layer.parentNode) layer.parentNode.removeChild(layer); } catch (e) { /* ignore */ } };
  }

  /* ================================================================== 屏幕实现 */
  const SCREENS = {};

  /* ---------- 首页 ---------- */
  SCREENS.home = async function () {
    resetStage();
    const d = await api('GET', '/customer/home'); syncClock(d); app.home = d;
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
  const MJ_TILE = { cx: 78, name: { x: 57.4, y: 278.5, s: 13.5 }, stateY: 293.0, stateS: 11.5, hit: [44, 224, 68, 84] };

  function centeredX(cx, text, s, ls) { const w = String(text).length * s + (String(text).length - 1) * (ls || 0); return Math.round((cx - w / 2) * 10) / 10; }

  SCREENS.map = async function () {
    resetStage();
    const d = await api('GET', '/customer/map'); syncClock(d);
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
      if (t === '2 张可订') return banner ? null : Object.assign(r, { t: freeCount + ' 张可订' });
      if (/^已为你保留/.test(t)) return Object.assign(r, { t: '已为你保留' + tableNameOf(myCode) });
      if (t === '剩余24:36') return Object.assign(r, { t: '剩余', _cd: { prefix: '剩余 ', seconds: mine ? mine.remainingSeconds : 0, onZero: () => refresh() } });
      if (banner && r.y >= 740 && (t === '03 号台' || t === '06 号台' || t === '麻将桌')) return Object.assign(r, { t: tableNameOf(myCode) });
      if (banner && r.y >= 740 && (t === '脸谱斯诺克' || t === '银腿斯诺克' || t === '麻将')) return Object.assign(r, { t: pdfType(mine) });
      return r;
    }).filter(Boolean);
    const hits = [HIT_BACK(() => go('home', {}, { replace: true }))];
    for (const t of d.tables) {
      const st = t.state;
      const stText = STATE_TEXT[st] || st;
      const stColor = STATE_COLOR[st] || STATE_COLOR.CLOSED;
      if (t.code === 'MJ') {
        rows.push({ t: '麻将桌', x: MJ_TILE.name.x, y: MJ_TILE.name.y, s: MJ_TILE.name.s, rot: 0, color: '#fff6e2', ls: 0.4 });
        rows.push({ t: stText, x: centeredX(MJ_TILE.cx, stText, MJ_TILE.stateS, 0.3), y: MJ_TILE.stateY, s: MJ_TILE.stateS, rot: 0, color: stColor, ls: 0.3, bold: st === 'FREE' });
        const h = MJ_TILE.hit;
        hits.push({ x: h[0], y: h[1], w: h[2], h: h[3], onTap: () => go('detail', { tableId: t.code }) });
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
    await paint(tplName, rows, { hits });
  };

  /* ---------- 球台详情 ---------- */
  async function fetchTable(id) { const d = await api('GET', '/customer/tables/' + encodeURIComponent(id)); syncClock(d); return d; }

  SCREENS.detail = async function (p) {
    resetStage();
    const t = p.table || await fetchTable(p.tableId);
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
      '麻将桌': '麻将桌', '麻将': pdfType(t),
      '脸谱斯诺克': pdfType(t), '星牌斯诺克': pdfType(t), '银腿斯诺克': pdfType(t), '金腿斯诺克': pdfType(t),
      '中式八球': pdfType(t), '普台· 中式八球': pdfType(t),
      '可预约': STATE_TEXT[t.state] || '可预约', '已占用': STATE_TEXT[t.state] || '已占用', '已预约': STATE_TEXT[t.state] || '已预约', '暂停预约': STATE_TEXT[t.state] || '暂停预约',
      '小林': t.reserverName || '小林', '阿远': t.reserverName || '阿远',
      '¥20': moneyInt(t.depositAmount)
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
      hits.push({ x: 96, y: 616, w: 198, h: 86, onTap: () => go('tip', { kind: 'occupied' }) });
    } else if (t.state === 'PAUSED') {
      hits.push({ x: 90, y: 616, w: 210, h: 86, onTap: () => go('tip', { kind: 'paused' }) });
    } else if (t.state === 'RESERVED') {
      hits.push({ x: 120, y: 640, w: 150, h: 110, onTap: () => toast(isMj(t) ? '这张麻将桌已被其他顾客预约' : '这张球台已被其他顾客预约') });
    }
    await paint(tplName, rows, { hits });
  };

  /* ---------- 规则确认弹层 ---------- */
  SCREENS.rule = async function (p) {
    resetStage();
    const t = p.table || await fetchTable(p.tableId);
    p.table = t;
    let checked = p.checked !== false;
    const paintRule = async () => {
      const code = t.code;
      const tplName = code === '06' ? 'rule_sheet_06' : 'rule_sheet';
      let rows = await getTpl(tplName);
      const dep = moneyInt(t.depositAmount);
      rows = rep(rows, {
        '03 号台': tableName(t), '06 号台': tableName(t),
        '脸谱斯诺克': pdfType(t), '银腿斯诺克': pdfType(t),
        '押金¥20': `押金${dep}`,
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
      const t = await api('POST', '/customer/reservations', { tableId: table.code, name: app.user.nickname }, { idem: true });
      syncClock(t);
      app.stack = [];
      await go('pay', { ticket: t }, { replace: true });
    } catch (e) {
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
      '03 号台': mj ? { t: '麻将桌', x: 123 } : tableName(t),
      '3': mj ? null : ballNo(t.code),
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
          const r = await api('POST', '/customer/phone/authorize', { code: '13800008629' }, { idem: true });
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
      '03 号台· 预约押金': mj ? { t: '麻将桌 · 预约押金', x: 113 } : { t: `${t.tableCode} 号台 · 预约押金` }
    });
    const hits = [
      { x: 24, y: 550, w: 342, h: 52, onTap: () => payNow(t) },
      { x: 140, y: 622, w: 112, h: 40, onTap: () => cancelPay(t) },
      { x: 70, y: 732, w: 250, h: 38, onTap: () => conflictPay(t) },
      HIT_BACK(() => cancelPay(t))
    ];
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
  async function conflictPay(t) {
    // 演示：收银台付款前球台被现场开台占用 → 支付回调校验失败 → 押金全额原路退回
    await api('POST', '/dev/staff/sessions', { tableCode: t.tableCode });
    await payNow(t);
  }
  async function cancelPay(t) {
    if (t && t.paymentNo) { try { await api('POST', '/customer/payments/' + encodeURIComponent(t.paymentNo) + '/cancel', {}, { idem: true }); } catch (e) { /* ignore */ } }
    toast('已取消支付');
    await goHome();
  }

  SCREENS.payFail = async function (p) {
    resetStage();
    const t = p.ticket || {};
    let rows = await getTpl('pay_result_fail');
    rows = rep(rows, { '该球台已被占用': CONFLICT_HEAD[t.conflictReason] || '该球台已被占用' });
    const hits = [{ x: 24, y: 672, w: 342, h: 56, onTap: () => goHome() }, HIT_BACK(() => goHome())];
    await paint('pay_result_fail', rows, { hits });
  };

  /* ---------- 票根 / 预约券 ---------- */
  function stampOf(t) {
    if (t.status === 'FULFILLED' || t.status === 'FULFILLED_LATE') return { text: '已验券', cls: 'ok' };
    if (t.status === 'CANCELLED') return t.refundStatus === 'REFUNDING' ? { text: '退款中', cls: 'grey' } : { text: '已取消', cls: 'grey' };
    if (t.status === 'TIMED_OUT') return { text: '已超时', cls: 'red' };
    if (t.status === 'PAY_CONFLICT') return { text: '已退款', cls: 'grey' };
    return null;
  }
  /** 票根/预约券通用文案替换：兼容球台与麻将桌（麻将桌无球号徽标，台名显示「麻将桌」） */
  function ticketTextMap(t) {
    const mj = isMj(t);
    return {
      '1228-03': t.ticketNo,
      '03 号台': mj ? { t: '麻将桌', x: 127 } : tableName(t),
      '3': mj ? null : ballNo(t.tableCode),
      '脸谱斯诺克': pdfType(t),
      '银腿斯诺克': pdfType(t),
      '¥20.00': money2(t.depositAmount)
    };
  }
  SCREENS.ticket = async function (p) {
    resetStage();
    const t = await api('GET', '/customer/reservations/' + encodeURIComponent(p.id)); syncClock(t);
    const mode = p.mode || 'mine';
    const code = t.tableCode, dep = Number(t.depositAmount);
    const hits = [HIT_BACK(() => back('home'))];
    const extra = [];

    if (t.status === 'WAIT_PAY' || t.status === 'PAY_CLOSED') {
      // 未支付：回到预约信息或支付页
      if (t.status === 'WAIT_PAY' && t.paymentNo) return go('pay', { ticket: t }, { replace: true });
      return goHome();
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
        setupTear(t, 'ticket_tocome');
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
        setupTear(t, 'my_ticket');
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
    await paint('my_ticket', await getTpl('my_ticket'), { hits });
  };
  function appendStamp(el, s) {
    const d = document.createElement('div');
    d.className = s.cls; d.textContent = s.text;
    d.style.left = s.x + 'px'; d.style.top = s.y + 'px';
    el.appendChild(d);
  }
  function openAppeal(t) {
    if (t.canAppeal) return go('appealChoose', { id: t.bookingId, ticket: t });
    if (t.appeal) return go('appealDone', { appeal: t.appeal });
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
      '球台将立即释放，¥20 押金原路退回。': `${isMj(t) ? '麻将桌' : '球台'}将立即释放，${dep} 押金原路退回。`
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
    const dep = moneyInt(t.depositAmount || 20);
    rows = rep(rows, { '¥20 押金将原路退回。': `${dep} 押金将原路退回。` });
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
        '03 号台': mj ? { t: '麻将桌', x: 122 } : tableName(a),
        '3': mj ? null : ballNo(a.tableCode),
        '斯诺克': shortKind(a),
        '剩余 24:36': { t: '剩余', _cd: { prefix: '剩余 ', seconds: a.remainingSeconds || 0, onZero: () => refresh() } },
        '20:03 前到店': `${a.arriveBy || '--:--'} 前到店`
      });
      hits.push({ x: 30, y: 232, w: 336, h: 78, onTap: () => go('ticket', { id: a.bookingId, mode: 'mine' }) });
      hits.push({ x: 30, y: 348, w: 336, h: 58, onTap: () => go('tickets') });         // 预约记录
      hits.push({ x: 30, y: 412, w: 336, h: 58, onTap: () => go('notice') });          // 预约须知
      hits.push({ x: 30, y: 476, w: 336, h: 58, onTap: () => go('contact') });         // 联系门店
      hits.push({ x: 30, y: 540, w: 336, h: 48, onTap: () => go('guide') });           // 地图指引
      hits.push({ x: 14, y: 590, w: 356, h: 84, onTap: () => go('guide') });           // 门店卡片 → 地图指引
      hits.push({ x: 300, y: 608, w: 72, h: 72, onTap: () => go('contact') });         // 电话按钮
      hits.push({ x: 56, y: 752, w: 94, h: 66, onTap: () => goHome() });               // 首页
      hits.push({ x: 150, y: 752, w: 184, h: 66, onTap: () => refresh() });            // 我的
      await paint('my_active', rows, { hits, tab: 'my' });
    } else {
      let rows = await getTpl('my_empty');
      rows = rep(rows, { '小林': app.user.nickname || '小林' });
      hits.push({ x: 30, y: 232, w: 336, h: 78, onTap: () => go('map') });             // 去选台
      hits.push({ x: 30, y: 348, w: 336, h: 58, onTap: () => go('tickets') });         // 预约记录
      hits.push({ x: 30, y: 412, w: 336, h: 58, onTap: () => go('notice') });          // 预约须知
      hits.push({ x: 30, y: 476, w: 336, h: 58, onTap: () => go('contact') });         // 联系门店
      hits.push({ x: 30, y: 540, w: 336, h: 48, onTap: () => go('guide') });           // 地图指引
      hits.push({ x: 14, y: 590, w: 356, h: 84, onTap: () => go('guide') });           // 门店卡片 → 地图指引
      hits.push({ x: 300, y: 608, w: 72, h: 72, onTap: () => go('contact') });         // 电话按钮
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
    if (t.status === 'FULFILLED' || t.status === 'FULFILLED_LATE' || t.status === 'CANCELLED') return t.refundStatus === 'REFUNDING' ? '押金退回中' : '押金已退回';
    if (t.status === 'TIMED_OUT') return t.depositState === 'REFUNDED' ? '押金已退回' : (t.depositState === 'REFUNDING' ? '押金退回中' : '押金已扣除');
    if (t.status === 'PAY_CONFLICT') return '押金已退回';
    return '';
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
    let html = cardSvg() + `<div class="tc-code">${esc(isMj(t) ? '麻将桌' : (t.tableCode + ' 号台'))}</div><div class="tc-type">${esc(pdfType(t))}</div>`;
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
    const d = await api('GET', '/customer/reservations?tab=ALL&size=20'); syncClock(d);
    const rows = await getTpl('tickets_list');
    const items = d.items.slice(0, 4);
    const hits = [HIT_BACK(() => back('mytab'))];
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

  /* ---------- 地图指引（前端静态门店位置 + 一键唤起地图 App 导航） ---------- */
  const STORE = {
    name: '明日之星台球厅',
    addr: '高新区星湖街 88 号 3 层',
    addrHint: '体育中心站 B 口步行 300 米',
    lng: 104.065920, lat: 30.572260,      // GCJ-02 示意坐标（前端静态演示）
    phone: '028-8888 0000', phoneRaw: '02888880000',
    dist: '1.2 公里', drive: '5 分钟', walk: '16 分钟'
  };
  function navUrls() {
    const { name, addr, lng, lat } = STORE;
    const q = encodeURIComponent;
    return {
      amap: 'https://uri.amap.com/marker?position=' + lng + ',' + lat + '&name=' + q(name) + '&src=web&coordinate=gaode&callnative=1',
      baidu: 'https://api.map.baidu.com/marker?location=' + lat + ',' + lng + '&title=' + q(name) + '&content=' + q(addr) + '&output=html&coord_type=gcj02&src=webapp',
      qq: 'https://apis.map.qq.com/uri/v1/marker?marker=coord:' + lat + ',' + lng + ';title:' + q(name) + ';addr:' + q(addr) + '&referer=mydemo'
    };
  }
  function fallbackCopy(txt, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = txt; ta.style.position = 'fixed'; ta.style.left = '-999px'; ta.style.opacity = '0';
      phoneEl.appendChild(ta); ta.select(); document.execCommand('copy'); phoneEl.removeChild(ta); done();
    } catch (e) { toast('复制失败，请手动长按地址'); }
  }
  function copyText(txt, okMsg) {
    const done = () => toast(okMsg || '已复制');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(txt).then(done, () => fallbackCopy(txt, done));
    } else fallbackCopy(txt, done);
  }
  function guideMarkup() {
    const u = navUrls();
    return [
      '<div class="gd">',
      '  <div class="gdMap">',
      '    <svg class="gdSvg" viewBox="0 0 350 282" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" aria-label="到店路线示意图">',
      '      <defs>',
      '        <linearGradient id="gdBase" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f0f4e9"/><stop offset="1" stop-color="#e2ecda"/></linearGradient>',
      '        <filter id="gdPinSh" x="-60%" y="-40%" width="220%" height="200%"><feDropShadow dx="0" dy="3" stdDeviation="2.6" flood-color="#0b2f22" flood-opacity=".3"/></filter>',
      '        <filter id="gdBubSh" x="-30%" y="-30%" width="160%" height="180%"><feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#12372d" flood-opacity=".22"/></filter>',
      '      </defs>',
      '      <rect width="350" height="282" fill="url(#gdBase)"/>',
      // 街区
      '      <g fill="#e5ebd9" stroke="#d9e2cb" stroke-width="1">',
      '        <rect x="10" y="10" width="70" height="60" rx="10"/><rect x="10" y="100" width="70" height="76" rx="10"/><rect x="10" y="202" width="70" height="70" rx="10"/>',
      '        <rect x="112" y="100" width="86" height="76" rx="10"/><rect x="112" y="202" width="86" height="70" rx="10"/>',
      '        <rect x="228" y="100" width="112" height="76" rx="10"/><rect x="228" y="202" width="112" height="70" rx="10"/>',
      '      </g>',
      // 建筑轮廓
      '      <g fill="#d8e1c9" stroke="#ccd7bc" stroke-width="1">',
      '        <rect x="20" y="22" width="24" height="16" rx="3"/><rect x="50" y="26" width="20" height="28" rx="3"/><rect x="22" y="44" width="44" height="18" rx="3"/>',
      '        <rect x="22" y="112" width="20" height="30" rx="3"/><rect x="48" y="112" width="22" height="18" rx="3"/><rect x="48" y="136" width="22" height="30" rx="3"/><rect x="22" y="148" width="20" height="18" rx="3"/>',
      '        <rect x="124" y="112" width="26" height="18" rx="3"/><rect x="156" y="112" width="30" height="26" rx="3"/><rect x="124" y="138" width="26" height="28" rx="3"/><rect x="156" y="146" width="30" height="20" rx="3"/>',
      '        <rect x="22" y="214" width="22" height="20" rx="3"/><rect x="50" y="214" width="20" height="32" rx="3"/><rect x="22" y="240" width="48" height="20" rx="3"/>',
      '        <rect x="124" y="214" width="28" height="22" rx="3"/><rect x="158" y="214" width="28" height="14" rx="3"/><rect x="158" y="234" width="28" height="26" rx="3"/><rect x="124" y="242" width="28" height="18" rx="3"/>',
      '        <rect x="240" y="214" width="38" height="22" rx="3"/><rect x="286" y="214" width="42" height="16" rx="3"/><rect x="286" y="236" width="42" height="24" rx="3"/><rect x="240" y="242" width="38" height="18" rx="3"/>',
      '      </g>',
      // 公园
      '      <rect x="112" y="10" width="86" height="60" rx="10" fill="#c9e6bf" stroke="#b5dba9"/>',
      '      <g fill="#a9d69f"><circle cx="130" cy="30" r="8"/><circle cx="147" cy="24" r="10"/><circle cx="165" cy="33" r="8"/><circle cx="181" cy="25" r="7"/><circle cx="140" cy="45" r="7"/><circle cx="160" cy="48" r="6"/><circle cx="178" cy="44" r="7"/></g>',
      '      <g fill="#8fc487" opacity=".8"><circle cx="128" cy="28" r="3.4"/><circle cx="145" cy="21" r="4"/><circle cx="163" cy="31" r="3.4"/><circle cx="179" cy="23" r="3"/></g>',
      // 湖面
      '      <rect x="228" y="10" width="112" height="60" rx="10" fill="#d2e7ef" stroke="#bfdae5"/>',
      '      <path d="M242 34 q 10 -7 20 0 t 20 0 t 20 0" fill="none" stroke="#fff" stroke-width="1.6" opacity=".55" stroke-linecap="round"/>',
      '      <path d="M256 48 q 9 -6 18 0 t 18 0" fill="none" stroke="#fff" stroke-width="1.4" opacity=".45" stroke-linecap="round"/>',
      '      <text class="gdLb gdLbB" x="298" y="60" text-anchor="middle">星湖</text>',
      // 体育中心
      '      <ellipse cx="284" cy="136" rx="37" ry="23" fill="#cfe3c3" stroke="#b4d1a4" stroke-width="1.2"/>',
      '      <ellipse cx="284" cy="136" rx="22" ry="11" fill="#e8f1df" stroke="#b9d3ab" stroke-width="1"/>',
      '      <ellipse cx="284" cy="136" rx="8" ry="4" fill="#c9e0ba"/>',
      '      <text class="gdLb gdLbG" x="284" y="171" text-anchor="middle">体育中心</text>',
      // 道路
      '      <g fill="none" stroke-linecap="round">',
      '        <path d="M-8 86 H 358" stroke="#d3dbca" stroke-width="20"/><path d="M-8 86 H 358" stroke="#ffffff" stroke-width="15"/>',
      '        <path d="M94 -8 V 290" stroke="#d3dbca" stroke-width="14"/><path d="M94 -8 V 290" stroke="#ffffff" stroke-width="9.5"/>',
      '        <path d="M212 -8 V 290" stroke="#d3dbca" stroke-width="19"/><path d="M212 -8 V 290" stroke="#ffffff" stroke-width="14"/>',
      '        <path d="M-8 190 H 358" stroke="#d3dbca" stroke-width="12"/><path d="M-8 190 H 358" stroke="#ffffff" stroke-width="8"/>',
      '      </g>',
      '      <text class="gdRd" x="268" y="89" text-anchor="middle">星湖街</text>',
      '      <text class="gdRd" x="212" y="34" transform="rotate(90 216 34)">文体路</text>',
      '      <text class="gdRd" x="34" y="193">文华里</text>',
      // 路线
      '      <path d="M 52 238 L 78 238 Q 94 238 94 224 L 94 198 Q 94 190 102 190 L 204 190 Q 212 190 212 182 L 212 156 Q 212 148 204 147 L 150 146" fill="none" stroke="#ffffff" stroke-width="9" stroke-linecap="round" opacity=".9"/>',
      '      <path id="gdRoute" class="gdRoute" d="M 52 238 L 78 238 Q 94 238 94 224 L 94 198 Q 94 190 102 190 L 204 190 Q 212 190 212 182 L 212 156 Q 212 148 204 147 L 150 146" fill="none" stroke="#0e7a52" stroke-width="4.2" stroke-linecap="round" stroke-dasharray="9 7"/>',
      '      <circle r="5" fill="#ffffff" stroke="#0e7a52" stroke-width="2.4">',
      '        <animateMotion dur="7s" repeatCount="indefinite" rotate="0" keyPoints="0;1" keyTimes="0;1" calcMode="linear"><mpath xlink:href="#gdRoute"/></animateMotion>',
      '      </circle>',
      // 我的位置
      '      <circle cx="52" cy="238" r="7" fill="#2f7df6" opacity=".35"><animate attributeName="r" values="7;24" dur="2.4s" repeatCount="indefinite"/><animate attributeName="opacity" values=".38;0" dur="2.4s" repeatCount="indefinite"/></circle>',
      '      <circle cx="52" cy="238" r="6.4" fill="#2f7df6" stroke="#ffffff" stroke-width="2.6"/>',
      '      <rect x="23" y="250" width="58" height="18" rx="9" fill="#ffffff" filter="url(#gdBubSh)"/>',
      '      <text class="gdLb gdLbBl" x="52" y="262.4" text-anchor="middle">我的位置</text>',
      // 门店气泡
      '      <g filter="url(#gdBubSh)">',
      '        <rect x="92" y="54" width="120" height="42" rx="12" fill="#ffffff"/>',
      '        <path d="M144 95 L150 103 L156 95 Z" fill="#ffffff"/>',
      '      </g>',
      '      <text class="gdBubT" x="152" y="72.5" text-anchor="middle">明日之星台球厅</text>',
      '      <text class="gdBubS" x="152" y="87.5" text-anchor="middle">距你 1.2 km · 约 5 分钟</text>',
      // 门店 pin
      '      <g filter="url(#gdPinSh)">',
      '        <path d="M150 146 C 139 133 135 126 135 120 A 15 15 0 1 1 165 120 C 165 126 161 133 150 146 Z" fill="#0d5c3f" stroke="#ffffff" stroke-width="2.6"/>',
      '      </g>',
      '      <circle cx="150" cy="120" r="7" fill="#ffffff"/>',
      '      <circle cx="150" cy="120" r="3.6" fill="#0d5c3f"/>',
      '    </svg>',
      '    <div class="gdChip">驾车 ' + esc(STORE.dist) + ' · 约 ' + esc(STORE.drive) + '</div>',
      '    <div class="gdMark">示意地图</div>',
      '  </div>',
      '  <div class="gdInfo">',
      '    <div class="gdInfoTop"><div class="gdName">' + esc(STORE.name) + '</div><div class="gdOpen"><i></i>营业中</div></div>',
      '    <div class="gdAddr">' + esc(STORE.addr) + '</div>',
      '    <div class="gdAddrSub">' + esc(STORE.addrHint) + ' · 距你 ' + esc(STORE.dist) + '</div>',
      '    <div class="gdActs">',
      '      <button type="button" class="gdAct" id="gdCopy">复制地址</button>',
      '      <a class="gdAct" href="tel:' + STORE.phoneRaw + '">电话 ' + esc(STORE.phone) + '</a>',
      '    </div>',
      '  </div>',
      '  <div class="gdNavHead"><span>一键导航到店</span><em>将打开对应地图 App / 网页</em></div>',
      '  <div class="gdNavRow">',
      '    <a class="gdNav" data-nav="amap" href="' + esc(u.amap) + '" target="_blank" rel="noopener"><i class="gdIc gdIcAmap">高</i><b>高德地图</b><small>驾车 · 公交 · 步行</small></a>',
      '    <a class="gdNav" data-nav="baidu" href="' + esc(u.baidu) + '" target="_blank" rel="noopener"><i class="gdIc gdIcBaidu">百</i><b>百度地图</b><small>驾车 · 公交 · 步行</small></a>',
      '    <a class="gdNav" data-nav="qq" href="' + esc(u.qq) + '" target="_blank" rel="noopener"><i class="gdIc gdIcQq">腾</i><b>腾讯地图</b><small>驾车 · 公交 · 步行</small></a>',
      '  </div>',
      '  <div class="gdTip">全程约 ' + esc(STORE.dist) + ' · 驾车约 ' + esc(STORE.drive) + ' · 步行约 ' + esc(STORE.walk) + '</div>',
      '</div>'
    ].join('\n');
  }
  function renderGuide(el) {
    el.innerHTML = guideMarkup();
    const btn = el.querySelector('#gdCopy');
    if (btn) btn.addEventListener('click', () => copyText(STORE.name + '（' + STORE.addr + ' ' + STORE.addrHint + '）', '地址已复制，可粘贴到地图 App 搜索'));
  }
  SCREENS.guide = async function () {
    resetStage();
    const rows = await getTpl('guide');
    const hits = [
      HIT_BACK(() => go('mytab', {}, { replace: true })),
      { x: 24, y: 672, w: 342, h: 56, onTap: () => go('mytab', {}, { replace: true }) }
    ];
    await paint('guide', rows, { hits, extra: () => renderGuide(fxEl) });   // 渲染在 #fx（z-index 20，位于 #hits 之上），保证地图/导航/复制按钮可点击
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
    const hits = [HIT_BACK(() => back('map')), { x: 24, y: 672, w: 342, h: 56, onTap: () => go('map', {}, { replace: true }) }];
    await paint(name, rows, { hits });
  };

  /* ------------------------------------------------------------------ 演示工具条 */
  async function devClock(sec) {
    try { const r = await api('POST', '/dev/clock', { advanceSeconds: sec }); syncClock(r); await refresh(); }
    catch (e) { toast(e.message || '拨钟失败'); }
  }
  async function devVerify() {
    // 若当前正停留在待验券的票根页：直接播放「手划撕票」动效并验券
    if (app.tearTrigger && app.route === 'ticket') { try { app.tearTrigger(); } catch (e) { /* ignore */ } return; }
    try {
      const d = await api('GET', '/customer/reservations?tab=ACTIVE&size=5'); syncClock(d);
      if (!d.items.length) { toast('当前没有待到店的预约'); return; }
      const it = d.items[0];
      await api('POST', '/dev/staff/verify', { tail: it.phoneLast4, tableCode: it.tableCode });
      toast('已模拟到店验券');
      await refresh();
    } catch (e) { toast(e.message || '验券失败'); }
  }
  async function devConflict() {
    // 演示：在当前账号的待支付订单上，让球台被现场开台占用
    try {
      const d = await api('GET', '/customer/reservations?tab=ALL&size=5');
      const t = d.items.find((x) => x.status === 'WAIT_PAY');
      if (!t) { toast('请先下一笔待支付订单（到支付页）再点占台演示'); return; }
      if (app.route !== 'pay') { app.stack = [{ route: 'home', params: {} }]; await go('pay', { ticket: t }, { replace: true }); return; }
      await conflictPay(app.params.ticket);
    } catch (e) { toast(e.message || '占台演示失败'); }
  }
  async function devReset() {
    try { await api('POST', '/dev/reset', {}); } catch (e) { /* ignore */ }
    await login(app.account);
    toast('演示数据已重置');
    await goHome();
  }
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
    document.getElementById('btnAdv').addEventListener('click', () => devClock(60));
    document.getElementById('btnAdv10').addEventListener('click', () => devClock(600));
    document.getElementById('btnVerify').addEventListener('click', () => devVerify());
    document.getElementById('btnConflict').addEventListener('click', () => devConflict());
    document.getElementById('btnReset').addEventListener('click', () => devReset());
  }

  /* ------------------------------------------------------------------ 启动 */
  async function boot() {
    fit();
    window.addEventListener('resize', fit);
    bindDevbar();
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
