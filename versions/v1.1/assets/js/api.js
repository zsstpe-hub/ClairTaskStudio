/* 前端和後端溝通的地方。
 * SheetApi：呼叫 Google Apps Script 網頁應用程式（GET 讀取、POST 寫入）。
 * DemoApi ：還沒接後端時，用瀏覽器的 localStorage 模擬同一套 API。
 * 每次呼叫都會寫進「API 紀錄」，讓人看到前端送了什麼、後端回了什麼。 */
window.TB = window.TB || {};

TB.iso = function (d) {
  var m = d.getMonth() + 1, day = d.getDate();
  return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
};

TB.STATUSES = ['未開始', '進行中', '待審核', '已完成'];
TB.PRIORITIES = ['緊急', '高', '中', '低'];

TB.normalize = function (t) {
  var c = t.checklist;
  if (typeof c === 'string') { try { c = JSON.parse(c || '[]'); } catch (e) { c = []; } }
  if (!Array.isArray(c)) c = [];
  return {
    id: String(t.id), title: String(t.title || ''), description: String(t.description || ''),
    project: String(t.project || '未分類'), assignee: String(t.assignee || '未指派'),
    priority: TB.PRIORITIES.indexOf(t.priority) >= 0 ? t.priority : '中',
    due: /^\d{4}-\d{2}-\d{2}$/.test(t.due || '') ? t.due : '',
    status: TB.STATUSES.indexOf(t.status) >= 0 ? t.status : '未開始',
    checklist: c.filter(function (x) { return x && x.text; }).map(function (x) { return { text: String(x.text), done: x.done === true }; }),
    esg: ['E', 'S', 'G'].indexOf(t.esg) >= 0 ? t.esg : '',
    blockedReason: String(t.blockedReason || ''),
    order: Number(t.order) || 0,
    createdAt: t.createdAt || '', updatedAt: t.updatedAt || '', completedAt: t.completedAt || ''
  };
};

/* ---------- 紀錄 ---------- */
TB.log = {
  items: [], listeners: [],
  add: function (e) { this.items.unshift(e); this.items = this.items.slice(0, 30); this.emit(); },
  clear: function () { this.items = []; this.emit(); },
  on: function (fn) { this.listeners.push(fn); },
  emit: function () { var s = this; this.listeners.forEach(function (fn) { fn(s.items); }); }
};

function summarize(action, res, payload) {
  if (!res || !res.ok) return (res && res.error) || '失敗';
  switch (action) {
    case 'list': return '回傳 ' + res.tasks.length + ' 筆任務';
    case 'ping': return '連線成功' + (res.sheet ? '：' + res.sheet : '') + '（' + res.count + ' 筆）';
    case 'create': return '已新增「' + res.task.title + '」';
    case 'update': return '已更新「' + res.task.title + '」' + describeChanges(payload && payload.changes);
    case 'delete': return '已刪除 1 筆';
    case 'seed': return res.added ? '放入 ' + res.added + ' 筆範例任務' : '試算表已有任務，沒有放入';
  }
  return '完成';
}
function describeChanges(ch) {
  if (!ch) return '';
  var k = Object.keys(ch);
  if (k.length === 1 && k[0] === 'status') return ' → ' + ch.status;
  if (k.length === 1 && k[0] === 'due') return ' → 期限 ' + (ch.due || '未排期');
  return '';
}

function logged(mode, method, action, payload, run) {
  var t0 = performance.now();
  var entry = { time: new Date(), mode: mode, method: method, action: action, payload: payload };
  return run().then(function (res) {
    entry.ms = Math.round(performance.now() - t0);
    entry.ok = !!(res && res.ok);
    entry.summary = summarize(action, res, payload);
    entry.response = res;
    TB.log.add(entry);
    if (!entry.ok) { var err = new Error(entry.summary); err.response = res; throw err; }
    return res;
  }, function (err) {
    entry.ms = Math.round(performance.now() - t0);
    entry.ok = false;
    entry.summary = err.message;
    TB.log.add(entry);
    throw err;
  });
}

