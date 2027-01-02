/* 任務工作台：畫面與互動 */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  var WEEKDAY = ['日', '一', '二', '三', '四', '五', '六'];
  var PALETTE = ['#8A9A82', '#B5857F', '#D4A53A', '#A89276', '#6F8A6A', '#7D8FA3', '#9C7A9B'];
  var STATUS = TB.STATUSES;
  var PRIO_RANK = { '緊急': 0, '高': 1, '中': 2, '低': 3 };
  var ESG_NAME = { E: '環境', S: '社會', G: '治理' };
  var HEAVY = 7;   // 未完成任務數達到這個數字，工作量顯示「偏滿」

  var state = {
    api: null, tasks: [], loaded: false, error: '', lastSync: 0, pending: 0,
    weekOffset: 0,
    f: { q: '', assignee: '', esg: '', blocked: false, hideDone: false, focus: '' },
    collapsed: {}, editing: null, draftList: [], justDragged: false
  };

  /* ---------- 小工具 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function parse(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function today() { return TB.iso(new Date()); }
  function diffDays(a, b) { return Math.round((parse(a) - parse(b)) / 86400000); }
  function weekStart(offset) {
    var d = new Date(); d.setHours(0, 0, 0, 0);
    var dow = (d.getDay() + 6) % 7;   // 週一 = 0
    return addDays(d, -dow + offset * 7);
  }
  function md(iso) { var d = parse(iso); return (d.getMonth() + 1) + '/' + d.getDate(); }
  function mdw(iso) { return md(iso) + '（' + WEEKDAY[parse(iso).getDay()] + '）'; }
  function isDone(t) { return t.status === '已完成'; }
  function isOverdue(t) { return !isDone(t) && t.due && t.due < today(); }
  function initials(name) {
    name = String(name || '').trim();
    if (!name) return '?';
    if (/^[A-Za-z]/.test(name)) return name.slice(0, 2);
    return name.slice(0, 2);
  }
  function hash(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); }
  // 目前有任務的專案，依 PROJECT_ORDER 排序
  function projects() {
    var seen = {};
    state.tasks.forEach(function (t) { seen[t.project] = true; });
    return Object.keys(seen).sort(byProjectOrder);
  }
  // 依 config.js 的 PROJECT_ORDER 排序，沒列到的排在後面、依名稱排
  function byProjectOrder(a, b) {
    var order = (window.TASKBOARD_CONFIG || {}).PROJECT_ORDER || [];
    var ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia < 0) ia = order.length; if (ib < 0) ib = order.length;
    return ia - ib || a.localeCompare(b, 'zh-Hant');
  }
  // 專案顏色固定：config.js 列出的專案各有一色，新增別的專案也不會讓它們換色
  var COLOR_BASE = ((window.TASKBOARD_CONFIG || {}).PROJECT_ORDER || []).slice()
    .sort(function (a, b) { return a.localeCompare(b, 'zh-Hant'); });
  function projectColor(name) {
    var i = COLOR_BASE.indexOf(name);
    return PALETTE[(i < 0 ? hash(name) : i) % PALETTE.length];
  }
  function personColor(name) { return PALETTE[hash(name) % PALETTE.length]; }
  function ckDone(t) { return t.checklist.filter(function (c) { return c.done; }).length; }
  function dueLabel(t) {
    if (!t.due) return { text: '未排期', cls: 'none' };
    if (isDone(t)) return { text: md(t.due), cls: 'done' };
    var n = diffDays(t.due, today());
    if (n < 0) return { text: '逾期 ' + (-n) + ' 天', cls: 'over' };
    if (n === 0) return { text: '今天', cls: 'today' };
    if (n === 1) return { text: '明天', cls: 'soon' };
    return { text: mdw(t.due), cls: n <= 6 ? 'soon' : '' };
  }
  function byWork(a, b) {
    return (STATUS.indexOf(a.status) === 3) - (STATUS.indexOf(b.status) === 3) ||
      (a.due || '9999') .localeCompare(b.due || '9999') ||
      PRIO_RANK[a.priority] - PRIO_RANK[b.priority] || a.order - b.order;
  }

  /* ---------- 篩選 ---------- */
  function matches(t, ignoreFocus) {
    var f = state.f;
    if (f.assignee && t.assignee !== f.assignee) return false;
    if (f.esg === '-' && t.esg) return false;
    if (f.esg && f.esg !== '-' && t.esg !== f.esg) return false;
    if (f.blocked && !t.blockedReason) return false;
    if (f.hideDone && isDone(t)) return false;
    if (f.q) {
      var q = f.q.toLowerCase();
      var hay = [t.title, t.description, t.project, t.assignee, t.blockedReason]
        .concat(t.checklist.map(function (c) { return c.text; })).join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    if (!ignoreFocus && f.focus) {
      var td = today(), we = TB.iso(addDays(weekStart(0), 6));
      if (f.focus === 'overdue' && !isOverdue(t)) return false;
      if (f.focus === 'today' && (isDone(t) || t.due !== td)) return false;
      if (f.focus === 'week' && (isDone(t) || !t.due || t.due < td || t.due > we)) return false;
      if (f.focus === 'blocked' && (!t.blockedReason || isDone(t))) return false;
    }
    return true;
  }
  function visible(ignoreFocus) { return state.tasks.filter(function (t) { return matches(t, ignoreFocus); }); }

  /* ---------- 圖示 ---------- */
  function statusIcon(s) {
    var i = STATUS.indexOf(s), r = 8, c = 2 * Math.PI * r, frac = [0, 0.5, 0.75, 1][i];
    var check = i === 3 ? '<path class="ck" d="M8.2 12.2l2.6 2.6 5-5.4"/>' : '';
    return '<svg class="st-ico" viewBox="0 0 24 24" aria-hidden="true"><circle class="bg" cx="12" cy="12" r="' + r + '"/>' +
      '<circle class="fg" cx="12" cy="12" r="' + r + '" stroke-dasharray="' + (c * frac).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 12 12)"/>' + check + '</svg>';
  }

  // 線條植物：一片葉子代表一部分任務，完成的葉子會上色；全部完成會開一朵花
  function plantSVG(done, total, color, small) {
    var leaves = Math.max(3, Math.min(8, total));
    var filled = total ? Math.round(leaves * done / total) : 0;
    var h = 92, top = 16, base = 76;
    var g = '';
    for (var i = 0; i < leaves; i++) {
      var y = base - 8 - i * ((base - top - 12) / leaves);
      var right = i % 2 === 0;
      var x = 40 + Math.sin((y - top) / 18) * 2.5;
      var size = 0.95 + 0.3 * (1 - i / leaves);
      var on = i < filled;
      g += '<path class="leaf' + (on ? ' on' : '') + '" style="--d:' + (i * 70) + 'ms;' + (on ? 'fill:' + color : '') + '"' +
        ' d="M0 0 C5 -6 14 -6 19 0 C14 6 5 6 0 0 Z"' +
        ' transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') rotate(' + (right ? -32 : 212) + ') scale(' + size.toFixed(2) + ')"/>';
    }
    var flower = total && done === total
      ? '<g class="flower" transform="translate(40 ' + (top - 2) + ')">' +
        [0, 72, 144, 216, 288].map(function (a) { return '<ellipse rx="3.2" ry="5.5" cy="-5" transform="rotate(' + a + ')"/>'; }).join('') +
        '<circle r="2.6" class="core"/></g>'
      : '<circle class="bud" cx="40" cy="' + (top + 2) + '" r="2.4"/>';
    return '<svg class="plant' + (small ? ' small' : '') + '" viewBox="0 0 80 ' + h + '" aria-hidden="true">' +
      '<path class="stem" d="M40 ' + base + ' C38 60 42 40 40 ' + (top + 2) + '"/>' + g + flower +
      '<path class="pot" d="M27 ' + base + ' H53 L50 ' + (h - 2) + ' H30 Z"/></svg>';
  }

  /* ---------- 繪製 ---------- */
  function render() {
    renderToday(); renderSummary(); renderWeek(); renderFilters(); renderProjects();
    renderGarden(); renderWorkload(); renderEsg(); renderConn();
    // 植物長葉子的動畫只在第一次載入時播放，之後更新就不再重播
    if (state.loaded && !state.grown) {
      state.grown = true;
      document.body.classList.add('grow-in');
      setTimeout(function () { document.body.classList.remove('grow-in'); }, 1500);
      // 手機上本週節奏先捲到今天
      var strip = $('#weekStrip'), td = $('#weekStrip .col-today');
      if (td && window.innerWidth <= 760 && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = Math.max(0, td.offsetLeft - strip.offsetLeft - 12);
    }
  }

  function renderToday() {
    var d = new Date();
    $('#todayLabel').textContent = d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日　星期' + WEEKDAY[d.getDay()];
  }

  function renderSummary() {
    var base = visible(true), td = today(), we = TB.iso(addDays(weekStart(0), 6));
    var n = {
      overdue: base.filter(isOverdue).length,
      today: base.filter(function (t) { return !isDone(t) && t.due === td; }).length,
      week: base.filter(function (t) { return !isDone(t) && t.due && t.due >= td && t.due <= we; }).length,
      blocked: base.filter(function (t) { return t.blockedReason && !isDone(t); }).length
    };
    var tiles = [['overdue', '逾期', 'rose'], ['today', '今天到期', 'mustard'], ['week', '本週還要完成', 'sage'], ['blocked', '卡住', 'wood']];
    $('#summary').innerHTML = tiles.map(function (x) {
      var on = state.f.focus === x[0];
      return '<button type="button" class="tile ' + x[2] + (on ? ' on' : '') + '" data-focus="' + x[0] + '" aria-pressed="' + on + '">' +
        '<span class="num">' + (state.loaded ? n[x[0]] : '–') + '</span><span class="lbl">' + x[1] + '</span></button>';
    }).join('');
  }

  function chip(t) {
    var cls = 'chip p-' + PRIO_RANK[t.priority] + (isDone(t) ? ' done' : '') + (t.blockedReason ? ' blocked' : '');
    var meta = (t.blockedReason ? '<span class="c-block">卡住</span> · ' : '') + esc(t.assignee) + (t.checklist.length ? ' · ' + ckDone(t) + '/' + t.checklist.length : '');
    return '<button type="button" class="' + cls + '" data-id="' + esc(t.id) + '" data-drag="' + esc(t.id) + '" title="' + esc(t.project + '｜' + t.title) + '">' +
      '<span class="dot" style="background:' + projectColor(t.project) + '"></span>' +
      '<span class="c-title">' + esc(t.title) + '</span><span class="c-meta">' + meta + '</span></button>';
  }

  function renderWeek() {
    var ws = weekStart(state.weekOffset), td = today();
    var we = addDays(ws, 6);
    $('#weekRange').textContent = (state.weekOffset === 0 ? '本週　' : '') + md(TB.iso(ws)) + ' – ' + md(TB.iso(we));
    var list = visible(true);
    var cols = [];
    cols.push({ key: 'overdue', head: '逾期', sub: '尚未完成', items: list.filter(isOverdue), drop: false, cls: 'col-over' });
    for (var i = 0; i < 7; i++) {
      var iso = TB.iso(addDays(ws, i));
      cols.push({ key: iso, head: '週' + WEEKDAY[(i + 1) % 7], sub: md(iso), date: iso, drop: true,
        cls: (iso === td ? 'col-today' : '') + (iso < td ? ' col-past' : '') + (i >= 5 ? ' col-weekend' : ''),
        items: list.filter(function (t) { return t.due === iso && !isOverdue(t); }) });
    }
    cols.push({ key: 'none', head: '未排期', sub: '拖到這裡清除期限', date: '', drop: true, cls: 'col-none',
      items: list.filter(function (t) { return !t.due && !isDone(t); }) });

    $('#weekStrip').innerHTML = cols.map(function (c) {
      var items = c.items.slice().sort(byWork);
      return '<div class="day ' + c.cls + '"' + (c.drop ? ' data-drop="' + c.date + '"' : '') + '>' +
        '<div class="day-head"><span class="d-name">' + c.head + (c.key === td ? '<em>今天</em>' : '') + '</span>' +
        '<span class="d-sub">' + c.sub + '</span>' +
        (c.drop && c.date ? '<button type="button" class="d-add" data-add-date="' + c.date + '" aria-label="在 ' + md(c.date) + ' 新增任務">+</button>' : '') +
        '</div><div class="day-body">' +
        (items.length ? items.map(chip).join('') : '<span class="day-empty">' + (c.key === 'overdue' ? '沒有逾期 🌿' : '') + '</span>') +
        '</div></div>';
    }).join('');
  }

  function renderFilters() {
    var people = {};
    state.tasks.forEach(function (t) { people[t.assignee] = true; });
    var names = Object.keys(people).sort(function (a, b) { return a.localeCompare(b, 'zh-Hant'); });
    var sel = $('#fAssignee');
    if (state.f.assignee && names.indexOf(state.f.assignee) < 0) state.f.assignee = '';
    sel.innerHTML = '<option value="">全部負責人</option>' + names.map(function (n) {
      return '<option' + (n === state.f.assignee ? ' selected' : '') + '>' + esc(n) + '</option>';
    }).join('');
    $('#assigneeList').innerHTML = names.map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    $('#projectList').innerHTML = projects().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
    $('#fBlocked').setAttribute('aria-pressed', state.f.blocked);
    $('#fHideDone').setAttribute('aria-pressed', state.f.hideDone);
  }

  function row(t) {
    var dl = dueLabel(t), next = STATUS[(STATUS.indexOf(t.status) + 1) % 4];
    var tags = '';
    if (t.esg) tags += '<span class="tag esg-' + t.esg + '" title="永續面向：' + ESG_NAME[t.esg] + '">' + t.esg + '</span>';
    if (t.checklist.length) {
      var d = ckDone(t), pct = Math.round(d / t.checklist.length * 100);
      tags += '<span class="tag ck" title="子任務完成 ' + d + '/' + t.checklist.length + '"><i class="mini"><b style="width:' + pct + '%"></b></i>' + d + '/' + t.checklist.length + '</span>';
    }
    if (t.blockedReason) tags += '<span class="tag blocked" title="' + esc(t.blockedReason) + '">卡住：' + esc(t.blockedReason) + '</span>';
    return '<li class="row s-' + STATUS.indexOf(t.status) + (isOverdue(t) ? ' overdue' : '') + '" data-id="' + esc(t.id) + '">' +
      '<span class="grip" data-drag="' + esc(t.id) + '" title="拖到本週節奏的某一天改期限" aria-hidden="true"></span>' +
      '<button type="button" class="status-btn" data-advance="' + esc(t.id) + '" aria-label="狀態：' + t.status + '，按一下改成' + next + '" title="按一下改成「' + next + '」">' +
      statusIcon(t.status) + '<span>' + t.status + '</span></button>' +
      '<button type="button" class="r-main" data-open="' + esc(t.id) + '">' +
      '<span class="r-title">' + esc(t.title) + '</span>' + (tags ? '<span class="r-tags">' + tags + '</span>' : '') + '</button>' +
      '<span class="avatar" style="--c:' + personColor(t.assignee) + '" title="' + esc(t.assignee) + '">' + esc(initials(t.assignee)) + '</span>' +
      '<span class="prio p-' + PRIO_RANK[t.priority] + '">' + t.priority + '</span>' +
      '<span class="due ' + dl.cls + '">' + dl.text + '</span></li>';
  }

  function renderProjects() {
    var box = $('#projects');
    if (!state.loaded) {
      box.innerHTML = state.error
        ? '<div class="panel empty">讀取失敗：' + esc(state.error) + '<br><button type="button" class="btn ghost sm" id="retryBtn">再試一次</button></div>'
        : '<div class="panel skeleton"></div><div class="panel skeleton"></div>';
      return;
    }
    var list = visible(false);
    var groups = {};
    list.forEach(function (t) { (groups[t.project] = groups[t.project] || []).push(t); });
    var names = Object.keys(groups).sort(byProjectOrder);
    if (!names.length) {
      box.innerHTML = '<div class="panel empty">' + (state.tasks.length ? '沒有符合條件的任務。' : '還沒有任務，按右上角「新增任務」開始。') + '</div>';
      return;
    }
    box.innerHTML = names.map(function (p) {
      var all = state.tasks.filter(function (t) { return t.project === p; });
      var done = all.filter(isDone).length, pct = all.length ? Math.round(done / all.length * 100) : 0;
      var col = state.collapsed[p];
      return '<section class="panel proj' + (col ? ' collapsed' : '') + '" style="--pc:' + projectColor(p) + '">' +
        '<button type="button" class="proj-head" data-collapse="' + esc(p) + '" aria-expanded="' + !col + '">' +
        plantSVG(done, all.length, projectColor(p), true) +
        '<span class="p-name">' + esc(p) + '</span>' +
        '<span class="p-stat">' + done + '/' + all.length + ' 完成</span>' +
        '<span class="p-bar"><b style="width:' + pct + '%"></b></span>' +
        '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>' +
        '<ul class="rows">' + groups[p].sort(byWork).map(row).join('') + '</ul></section>';
    }).join('');
  }

  function renderGarden() {
    var names = projects();
    $('#garden').innerHTML = names.length ? names.map(function (p) {
      var all = state.tasks.filter(function (t) { return t.project === p; });
      var done = all.filter(isDone).length;
      return '<div class="plot">' + plantSVG(done, all.length, projectColor(p)) +
        '<span class="g-name">' + esc(p) + '</span><span class="g-pct">' + (all.length ? Math.round(done / all.length * 100) : 0) + '%</span></div>';
    }).join('') : '<p class="muted sm-text">新增任務後，每個專案會長出一株植物。</p>';
  }

  function renderWorkload() {
    var m = {};
    state.tasks.forEach(function (t) {
      if (isDone(t)) return;
      var x = m[t.assignee] = m[t.assignee] || { open: 0, over: 0, urgent: 0 };
      x.open++; if (isOverdue(t)) x.over++; if (PRIO_RANK[t.priority] <= 1) x.urgent++;
    });
    var names = Object.keys(m).sort(function (a, b) { return m[b].open - m[a].open; });
    var max = Math.max(HEAVY, names.length ? m[names[0]].open : 0);
    $('#workload').innerHTML = names.length ? names.map(function (n) {
      var x = m[n], heavy = x.open >= HEAVY;
      return '<button type="button" class="wl' + (state.f.assignee === n ? ' on' : '') + '" data-person="' + esc(n) + '" title="只看 ' + esc(n) + ' 的任務">' +
        '<span class="avatar" style="--c:' + personColor(n) + '">' + esc(initials(n)) + '</span>' +
        '<span class="wl-name">' + esc(n) + (heavy ? '<em>偏滿</em>' : '') + '</span>' +
        '<span class="wl-bar"><b class="over" style="width:' + (x.over / max * 100) + '%"></b><b style="width:' + ((x.open - x.over) / max * 100) + '%"></b></span>' +
        '<span class="wl-num">' + x.open + (x.over ? '<small>逾期 ' + x.over + '</small>' : '') + '</span></button>';
    }).join('') : '<p class="muted sm-text">目前沒有未完成的任務。</p>';
  }

  function renderEsg() {
    var rows = ['E', 'S', 'G'].map(function (k) {
      var all = state.tasks.filter(function (t) { return t.esg === k; });
      return { k: k, n: all.length, done: all.filter(isDone).length };
    });
    var total = rows.reduce(function (s, r) { return s + r.n; }, 0);
    var none = state.tasks.length - total;
    $('#esgPanel').innerHTML =
      '<div class="esg-stack" role="img" aria-label="永續面向比例">' + rows.map(function (r) {
        return '<b class="esg-' + r.k + '" style="flex:' + r.n + '"></b>';
      }).join('') + '</div>' +
      rows.map(function (r) {
        return '<button type="button" class="esg-row' + (state.f.esg === r.k ? ' on' : '') + '" data-esg="' + r.k + '">' +
          '<span class="tag esg-' + r.k + '">' + r.k + '</span><span>' + ESG_NAME[r.k] + '</span>' +
          '<span class="esg-num">' + r.n + ' 項' + (total ? '・' + Math.round(r.n / total * 100) + '%' : '') + '</span>' +
          '<span class="muted">完成 ' + r.done + '</span></button>';
      }).join('') +
      '<p class="muted sm-text">另有 ' + none + ' 項任務沒有標面向。</p>';
  }

  function renderConn() {
    var pill = $('#connPill'), demo = state.api.mode === 'demo';
    pill.className = 'pill conn ' + (demo ? 'demo' : state.error ? 'err' : 'ok');
    $('#connText').textContent = demo ? '示範模式' : state.error ? '連線失敗' : '已連線試算表';
    pill.title = state.lastSync ? '上次同步 ' + new Date(state.lastSync).toLocaleTimeString('zh-TW') : '設定後端連線';
    $('#demoNote').hidden = !demo;
    var u = TB.getApiUrl();
    $('#apiTarget').textContent = demo ? '目前呼叫：瀏覽器裡的示範資料（和試算表同一套 API）'
      : '目前呼叫：' + u.replace(/^https:\/\//, '').replace(/\/macros\/s\/(.{6}).*\/exec$/, '/macros/s/$1…/exec');
  }

  function renderLog(items) {
    $('#apiLog').innerHTML = items.length ? items.map(function (e) {
      var resp = e.response;
      if (resp && resp.tasks) resp = Object.assign({}, resp, { tasks: resp.tasks.slice(0, 2).concat(resp.tasks.length > 2 ? ['…另外 ' + (resp.tasks.length - 2) + ' 筆'] : []) });
      var t = e.time.toLocaleTimeString('zh-TW', { hour12: false });
      return '<li class="' + (e.ok ? 'ok' : 'err') + '"><details><summary>' +
        '<span class="m m-' + e.method + '">' + e.method + '</span><code>' + e.action + '</code>' +
        '<span class="ms">' + e.ms + ' ms</span><span class="lt">' + t + '</span>' +
        '<span class="sum">' + esc(e.summary) + '</span></summary>' +
        (e.payload ? '<pre>送出 ' + esc(JSON.stringify(e.payload, null, 1)) + '</pre>' : '') +
        '<pre>回傳 ' + esc(JSON.stringify(resp, null, 1) || '（沒有內容）') + '</pre></details></li>';
    }).join('') : '<li class="empty muted sm-text">每次前端呼叫後端，結果會顯示在這裡。</li>';
  }

  /* ---------- 資料讀寫 ---------- */
  function load(silent) {
    if (!silent) { state.loaded = false; state.error = ''; render(); }
    return state.api.list().then(function (res) {
      state.tasks = res.tasks.map(TB.normalize);
      state.loaded = true; state.error = ''; state.lastSync = Date.now();
      render();
    }).catch(function (err) {
      state.error = err.message;
      if (!state.tasks.length) state.loaded = false;
      render();
      toast(err.message, 'err');
    });
  }

  function findTask(id) { return state.tasks.find(function (t) { return t.id === id; }); }

  // 先改畫面再呼叫後端；後端失敗就還原
  function patch(id, changes, okMsg) {
    var t = findTask(id);
    if (!t) return Promise.resolve();
    var before = JSON.parse(JSON.stringify(t));
    Object.assign(t, changes);
    if ('status' in changes) t.completedAt = isDone(t) ? (before.completedAt || new Date().toISOString()) : '';
    render();
    state.pending++;
    return state.api.update(id, changes).then(function (res) {
      var i = state.tasks.indexOf(t);
      if (i >= 0) state.tasks[i] = TB.normalize(res.task);
      state.error = ''; render();
      if (okMsg) toast(okMsg);
    }).catch(function (err) {
      var i = state.tasks.indexOf(t);
      if (i >= 0) state.tasks[i] = before;
      render(); toast('沒有存到：' + err.message, 'err');
    }).then(function () { state.pending--; });
  }

  function advance(id) {
    var t = findTask(id); if (!t) return;
    var next = STATUS[(STATUS.indexOf(t.status) + 1) % 4];
    patch(id, { status: next }, '「' + t.title + '」→ ' + next);
  }

  function removeTask(id) {
    var t = findTask(id); if (!t) return;
    var i = state.tasks.indexOf(t);
    state.tasks.splice(i, 1); render();
    state.pending++;
    state.api.remove(id).then(function () {
      toast('已刪除「' + t.title + '」', '', { label: '復原', fn: function () { createTask(strip(t), '已復原'); } });
    }).catch(function (err) {
      state.tasks.splice(i, 0, t); render(); toast('刪除失敗：' + err.message, 'err');
    }).then(function () { state.pending--; });
  }
  function strip(t) {
    var o = {};
    ['title', 'description', 'project', 'assignee', 'priority', 'due', 'status', 'checklist', 'esg', 'blockedReason', 'order'].forEach(function (k) { o[k] = t[k]; });
    return o;
  }
  function createTask(task, msg) {
    state.pending++;
    return state.api.create(task).then(function (res) {
      state.tasks.push(TB.normalize(res.task)); render();
      toast(msg || '已新增「' + res.task.title + '」');
      return res.task;
    }).finally(function () { state.pending--; });
  }

  /* ---------- 編輯抽屜 ---------- */
  var lastFocus = null;
  function openDrawer(t, preset) {
    lastFocus = document.activeElement;
    state.editing = t || null;
    var d = t || Object.assign({ title: '', description: '', project: '', assignee: state.f.assignee || '',
      priority: '中', due: '', status: '未開始', checklist: [], esg: '', blockedReason: '' }, preset || {});
    var form = $("#taskForm").elements;
    $('#drawerTitle').textContent = t ? '編輯任務' : '新增任務';
    form.title.value = d.title; form.description.value = d.description;
    form.project.value = d.project; form.assignee.value = d.assignee; form.due.value = d.due;
    setSeg('status', d.status); setSeg('priority', d.priority); setSeg('esg', d.esg);
    $('#blockedToggle').checked = !!d.blockedReason;
    $('#blockedReason').hidden = !d.blockedReason;
    $('#blockedReason').value = d.blockedReason;
    state.draftList = d.checklist.map(function (c) { return { text: c.text, done: c.done }; });
    renderDraftList();
    $('#deleteBtn').hidden = !t;
    $('#formError').textContent = '';
    $('#saveBtn').disabled = false; $('#saveBtn').textContent = '儲存';
    $('#scrim').hidden = false; $('#drawer').hidden = false;
    document.body.classList.add('locked');
    requestAnimationFrame(function () { $('#drawer').classList.add('open'); $('#scrim').classList.add('open'); });
    setTimeout(function () { form.title.focus(); }, 60);
  }
  function closeDrawer() {
    $('#drawer').classList.remove('open'); $('#scrim').classList.remove('open');
    document.body.classList.remove('locked');
    setTimeout(function () { $('#drawer').hidden = true; $('#scrim').hidden = true; }, 220);
    state.editing = null;
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }
  function setSeg(name, v) {
    $$('.seg[data-name="' + name + '"] button').forEach(function (b) {
      var on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    });
  }
  function getSeg(name) { var b = $('.seg[data-name="' + name + '"] button.on'); return b ? b.dataset.v : ''; }
  function renderDraftList() {
    var l = state.draftList;
    $('#ckCount').textContent = l.length ? '（' + l.filter(function (c) { return c.done; }).length + '/' + l.length + '）' : '';
    $('#ckList').innerHTML = l.map(function (c, i) {
      return '<li><label><input type="checkbox" data-ck="' + i + '"' + (c.done ? ' checked' : '') + '><span>' + esc(c.text) + '</span></label>' +
        '<button type="button" class="x" data-ck-del="' + i + '" aria-label="刪除子任務 ' + esc(c.text) + '">×</button></li>';
    }).join('');
  }
  function addDraftItem() {
    var inp = $('#ckInput'), v = inp.value.trim();
    if (!v) return;
    if (state.draftList.length >= 20) { $('#formError').textContent = '子任務最多 20 項'; return; }
    state.draftList.push({ text: v.slice(0, 60), done: false }); inp.value = ''; renderDraftList(); inp.focus();
  }
  function saveForm(e) {
    e.preventDefault();
    var form = $("#taskForm").elements;
    var data = {
      title: form.title.value.trim(), description: form.description.value.trim(),
      project: form.project.value.trim() || '未分類', assignee: form.assignee.value.trim() || '未指派',
      due: form.due.value, status: getSeg('status') || '未開始', priority: getSeg('priority') || '中',
      esg: getSeg('esg'), checklist: state.draftList.slice(),
      blockedReason: $('#blockedToggle').checked ? $('#blockedReason').value.trim() : ''
    };
    if (!data.title) { $('#formError').textContent = '請填任務名稱'; form.title.focus(); return; }
    if ($('#blockedToggle').checked && !data.blockedReason) { $('#formError').textContent = '請寫下卡住的原因，方便別人幫忙'; $('#blockedReason').focus(); return; }
    var t = state.editing;
    if (t) {
      var changes = {};
      Object.keys(data).forEach(function (k) { if (JSON.stringify(data[k]) !== JSON.stringify(t[k])) changes[k] = data[k]; });
      closeDrawer();
      if (Object.keys(changes).length) patch(t.id, changes, '已儲存「' + data.title + '」');
    } else {
      $('#saveBtn').disabled = true; $('#saveBtn').textContent = '儲存中…';
      createTask(data).then(closeDrawer).catch(function (err) {
        $('#saveBtn').disabled = false; $('#saveBtn').textContent = '儲存';
        $('#formError').textContent = '沒有存到：' + err.message;
      });
    }
  }

  /* ---------- 週報 ---------- */
  function buildReport() {
    var ws = weekStart(state.weekOffset), we = addDays(ws, 6);
    var s = TB.iso(ws), e = TB.iso(we), ns = TB.iso(addDays(we, 1)), ne = TB.iso(addDays(we, 7));
    var who = state.f.assignee;
    var all = state.tasks.filter(function (t) { return !who || t.assignee === who; });
    var inWeek = function (iso) { if (!iso) return false; var d = TB.iso(new Date(iso)); return d >= s && d <= e; };
    var fmt = function (t, extra) { return '- [' + t.project + '] ' + t.title + '（' + [t.assignee].concat(extra || []).join('，') + '）'; };
    var done = all.filter(function (t) { return isDone(t) && inWeek(t.completedAt); });
    var doing = all.filter(function (t) { return t.status === '進行中' || t.status === '待審核'; }).sort(byWork);
    var blocked = all.filter(function (t) { return t.blockedReason && !isDone(t); });
    var over = all.filter(isOverdue);
    var next = all.filter(function (t) { return !isDone(t) && t.due >= ns && t.due <= ne; }).sort(byWork);
    var sec = function (title, arr, map) { return title + '（' + arr.length + '）\n' + (arr.length ? arr.map(map).join('\n') : '- 無') + '\n'; };
    var esgLine = ['E', 'S', 'G'].map(function (k) {
      var a = all.filter(function (t) { return t.esg === k; });
      return k + ' ' + ESG_NAME[k] + ' ' + a.length + ' 項（完成 ' + a.filter(isDone).length + '）';
    }).join('、');
    var out = '【週報】' + s.replace(/-/g, '/') + ' – ' + e.replace(/-/g, '/') + (who ? '　負責人：' + who : '') + '\n\n' +
      '整體：共 ' + all.length + ' 項任務，本週完成 ' + done.length + ' 項，進行中與待審核 ' + doing.length + ' 項，卡住 ' + blocked.length + ' 項，逾期 ' + over.length + ' 項。\n\n' +
      sec('一、本週完成', done, function (t) { return fmt(t); }) + '\n' +
      sec('二、進行中與待審核', doing, function (t) {
        return fmt(t, [t.status].concat(t.due ? ['期限 ' + md(t.due)] : [], t.checklist.length ? ['子任務 ' + ckDone(t) + '/' + t.checklist.length] : []));
      }) + '\n' +
      '三、風險（' + (blocked.length + over.length) + '）\n' +
      (blocked.length + over.length ? blocked.map(function (t) { return '- 卡住：' + t.title + '（' + t.assignee + '）— ' + t.blockedReason; })
        .concat(over.map(function (t) { return '- 逾期：' + t.title + '（' + t.assignee + '，逾期 ' + (-diffDays(t.due, today())) + ' 天）'; })).join('\n') : '- 無') + '\n\n' +
      sec('四、下週到期', next, function (t) { return fmt(t, ['期限 ' + mdw(t.due), t.priority + '優先']); }) + '\n' +
      '五、永續面向\n- ' + esgLine + '\n';
    return out;
  }

  /* ---------- 拖拉改期限 ---------- */
  var drag = null;
  function startDrag(src, x, y) {
    var id = src.getAttribute('data-drag'), t = findTask(id);
    if (!t) return;
    var ghost = document.createElement('div');
    ghost.className = 'drag-ghost';
    ghost.innerHTML = '<span class="dot" style="background:' + projectColor(t.project) + '"></span>' + esc(t.title);
    document.body.appendChild(ghost);
    drag = { id: id, ghost: ghost, over: null, active: true };
    document.body.classList.add('dragging');
    moveDrag(x, y);
  }
  function moveDrag(x, y) {
    if (!drag) return;
    drag.ghost.style.transform = 'translate(' + (x + 12) + 'px,' + (y + 12) + 'px)';
    var el = document.elementFromPoint(x, y);
    var col = el && el.closest ? el.closest('[data-drop]') : null;
    if (drag.over && drag.over !== col) drag.over.classList.remove('drop-on');
    if (col) col.classList.add('drop-on');
    drag.over = col;
  }
  function endDrag() {
    if (!drag) return;
    var d = drag; drag = null;
    d.ghost.remove(); document.body.classList.remove('dragging');
    if (d.over) {
      d.over.classList.remove('drop-on');
      var date = d.over.getAttribute('data-drop'), t = findTask(d.id);
      if (t && t.due !== date) patch(d.id, { due: date }, '「' + t.title + '」期限改成 ' + (date ? mdw(date) : '未排期'));
    }
    state.justDragged = true;
    setTimeout(function () { state.justDragged = false; }, 60);
  }
  function bindDrag() {
    var pend = null;
    document.addEventListener('pointerdown', function (e) {
      var src = e.target.closest('[data-drag]');
      if (!src || e.button > 0) return;
      if (e.target.closest('.status-btn')) return;
      pend = { src: src, x: e.clientX, y: e.clientY, type: e.pointerType, timer: null };
      if (e.pointerType !== 'mouse') {
        pend.timer = setTimeout(function () {
          if (!pend) return;
          if (navigator.vibrate) navigator.vibrate(12);
          startDrag(pend.src, pend.x, pend.y); pend = null;
        }, 380);
      }
    });
    window.addEventListener('pointermove', function (e) {
      if (drag) { moveDrag(e.clientX, e.clientY); return; }
      if (!pend) return;
      var dist = Math.abs(e.clientX - pend.x) + Math.abs(e.clientY - pend.y);
      if (pend.type === 'mouse' && dist > 6) { startDrag(pend.src, e.clientX, e.clientY); pend = null; }
      else if (pend.type !== 'mouse' && dist > 10) { clearTimeout(pend.timer); pend = null; }
    });
    var stop = function () { if (pend) { clearTimeout(pend.timer); pend = null; } endDrag(); };
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', function () {
      if (pend) { clearTimeout(pend.timer); pend = null; }
      if (drag) { if (drag.over) drag.over.classList.remove('drop-on'); drag.over = null; endDrag(); }
    });
    // 手機長按開始拖之後，不讓畫面捲動
    document.addEventListener('touchmove', function (e) { if (drag) e.preventDefault(); }, { passive: false });
    document.addEventListener('contextmenu', function (e) { if (drag || e.target.closest('[data-drag]')) e.preventDefault(); });
  }

  /* ---------- 確認視窗（不用瀏覽器的 confirm，嵌入預覽時也能用） ---------- */
  function ask(msg, okLabel) {
    return new Promise(function (resolve) {
      var dlg = $('#confirmDlg');
      $('#confirmMsg').textContent = msg;
      $('#confirmYes').textContent = okLabel || '確定';
      var done = function (v) { cleanup(); if (dlg.open) dlg.close(); resolve(v); };
      var yes = function () { done(true); }, no = function () { done(false); };
      var onClose = function () { done(false); };
      function cleanup() {
        $('#confirmYes').removeEventListener('click', yes); $('#confirmNo').removeEventListener('click', no);
        dlg.removeEventListener('close', onClose);
      }
      $('#confirmYes').addEventListener('click', yes); $('#confirmNo').addEventListener('click', no);
      dlg.addEventListener('close', onClose);
      dlg.showModal(); $('#confirmNo').focus();
    });
  }

  /* ---------- 提示 ---------- */
  function toast(msg, type, action) {
    var el = document.createElement('div');
    el.className = 'toast ' + (type || '');
    el.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button type="button">' + esc(action.label) + '</button>' : '');
    if (action) el.querySelector('button').addEventListener('click', function () { action.fn(); el.remove(); });
    $('#toasts').appendChild(el);
    setTimeout(function () { el.classList.add('out'); setTimeout(function () { el.remove(); }, 300); }, type === 'err' ? 6500 : action ? 6000 : 3200);
  }

  /* ---------- 設定 ---------- */
  function openSettings() {
    $('#apiUrl').value = TB.getApiUrl();
    $('#testResult').textContent = ''; $('#testResult').className = 'test-result';
    $('#seedBtn').textContent = state.api.mode === 'demo' ? '重設示範資料' : '放入範例任務';
    $('#settingsDlg').showModal();
  }
  function urlWarning(u) {
    if (!u) return '';
    if (!/^https:\/\//.test(u)) return '網址要以 https:// 開頭';
    if (!/\/exec(\?.*)?$/.test(u)) return '提醒：部署後的網址通常以 /exec 結尾（/dev 只有自己登入時能用）';
    return '';
  }
  function testConn() {
    var u = $('#apiUrl').value.trim(), r = $('#testResult');
    var w = urlWarning(u);
    if (w && !/^提醒/.test(w)) { r.textContent = w; r.className = 'test-result err'; return; }
    r.textContent = '測試中…'; r.className = 'test-result';
    var api = u ? new TB.SheetApi(u) : new TB.DemoApi();
    api.ping().then(function (res) {
      r.textContent = '成功：' + (res.sheet || '') + '，目前 ' + res.count + ' 筆任務' + (w ? '。' + w : '');
      r.className = 'test-result ok';
    }).catch(function (err) { r.textContent = err.message; r.className = 'test-result err'; });
  }
  function useUrl(u) {
    try { localStorage.setItem('tb_api_url', u); } catch (e) {}
    state.api = TB.makeApi(); state.tasks = [];
    $('#settingsDlg').close();
    load();
  }

  /* ---------- 事件 ---------- */
  function bind() {
    $('#addBtn').addEventListener('click', function () { openDrawer(null); });
    $('#refreshBtn').addEventListener('click', function () { load(state.loaded); });
    $('#themeBtn').addEventListener('click', function () {
      var t = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', t);
      try { localStorage.setItem('tb_theme', t); } catch (e) {}
      $('meta[name=theme-color]').setAttribute('content', t === 'dark' ? '#232A24' : '#F4F0E8');
    });
    $('#connPill').addEventListener('click', openSettings);
    $('#settingsBtn').addEventListener('click', openSettings);
    $('#reportBtn').addEventListener('click', function () {
      $('#reportText').value = buildReport();
      $('#reportTitle').textContent = '週報　' + $('#weekRange').textContent.replace('本週　', '');
      $('#reportDlg').showModal();
    });
    $('#copyReport').addEventListener('click', function () {
      var txt = $('#reportText').value;
      var done = function () { toast('週報已複製'); };
      if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(txt).then(done, fallback);
      else fallback();
      function fallback() { $('#reportText').select(); try { document.execCommand('copy'); done(); } catch (e) { toast('請手動選取複製', 'err'); } }
    });
    $$('dialog').forEach(function (dlg) {
      dlg.addEventListener('click', function (e) {
        if (e.target === dlg || e.target.closest('[data-close-dlg]')) dlg.close();
      });
    });
    $('#testBtn').addEventListener('click', testConn);
    $('#saveApi').addEventListener('click', function () {
      var u = $('#apiUrl').value.trim(), w = urlWarning(u);
      if (w && !/^提醒/.test(w)) { $('#testResult').textContent = w; $('#testResult').className = 'test-result err'; return; }
      useUrl(u);
    });
    $('#demoBtn').addEventListener('click', function () { useUrl(''); });
    $('#seedBtn').addEventListener('click', function () {
      var demo = state.api.mode === 'demo';
      (demo ? ask('示範資料會回到一開始的 14 筆範例，確定嗎？', '重設') : Promise.resolve(true)).then(function (ok) {
        if (!ok) return;
        return state.api.seed().then(function (res) {
        $('#testResult').textContent = res.added ? '已放入 ' + res.added + ' 筆範例任務' : '試算表已經有任務，所以沒有放入範例';
        $('#testResult').className = 'test-result ok';
        load(true);
      }); }).catch(function (err) { $('#testResult').textContent = err.message; $('#testResult').className = 'test-result err'; });
    });
    $('#clearLog').addEventListener('click', function () { TB.log.clear(); });

    $('#prevWeek').addEventListener('click', function () { state.weekOffset--; renderWeek(); });
    $('#nextWeek').addEventListener('click', function () { state.weekOffset++; renderWeek(); });
    $('#thisWeek').addEventListener('click', function () { state.weekOffset = 0; renderWeek(); });

    var qTimer;
    $('#q').addEventListener('input', function (e) {
      clearTimeout(qTimer);
      qTimer = setTimeout(function () { state.f.q = e.target.value.trim(); render(); }, 150);
    });
    $('#fAssignee').addEventListener('change', function (e) { state.f.assignee = e.target.value; render(); });
    $('#fEsg').addEventListener('change', function (e) { state.f.esg = e.target.value; render(); });
    $('#fBlocked').addEventListener('click', function () { state.f.blocked = !state.f.blocked; render(); });
    $('#fHideDone').addEventListener('click', function () { state.f.hideDone = !state.f.hideDone; render(); });

    document.addEventListener('click', function (e) {
      if (state.justDragged) { e.preventDefault(); e.stopPropagation(); return; }
      var el;
      if ((el = e.target.closest('[data-advance]'))) return advance(el.getAttribute('data-advance'));
      if ((el = e.target.closest('[data-open]'))) return openDrawer(findTask(el.getAttribute('data-open')));
      if ((el = e.target.closest('.chip[data-id]'))) return openDrawer(findTask(el.getAttribute('data-id')));
      if ((el = e.target.closest('[data-add-date]'))) return openDrawer(null, { due: el.getAttribute('data-add-date') });
      if ((el = e.target.closest('[data-collapse]'))) {
        var p = el.getAttribute('data-collapse'); state.collapsed[p] = !state.collapsed[p]; return renderProjects();
      }
      if ((el = e.target.closest('[data-focus]'))) {
        var f = el.getAttribute('data-focus'); state.f.focus = state.f.focus === f ? '' : f; return render();
      }
      if ((el = e.target.closest('[data-person]'))) {
        var n = el.getAttribute('data-person'); state.f.assignee = state.f.assignee === n ? '' : n; return render();
      }
      if ((el = e.target.closest('[data-esg]'))) {
        var k = el.getAttribute('data-esg'); state.f.esg = state.f.esg === k ? '' : k; $('#fEsg').value = state.f.esg; return render();
      }
      if (e.target.closest('#retryBtn')) return load();
    }, true);

    // 抽屜
    $('#taskForm').addEventListener('submit', saveForm);
    $$('#drawer [data-close]').forEach(function (b) { b.addEventListener('click', closeDrawer); });
    $('#scrim').addEventListener('click', closeDrawer);
    $$('.seg').forEach(function (seg) {
      seg.addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (b) setSeg(seg.dataset.name, b.dataset.v);
      });
    });
    $('#blockedToggle').addEventListener('change', function (e) {
      $('#blockedReason').hidden = !e.target.checked;
      if (e.target.checked) $('#blockedReason').focus();
    });
    $('#ckAdd').addEventListener('click', addDraftItem);
    $('#ckInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addDraftItem(); }
    });
    $('#ckList').addEventListener('change', function (e) {
      var i = e.target.getAttribute('data-ck'); if (i === null) return;
      state.draftList[+i].done = e.target.checked; renderDraftList();
    });
    $('#ckList').addEventListener('click', function (e) {
      var i = e.target.getAttribute('data-ck-del'); if (i === null) return;
      state.draftList.splice(+i, 1); renderDraftList();
    });
    $('#deleteBtn').addEventListener('click', function () {
      var t = state.editing; if (!t) return;
      ask('確定刪除「' + t.title + '」？刪除後試算表的那一列也會移除。', '刪除').then(function (ok) {
        if (ok) { closeDrawer(); removeTask(t.id); }
      });
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !$('#drawer').hidden && !$('dialog[open]')) closeDrawer();
      if (e.key === 'n' && !e.metaKey && !e.ctrlKey && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) && $('#drawer').hidden && !$('dialog[open]')) {
        e.preventDefault(); openDrawer(null);
      }
    });

    // 回到分頁時，超過一分鐘沒同步就重新讀取
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'visible' && state.loaded && !state.pending && Date.now() - state.lastSync > 60000) load(true);
    });
    // 過了午夜要更新「今天」
    setInterval(function () { if (state.loaded) { renderToday(); renderSummary(); renderWeek(); } }, 5 * 60000);

    TB.log.on(renderLog);
    renderLog([]);
    bindDrag();
  }

  TB.app = { state: state, buildReport: buildReport, render: render, load: load, advance: advance, patch: patch };

  state.api = TB.makeApi();
  bind();
  load();
})();
