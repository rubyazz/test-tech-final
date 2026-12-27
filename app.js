/*
 * RESTLab — интерфейс логикасы:
 *  1) Service Worker арқылы /api/* сұраныстарын жіберу (SW болмаса — жергілікті fallback)
 *  2) Қолмен тестілеу алаңы (Postman-үлгісіндегі request/response)
 *  3) 14 автоматтандырылған тест-кейс (оң, теріс, шекаралық, CRUD)
 *  4) Метрикалар мен ақаулар журналы
 */
(function () {
  'use strict';

  /* ---------- Service Worker және сұраныс жіберу ---------- */

  var swActive = false;
  var localApis = {};

  function getLocalApi(version) {
    if (version !== 'v1.0' && version !== 'v1.1') version = 'v1.1';
    if (!localApis[version]) localApis[version] = self.RESTLab.createApi(version);
    return localApis[version];
  }

  async function sendRequest(opts) {
    var method = opts.method;
    var path = opts.path;
    var version = opts.version || 'v1.1';
    var body = opts.body;

    var headers = { 'x-api-version': version };
    var payload = null;
    if (body !== undefined && body !== null) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }

    var started = performance.now();
    var res;
    if (swActive) {
      res = await fetch(path, { method: method, headers: headers, body: payload });
    } else {
      // Fallback: Service Worker жоқ жағдайда ( мыс., файлды тікелей ашқанда )
      await new Promise(function (r) { setTimeout(r, 40 + Math.random() * 110); });
      var url = new URL(path, location.href);
      var result = getLocalApi(version).handle(method, url.pathname, url.searchParams, body);
      var h = {
        'Content-Type': 'application/json; charset=utf-8',
        'x-api-version': version,
        'x-fallback': 'local'
      };
      res = new Response(result.status === 204 ? null : JSON.stringify(result.body, null, 2), {
        status: result.status,
        headers: h
      });
    }
    var elapsed = Math.round(performance.now() - started);
    return { res: res, elapsed: elapsed };
  }

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').then(function () {
      swActive = true;
      var badge = document.getElementById('sw-badge');
      if (badge) {
        badge.textContent = 'Service Worker: белсенді — /api/* серверде өңделеді';
        badge.classList.add('ok');
      }
    }).catch(function () {
      var badge = document.getElementById('sw-badge');
      if (badge) badge.textContent = 'Service Worker: қосылмады — жергілікті fallback режимі';
    });
  }

  /* ---------- Тест-кейстер (бір дереккөз: жоспар кестесі + автоматты жегу) ---------- */

  function uniqueEmail(base) {
    return base + '.' + Date.now() + '@demo.kz';
  }

  var CASES = [
    {
      id: 'TC-01', kind: 'positive',
      title: 'Пайдаланушылар тізімін алу',
      req: 'GET /api/users',
      expect: 200,
      method: 'GET', path: '/api/users', body: null,
      check: function (data) { return Array.isArray(data) && data.length >= 5 ? null : 'Жауап — 5 элементтен кем емес массив болуы керек'; }
    },
    {
      id: 'TC-02', kind: 'positive',
      title: 'ID бойынша бір пайдаланушыны алу',
      req: 'GET /api/users/2',
      expect: 200,
      method: 'GET', path: '/api/users/2', body: null,
      check: function (data) { return data && data.id === 2 ? null : 'json.id === 2 болуы керек'; }
    },
    {
      id: 'TC-03', kind: 'negative',
      title: 'Жоқ ID бойынша сұрау',
      req: 'GET /api/users/999',
      expect: 404,
      method: 'GET', path: '/api/users/999', body: null
    },
    {
      id: 'TC-04', kind: 'negative',
      title: 'Қате ID пішімі (сан емес)',
      req: 'GET /api/users/abc',
      expect: 400,
      method: 'GET', path: '/api/users/abc', body: null
    },
    {
      id: 'TC-05', kind: 'positive',
      title: 'Жаңа пайдаланушыны жасау',
      req: 'POST /api/users',
      expect: 201,
      method: 'POST', path: '/api/users',
      body: function () { return { name: 'Автотест Қолданушы', email: uniqueEmail('auto.user'), age: 22 }; },
      check: function (data) { return data && typeof data.id === 'number' ? null : 'Жауапта жаңа id болуы керек'; }
    },
    {
      id: 'TC-06', kind: 'negative',
      title: 'Міндетті өріс жоқ (name)',
      req: 'POST /api/users (name жоқ)',
      expect: 400,
      method: 'POST', path: '/api/users',
      body: function () { return { email: uniqueEmail('no.name'), age: 22 }; }
    },
    {
      id: 'TC-07', kind: 'negative',
      title: 'Қате email пішімі',
      req: 'POST /api/users (email: auto@@demo)',
      expect: 422,
      method: 'POST', path: '/api/users',
      body: function () { return { name: 'Қате Тест', email: 'auto@@demo', age: 22 }; }
    },
    {
      id: 'TC-08', kind: 'negative',
      title: 'Қайталанған email',
      req: 'POST /api/users (email: aigerim@demo.kz)',
      expect: 409,
      method: 'POST', path: '/api/users',
      body: function () { return { name: 'Көшірме Тест', email: 'aigerim@demo.kz', age: 30 }; }
    },
    {
      id: 'TC-09', kind: 'boundary',
      title: 'Шекаралық мән: age = 18 (қабылдануы керек)',
      req: 'PUT /api/users/3 (age: 18)',
      expect: 200,
      method: 'PUT', path: '/api/users/3', body: { age: 18 },
      defect: 'DEF-01'
    },
    {
      id: 'TC-10', kind: 'boundary',
      title: 'Шекаралық мән: age = 17 (қабылданбауы керек)',
      req: 'POST /api/users (age: 17)',
      expect: 422,
      method: 'POST', path: '/api/users',
      body: function () { return { name: 'Жас Тест', email: uniqueEmail('age17'), age: 17 }; }
    },
    {
      id: 'TC-11', kind: 'boundary',
      title: 'Шекаралық мән: age = 65 (қабылдануы керек)',
      req: 'PUT /api/users/4 (age: 65)',
      expect: 200,
      method: 'PUT', path: '/api/users/4', body: { age: 65 }
    },
    {
      id: 'TC-12', kind: 'boundary',
      title: 'Шекаралық мән: age = 66 (қабылданбауы керек)',
      req: 'POST /api/users (age: 66)',
      expect: 422,
      method: 'POST', path: '/api/users',
      body: function () { return { name: 'Жас Тест', email: uniqueEmail('age66'), age: 66 }; }
    },
    {
      id: 'TC-13', kind: 'positive',
      title: 'Email-де «+» таңбасы (user+tag@demo.kz)',
      req: 'POST /api/users (user+tag@demo.kz)',
      expect: 201,
      method: 'POST', path: '/api/users',
      body: function () { return { name: 'Плюс Тест', email: uniqueEmail('user+tag'), age: 30 }; },
      defect: 'DEF-02'
    },
    {
      id: 'TC-14', kind: 'crud',
      title: 'Толық CRUD циклі: POST → DELETE → GET',
      req: 'POST + DELETE /api/users/:id + GET (404)',
      custom: true
    }
  ];

  var DEFECTS = {
    'DEF-01': {
      id: 'DEF-01',
      title: 'Шекаралық ақау: age = 18 жарамды мән қабылданбайды',
      severity: 'Ауыр (Major)',
      version: 'v1.0',
      steps: 'PUT /api/users/3, дене: { "age": 18 }',
      expected: '200 OK — 18 жас талаптар диапазонында (18–65)',
      actual: '422 Unprocessable Entity — «Age must be an integer between 19 and 65»',
      status: 'Түзетілді (v1.1)'
    },
    'DEF-02': {
      id: 'DEF-02',
      title: 'Email локаль бөлігіндегі «+» таңбасы қабылданбайды',
      severity: 'Орташа (Minor)',
      version: 'v1.0',
      steps: 'POST /api/users, дене: { "email": "user+tag@demo.kz", ... }',
      expected: '201 Created — «+» RFC 5322 бойынша жарамды таңба',
      actual: '422 Unprocessable Entity — «Invalid email format»',
      status: 'Түзетілді (v1.1)'
    }
  };

  /* ---------- Тест жоспары кестесін құру ---------- */

  var KIND_LABELS = {
    positive: ['Оң', 'kind-pos'],
    negative: ['Теріс', 'kind-neg'],
    boundary: ['Шекаралық', 'kind-bound'],
    crud: ['CRUD', 'kind-crud']
  };

  function renderPlanTable() {
    var tbody = document.getElementById('plan-tbody');
    if (!tbody) return;
    tbody.innerHTML = CASES.map(function (c) {
      var kl = KIND_LABELS[c.kind] || ['—', ''];
      var req = c.custom ? 'POST → DELETE → GET /api/users/:id' : c.req;
      var expected = '';
      if (c.expect === 200) expected = '200 OK';
      else if (c.expect === 201) expected = '201 Created';
      else if (c.expect === 204) expected = '204 No Content';
      else if (c.expect === 400) expected = '400 Bad Request';
      else if (c.expect === 404) expected = '404 Not Found';
      else if (c.expect === 409) expected = '409 Conflict';
      else if (c.expect === 422) expected = '422 Unprocessable';
      if (c.custom) expected = '201 → 204 → 404';
      return (
        '<tr>' +
        '<td class="mono">' + c.id + '</td>' +
        '<td>' + c.title + '</td>' +
        '<td><span class="chip ' + kl[1] + '">' + kl[0] + '</span></td>' +
        '<td class="mono small">' + req + '</td>' +
        '<td class="mono">' + expected + '</td>' +
        '</tr>'
      );
    }).join('');
  }

  /* ---------- Қолмен тестілеу алаңы ---------- */

  var PRESETS = [
    { label: 'GET /api/users', method: 'GET', path: '/api/users', body: '' },
    { label: 'GET /api/users/2', method: 'GET', path: '/api/users/2', body: '' },
    { label: 'GET /api/users/999', method: 'GET', path: '/api/users/999', body: '' },
    { label: 'GET /api/users?search=мад', method: 'GET', path: '/api/users?search=мад', body: '' },
    { label: 'POST /api/users', method: 'POST', path: '/api/users', body: '{\n  "name": "Новая Пайдаланушы",\n  "email": "new.user@demo.kz",\n  "age": 25\n}' },
    { label: 'PUT /api/users/3', method: 'PUT', path: '/api/users/3', body: '{\n  "age": 18\n}' },
    { label: 'DELETE /api/users/5', method: 'DELETE', path: '/api/users/5', body: '' }
  ];

  function el(id) { return document.getElementById(id); }

  function initPlayground() {
    var methodSel = el('pg-method');
    var pathInp = el('pg-path');
    var bodyTa = el('pg-body');
    var versionSel = el('pg-version');
    var sendBtn = el('pg-send');
    var presetsWrap = el('pg-presets');
    var historyList = el('pg-history');
    var history = [];

    presetsWrap.innerHTML = PRESETS.map(function (p, i) {
      return '<button type="button" class="preset-btn" data-i="' + i + '">' + p.label + '</button>';
    }).join('');

    presetsWrap.addEventListener('click', function (e) {
      var btn = e.target.closest('.preset-btn');
      if (!btn) return;
      var p = PRESETS[parseInt(btn.dataset.i, 10)];
      methodSel.value = p.method;
      pathInp.value = p.path;
      bodyTa.value = p.body;
      updateBodyVisibility();
    });

    function updateBodyVisibility() {
      var m = methodSel.value;
      bodyTa.disabled = (m === 'GET' || m === 'DELETE');
      el('pg-body-row').style.opacity = (m === 'GET' || m === 'DELETE') ? 0.45 : 1;
    }
    methodSel.addEventListener('change', updateBodyVisibility);
    updateBodyVisibility();

    function statusClass(code) {
      if (code < 300) return 'st-2xx';
      if (code < 400) return 'st-3xx';
      if (code < 500) return 'st-4xx';
      return 'st-5xx';
    }

    function renderResponse(out) {
      var code = out.res.status;
      el('out-status').innerHTML = '<span class="status-badge ' + statusClass(code) + '">' + code + ' ' + out.res.statusText + '</span>';
      el('out-time').textContent = out.elapsed + ' мс';
      var hdrs = [];
      out.res.headers.forEach(function (val, key) {
        hdrs.push('<div class="hdr-line"><span class="mono muted">' + key + ':</span> <span class="mono">' + val + '</span></div>');
      });
      el('out-headers').innerHTML = hdrs.join('') || '<div class="muted small">header жоқ</div>';
      el('out-body').textContent = '(денесі жоқ)';
      out.res.text().then(function (t) {
        if (t && t.length) {
          try {
            el('out-body').textContent = JSON.stringify(JSON.parse(t), null, 2);
          } catch (e) {
            el('out-body').textContent = t;
          }
        }
      });
    }

    function addHistory(entry) {
      history.unshift(entry);
      history = history.slice(0, 8);
      historyList.innerHTML = history.map(function (h) {
        return (
          '<div class="history-row">' +
          '<span class="status-badge ' + statusClass(h.code) + '">' + h.code + '</span>' +
          '<span class="method-tag">' + h.method + '</span>' +
          '<span class="mono small">' + h.path + '</span>' +
          '<span class="muted small">' + h.time + ' мс</span>' +
          '</div>'
        );
      }).join('');
    }

    sendBtn.addEventListener('click', async function () {
      var body = null;
      if (methodSel.value === 'POST' || methodSel.value === 'PUT') {
        var raw = bodyTa.value.trim();
        if (raw) {
          try {
            body = JSON.parse(raw);
          } catch (e) {
            el('out-status').innerHTML = '<span class="status-badge st-4xx">CLIENT</span>';
            el('out-time').textContent = '0 мс';
            el('out-headers').innerHTML = '';
            el('out-body').textContent = 'Денедегі JSON қате: ' + e.message;
            return;
          }
        } else {
          body = null;
        }
      }
      sendBtn.disabled = true;
      sendBtn.textContent = 'Жіберілуде…';
      try {
        var out = await sendRequest({
          method: methodSel.value,
          path: pathInp.value.trim() || '/api/users',
          body: body,
          version: versionSel.value
        });
        renderResponse(out);
        addHistory({ code: out.res.status, method: methodSel.value, path: pathInp.value, time: out.elapsed });
      } finally {
        sendBtn.disabled = false;
        sendBtn.textContent = 'Жіберу';
      }
    });
  }

  /* ---------- Автоматтандырылған жегу (runner) ---------- */

  var runResults = { 'v1.0': null, 'v1.1': null };
  var running = false;

  function runSingleCase(c, version) {
    return sendRequest({
      method: c.method,
      path: typeof c.path === 'function' ? c.path() : c.path,
      body: typeof c.body === 'function' ? c.body() : c.body,
      version: version
    }).then(async function (out) {
      var pass = out.res.status === c.expect;
      var note = '';
      if (!pass) {
        note = 'Күтілген ' + c.expect + ', алынды ' + out.res.status;
        if (c.defect && version === 'v1.0') note = c.defect + ': ' + note;
      } else if (c.check) {
        var data = null;
        try { data = await out.res.json(); } catch (e) { /* 204 және т.б. */ }
        var checkFail = c.check(data);
        if (checkFail) { pass = false; note = checkFail; }
      } else {
        // денені босатамыз (ағын жабылуы үшін)
        try { await out.res.text(); } catch (e) { /* ignore */ }
      }
      return { pass: pass, status: out.res.status, time: out.elapsed, note: note };
    });
  }

  function runCase14(version) {
    var email = uniqueEmail('crud.cycle');
    var ctx = {};
    return (async function () {
      var t0 = performance.now();
      // 1) POST → 201
      var r1 = await sendRequest({
        method: 'POST', path: '/api/users',
        body: { name: 'CRUD Циклі', email: email, age: 28 },
        version: version
      });
      var user = null;
      try { user = await r1.res.json(); } catch (e) { /* ignore */ }
      var p1 = r1.res.status === 201 && user && typeof user.id === 'number';
      var note1 = p1 ? '' : 'POST: күтілген 201, алынды ' + r1.res.status;
      if (!p1) return { pass: false, status: r1.res.status, time: Math.round(performance.now() - t0), note: note1 };
      ctx.id = user.id;

      // 2) DELETE → 204
      var r2 = await sendRequest({ method: 'DELETE', path: '/api/users/' + ctx.id, version: version });
      var p2 = r2.res.status === 204;
      if (!p2) {
        try { await r2.res.text(); } catch (e) { /* ignore */ }
        return { pass: false, status: r2.res.status, time: Math.round(performance.now() - t0), note: 'DELETE: күтілген 204, алынды ' + r2.res.status };
      }

      // 3) GET → 404
      var r3 = await sendRequest({ method: 'GET', path: '/api/users/' + ctx.id, version: version });
      try { await r3.res.text(); } catch (e) { /* ignore */ }
      var p3 = r3.res.status === 404;
      return {
        pass: p3,
        status: 204,
        time: Math.round(performance.now() - t0),
        note: p3 ? '' : 'GET: күтілген 404, алынды ' + r3.res.status
      };
    })();
  }

  function renderRunnerRows() {
    var tbody = el('run-tbody');
    tbody.innerHTML = CASES.map(function (c) {
      return (
        '<tr data-tc="' + c.id + '">' +
        '<td class="mono">' + c.id + '</td>' +
        '<td>' + c.title + (c.defect ? ' <span class="chip chip-defect">' + c.defect + '</span>' : '') + '</td>' +
        '<td class="mono small">' + (c.custom ? 'POST → DELETE → GET' : c.req) + '</td>' +
        '<td class="run-status">—</td>' +
        '<td class="run-info muted small">—</td>' +
        '<td><button type="button" class="mini-btn" data-run="' + c.id + '">▶</button></td>' +
        '</tr>'
      );
    }).join('');
  }

  function setRow(id, state) {
    var row = document.querySelector('tr[data-tc="' + id + '"]');
    if (!row) return;
    var st = row.querySelector('.run-status');
    var info = row.querySelector('.run-info');
    row.classList.remove('row-pass', 'row-fail');
    if (state === 'running') {
      st.innerHTML = '<span class="chip chip-run">орындалуда…</span>';
      info.textContent = '—';
    } else {
      st.innerHTML = state.pass
        ? '<span class="chip chip-pass">PASS</span>'
        : '<span class="chip chip-fail">FAIL</span>';
      info.textContent = (state.status !== undefined ? state.status + ' · ' + state.time + ' мс' : '') +
        (state.note ? ' — ' + state.note : '');
      row.classList.add(state.pass ? 'row-pass' : 'row-fail');
    }
  }

  function renderBoard() {
    var wrap = el('board');
    var rows = [];
    ['v1.0', 'v1.1'].forEach(function (v) {
      var r = runResults[v];
      var cells = CASES.map(function (c) {
        var cls = 'cell';
        if (r) {
          var found = r.map[c.id];
          cls += found ? (found.pass ? ' cell-pass' : ' cell-fail') : '';
        }
        return '<span class="' + cls + '" title="' + c.id + '"></span>';
      }).join('');
      var pct = r ? Math.round((r.passed / r.total) * 1000) / 10 : '—';
      rows.push(
        '<div class="board-row">' +
        '<span class="mono board-ver">' + v + '</span>' +
        '<span class="board-cells">' + cells + '</span>' +
        '<span class="board-sum mono">' + (r ? r.passed + '/' + r.total : '—') + '</span>' +
        '<span class="board-pct mono ' + (r && r.passed === r.total ? 'good' : 'warn') + '">' + (r ? pct + '%' : '—') + '</span>' +
        '</div>'
      );
    });
    wrap.innerHTML = rows.join('');
  }

  async function runSuite(version) {
    if (running) return;
    running = true;
    var btn = el('run-btn');
    btn.disabled = true;
    var map = {};
    var t0 = performance.now();

    for (var i = 0; i < CASES.length; i++) {
      var c = CASES[i];
      setRow(c.id, 'running');
      var result;
      if (c.custom) {
        result = await runCase14(version);
      } else {
        result = await runSingleCase(c, version);
      }
      map[c.id] = result;
      setRow(c.id, result);
    }

    var totalMs = Math.round(performance.now() - t0);
    var passed = Object.keys(map).filter(function (k) { return map[k].pass; }).length;
    var times = Object.keys(map).map(function (k) { return map[k].time; });
    var avg = Math.round(times.reduce(function (a, b) { return a + b; }, 0) / times.length);

    runResults[version] = { map: map, passed: passed, total: CASES.length, totalMs: totalMs, avgMs: avg };

    el('run-summary').innerHTML =
      '<div class="summary-grid">' +
      '<div class="stat"><div class="stat-num ' + (passed === CASES.length ? 'good' : 'warn') + '">' + passed + '/' + CASES.length + '</div><div class="stat-label">өтті (' + version + ')</div></div>' +
      '<div class="stat"><div class="stat-num">' + (Math.round((passed / CASES.length) * 1000) / 10) + '%</div><div class="stat-label">PASS пайызы</div></div>' +
      '<div class="stat"><div class="stat-num">' + totalMs + ' мс</div><div class="stat-label">жалпы уақыт</div></div>' +
      '<div class="stat"><div class="stat-num">' + avg + ' мс</div><div class="stat-label">орт. жауап уақыты</div></div>' +
      '</div>';

    renderBoard();
    btn.disabled = false;
    running = false;
  }

  function initRunner() {
    el('run-btn').addEventListener('click', function () {
      var version = document.querySelector('input[name="run-version"]:checked').value;
      runSuite(version);
    });
    el('run-tbody').addEventListener('click', function (e) {
      var btn = e.target.closest('.mini-btn');
      if (!btn || running) return;
      var id = btn.dataset.run;
      var c = CASES.find(function (x) { return x.id === id; });
      setRow(id, 'running');
      var p = c.custom ? runCase14(c.defectVersion || 'v1.1') : runSingleCase(c, 'v1.1');
      p.then(function (r) { setRow(id, r); });
    });
  }

  /* ---------- Ақаулар журналы ---------- */

  function renderDefects() {
    var wrap = el('defects-list');
    if (!wrap) return;
    wrap.innerHTML = Object.keys(DEFECTS).map(function (k) {
      var d = DEFECTS[k];
      return (
        '<div class="defect-card">' +
        '<div class="defect-head"><span class="mono defect-id">' + d.id + '</span>' +
        '<span class="chip chip-defect">' + d.severity + '</span>' +
        '<span class="chip chip-fixed">' + d.status + '</span></div>' +
        '<div class="defect-title">' + d.title + '</div>' +
        '<table class="defect-table"><tbody>' +
        '<tr><td>Қадамдар</td><td class="mono small">' + d.steps + '</td></tr>' +
        '<tr><td>Күтілетін</td><td>' + d.expected + '</td></tr>' +
        '<tr><td>Алынған (' + d.version + ')</td><td>' + d.actual + '</td></tr>' +
        '</tbody></table>' +
        '</div>'
      );
    }).join('');
  }

  /* ---------- Бастау ---------- */

  document.addEventListener('DOMContentLoaded', function () {
    renderPlanTable();
    renderRunnerRows();
    renderBoard();
    renderDefects();
    initPlayground();
    initRunner();
  });
})();