/* ---------- Google Apps Script ---------- */
TB.SheetApi = function (url) { this.url = url; this.mode = 'sheet'; };
TB.SheetApi.prototype.get = function (action) {
  var url = this.url + (this.url.indexOf('?') >= 0 ? '&' : '?') + 'action=' + action + '&_=' + Date.now();
  return logged('試算表', 'GET', action, null, function () {
    return fetch(url, { method: 'GET', redirect: 'follow', cache: 'no-store' }).then(readJson);
  });
};
TB.SheetApi.prototype.post = function (action, payload) {
  var url = this.url, body = Object.assign({ action: action }, payload || {});
  return logged('試算表', 'POST', action, payload, function () {
    return fetch(url, {
      method: 'POST', redirect: 'follow',
      // 用 text/plain 送 JSON，瀏覽器不會先發 CORS 預檢請求，Apps Script 才收得到
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(readJson);
  });
};
function readJson(r) {
  return r.text().then(function (txt) {
    try { return JSON.parse(txt); } catch (e) {
      throw new Error('後端回傳的不是 JSON。請確認網址以 /exec 結尾，部署時「誰可以存取」選「所有人」');
    }
  });
}
function netError(err) {
  if (err && err.response) throw err;
  if (err instanceof TypeError) throw new Error('連不到後端：請檢查網址、網路，或部署存取權是否為「所有人」');
  throw err;
}
TB.SheetApi.prototype.ping = function () { return this.get('ping').catch(netError); };
TB.SheetApi.prototype.list = function () { return this.get('list').catch(netError); };
TB.SheetApi.prototype.create = function (task) { return this.post('create', { task: task }).catch(netError); };
TB.SheetApi.prototype.update = function (id, changes) { return this.post('update', { id: id, changes: changes }).catch(netError); };
TB.SheetApi.prototype.remove = function (id) { return this.post('delete', { id: id }).catch(netError); };
TB.SheetApi.prototype.seed = function () { return this.post('seed', {}).catch(netError); };

/* ---------- 示範模式 ---------- */
TB.DemoApi = function () { this.mode = 'demo'; this.key = 'tb_demo_tasks_v2'; };
TB.DemoApi.prototype.load = function () {
  try {
    var raw = localStorage.getItem(this.key);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  var seed = TB.makeSeed(); this.save(seed); return seed;
};
TB.DemoApi.prototype.save = function (list) { try { localStorage.setItem(this.key, JSON.stringify(list)); } catch (e) {} };
TB.DemoApi.prototype.run = function (method, action, payload, fn) {
  var self = this;
  return logged('示範', method, action, payload, function () {
    return new Promise(function (resolve) {
      setTimeout(function () {
        try { resolve(fn(self.load())); } catch (e) { resolve({ ok: false, error: e.message }); }
      }, 180 + Math.random() * 220);
    });
  });
};
function demoClean(src, base) {
  var t = TB.normalize(Object.assign({}, base || {}, src));
  t.title = t.title.trim();
  if (!t.title) throw new Error('任務名稱不能空白');
  return t;
}
TB.DemoApi.prototype.ping = function () {
  return this.run('GET', 'ping', null, function (list) { return { ok: true, sheet: '瀏覽器示範資料', count: list.length }; });
};
TB.DemoApi.prototype.list = function () {
  return this.run('GET', 'list', null, function (list) { return { ok: true, tasks: list, serverTime: new Date().toISOString() }; });
};
TB.DemoApi.prototype.create = function (task) {
  var self = this;
  return this.run('POST', 'create', { task: task }, function (list) {
    var now = new Date().toISOString();
    var t = demoClean(task);
    t.id = 'd_' + Date.now().toString(36);
    t.createdAt = t.updatedAt = now;
    t.completedAt = t.status === '已完成' ? now : '';
    if (!task.order) t.order = list.filter(function (x) { return x.status === t.status; })
      .reduce(function (m, x) { return Math.max(m, x.order); }, 0) + 1000;
    list.push(t); self.save(list);
    return { ok: true, task: t };
  });
};
TB.DemoApi.prototype.update = function (id, changes) {
  var self = this;
  return this.run('POST', 'update', { id: id, changes: changes }, function (list) {
    var i = list.findIndex(function (x) { return x.id === id; });
    if (i < 0) throw new Error('找不到任務（可能已被刪除）');
    var cur = list[i], t = demoClean(changes, cur);
    t.id = cur.id; t.createdAt = cur.createdAt; t.updatedAt = new Date().toISOString();
    t.completedAt = t.status === '已完成' ? (cur.completedAt || t.updatedAt) : '';
    list[i] = t; self.save(list);
    return { ok: true, task: t };
  });
};
TB.DemoApi.prototype.remove = function (id) {
  var self = this;
  return this.run('POST', 'delete', { id: id }, function (list) {
    var next = list.filter(function (x) { return x.id !== id; });
    if (next.length === list.length) throw new Error('找不到任務');
    self.save(next); return { ok: true, id: id };
  });
};
TB.DemoApi.prototype.seed = function () {
  var self = this;
  return this.run('POST', 'seed', {}, function () { var s = TB.makeSeed(); self.save(s); return { ok: true, added: s.length }; });
};

/* ---------- 選擇用哪一個 ---------- */
TB.getApiUrl = function () {
  try {
    var v = localStorage.getItem('tb_api_url');
    if (v !== null) return v.trim();
  } catch (e) {}
  return ((window.TASKBOARD_CONFIG || {}).API_URL || '').trim();
};
TB.makeApi = function () {
  var url = TB.getApiUrl();
  return url ? new TB.SheetApi(url) : new TB.DemoApi();
};
