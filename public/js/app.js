/* 在宅輸血チェックシート：画面の動き
 * 内容（工程・項目・日数）は js/data.js にあります。ふだんの修正は data.js だけで足ります。
 */
(function () {
  'use strict';

  var P = window.PATHWAY;
  var KEY_SETTINGS = 'htx.settings.v1';
  var WD = ['日', '月', '火', '水', '木', '金', '土'];

  // ---------- 保存（使えない環境でも落ちないように） ----------
  function load(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存不可の環境 */ }
  }

  // ---------- 設定（日数） ----------
  function defaultSettings() {
    var s = { avoidWeekend: P.avoidWeekendDefault !== false, days: {} };
    P.timings.forEach(function (t) { s.days[t.key] = t.days; });
    return s;
  }
  var settings = (function () {
    var d = defaultSettings();
    var saved = load(KEY_SETTINGS, null);
    if (saved && saved.days) {
      Object.keys(d.days).forEach(function (k) {
        if (typeof saved.days[k] === 'number') d.days[k] = saved.days[k];
      });
      if (typeof saved.avoidWeekend === 'boolean') d.avoidWeekend = saved.avoidWeekend;
    }
    return d;
  })();

  // ---------- 日付 ----------
  function parseDate(s) {
    if (!s) return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function today() { var n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
  function diffDays(a, b) { return Math.round((a - b) / 86400000); }
  function fmt(d) { return (d.getMonth() + 1) + '/' + d.getDate() + '(' + WD[d.getDay()] + ')'; }
  function fmtStamp(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }

  function timingOf(item) {
    if (!item.when) return null;
    for (var i = 0; i < P.timings.length; i++) if (P.timings[i].key === item.when) return P.timings[i];
    return null;
  }

  // 休み（土日・data.js の holidays・年末年始）かどうか
  var HOLI = {};
  (P.holidays || []).forEach(function (h) { HOLI[h] = true; });
  function ymd(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function isClosed(d) {
    if (d.getDay() === 0 || d.getDay() === 6) return true;
    if (HOLI[ymd(d)]) return true;
    var md = (d.getMonth() + 1) * 100 + d.getDate();
    return (P.yearEndClosed !== false) && (md >= 1229 || md <= 103);
  }

  // 期限日を計算（休みの日の繰り上げ・繰り下げを含む）
  function dueOf(item, txDate) {
    var t = timingOf(item);
    if (!t || !txDate) return null;
    var d = addDays(txDate, settings.days[t.key]);
    var shifted = 0; // -1 = 前の金曜に繰り上げ / +1 = 次の月曜に繰り下げ
    if (settings.avoidWeekend && item.weekday) {
      // 輸血前の作業は前の金曜へ繰り上げ、輸血後の作業（輸血後感染症検査など）は次の月曜へ繰り下げ
      var step = d < txDate ? -1 : (d > txDate ? 1 : 0);
      while (step && isClosed(d)) { d = addDays(d, step); shifted = step; }
    }
    // 規則上これより前にはできない日（例：交差適合試験は3日以内）を超えたら警告
    var tooEarly = typeof item.earliest === 'number' && diffDays(d, txDate) < item.earliest;
    return { date: d, shifted: shifted, timing: t, tooEarly: tooEarly, earliest: item.earliest };
  }

  // ---------- 症例（サーバーに保存。全員で共有） ----------
  var cases = {};
  var me = '';
  var current = newCase();

  function newCase() {
    var rnd = Math.random().toString(36).slice(2, 8);
    return { id: 'c' + Date.now().toString(36) + rnd, rev: 0, patient: '', txDate: '', kind: 'first', units: '2', checks: {} };
  }
  function shortName(email) { return (email || '').split('@')[0]; }

  function setStatus(text, bad) {
    var s = $('sync-status');
    s.textContent = text;
    s.className = 'sync-status' + (bad ? ' bad' : '');
  }
  function api(method, path, body) {
    var opt = { method: method, credentials: 'same-origin', headers: { 'X-Requested-With': 'htx' }, redirect: 'manual' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    return fetch(path, opt).then(function (r) {
      // ログインの有効期限切れ：Access のログイン画面へ飛ばされる／401
      if (r.type === 'opaqueredirect' || r.status === 401 || r.status === 403 && path === '/api/me') {
        var e = new Error('login'); e.login = true; throw e;
      }
      return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; });
    });
  }
  function loginExpired() {
    setStatus('ログインが切れました。ページを再読み込みしてください', true);
    $('relogin').hidden = false;
  }

  // ---------- 暗号化（患者ID・輸血日などは暗号文にしてから送る。合言葉・鍵はサーバーに送らない） ----------
  var key = null;
  function plainOf(c) { return { patient: c.patient, txDate: c.txDate, kind: c.kind, units: c.units }; }
  function seal(c) {   // 画面の症例 → サーバーに送る形
    return HTXCrypto.encrypt(key, plainOf(c), c.id).then(function (enc) {
      var ck = {}; Object.keys(c.checks).forEach(function (k) { ck[k] = {}; });
      return { enc: enc, checks: ck };
    });
  }
  function openCase(sc) {   // サーバーの症例 → 画面の症例（復号できなければ null）
    return HTXCrypto.decrypt(key, sc.enc, sc.id).then(function (p) {
      return { id: sc.id, rev: sc.rev, patient: String(p.patient || ''), txDate: p.txDate || '', kind: p.kind === 'repeat' ? 'repeat' : 'first', units: String(p.units || '2'), checks: sc.checks || {} };
    }).catch(function () { return null; });
  }

  // 合言葉の入力（初回は新しく決める。2台目以降は同じ合言葉を入れる）
  function askPassphrase(first, salt, check) {
    return new Promise(function (resolve) {
      var dlg = $('key-dialog'), form = $('key-form'), err = $('key-error');
      $('key-title').textContent = first ? '合言葉を決めてください（初回のみ）' : '合言葉を入力してください';
      $('key-help').textContent = first
        ? '患者ID・輸血日はこの合言葉で暗号化してから保存します。合言葉は院内の職員だけで共有し、紙で金庫などに保管してください。忘れると記録は誰にも読めなくなります。12文字以上。'
        : 'この端末で最初の1回だけ入力します。院内で共有している合言葉です。';
      $('key-pass2-row').hidden = !first;
      $('key-pass').value = ''; $('key-pass2').value = ''; err.textContent = '';
      if (!dlg.open) dlg.showModal();
      form.onsubmit = function (ev) {
        ev.preventDefault();
        var pw = $('key-pass').value;
        if (first && pw.length < 12) { err.textContent = '12文字以上にしてください'; return; }
        if (first && pw !== $('key-pass2').value) { err.textContent = '2回の入力が一致しません'; return; }
        err.textContent = '確認中…';
        HTXCrypto.deriveKey(pw, salt).then(function (k) {
          if (!first) {
            return HTXCrypto.verifyCheck(k, check).then(function (ok) {
              if (!ok) { err.textContent = '合言葉が違います'; return; }
              finish(k);
            });
          }
          return HTXCrypto.makeCheck(k).then(function (chk) {
            return api('PUT', '/api/meta', { check: chk }).then(function (r) {
              if (r.status !== 200) { err.textContent = '設定できませんでした。もう一度試してください'; return; }
              if (r.body.check === chk) return finish(k);
              // 同時に別の人が先に決めていた：その合言葉を入れてもらう
              dlg.close(); resolve(askPassphrase(false, salt, r.body.check));
            });
          });
        }).catch(function () { err.textContent = 'できませんでした。もう一度試してください'; });
      };
      function finish(k) { HTXCrypto.saveKey(k); dlg.close(); resolve(k); }
    });
  }
  function ensureKey() {
    return api('GET', '/api/meta').then(function (r) {
      if (r.status !== 200) throw new Error('meta');
      var salt = r.body.salt, check = r.body.check;
      return HTXCrypto.loadKey().then(function (k) {
        if (k && check) return HTXCrypto.verifyCheck(k, check).then(function (ok) { return ok ? k : null; });
        return null;
      }).then(function (k) { return k || askPassphrase(!check, salt, check); });
    });
  }

  var saveTimer = null, saving = false, again = false;
  function isEmptyCase(c) { return !c.patient && !c.txDate && !Object.keys(c.checks).length; }
  function persist() {
    if (isEmptyCase(current) && !current.rev) return;
    cases[current.id] = current;
    renderSaved();
    setStatus('保存中…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 400);
  }
  function flush() {
    saveTimer = null;
    if (saving) { again = true; return; }
    var c = current;                        // この時点の症例を送る
    if (isEmptyCase(c) && !c.rev) { setStatus(''); return; }
    saving = true;
    seal(c).then(function (sent) {
      return api('PUT', '/api/cases/' + c.id, { rev: c.rev || 0, case: sent });
    }).then(function (r) {
      saving = false;
      if (r.status === 200) {
        c.rev = r.body.case.rev;
        Object.keys(c.checks).forEach(function (k) { if (r.body.case.checks[k]) c.checks[k] = r.body.case.checks[k]; });
        setStatus('保存しました ' + fmtStamp(new Date().toISOString()));
        if (again) { again = false; flush(); } else render();
      } else if (r.status === 409) {
        again = false;
        alert('ほかの人が先に更新していました。最新の内容を読み込みます。\n（いまの入力は反映されていません。もう一度入力してください）');
        (r.body.case ? openCase(r.body.case) : Promise.resolve(null)).then(function (sc) {
          if (sc) cases[c.id] = sc; else delete cases[c.id];
          if (current.id === c.id) current = cases[c.id] || newCase();
          fillForm(); renderSaved(); render(); setStatus('');
        });
      } else {
        setStatus('保存できませんでした（もう一度操作してください）', true);
      }
    }).catch(function (e) {
      saving = false;
      if (e.login) loginExpired(); else setStatus('保存できませんでした。通信を確認してください', true);
    });
  }

  // 他の人の更新を30秒ごとに取り込む（入力中・保存中は触らない）
  function pull(initial) {
    return api('GET', '/api/cases').then(function (r) {
      if (r.status !== 200) throw new Error('load');
      if (saving || saveTimer) return;
      var list = r.body.cases;
      var need = list.filter(function (sc) { var lc = cases[sc.id]; return !lc || (lc.rev || 0) < sc.rev; });
      return Promise.all(need.map(openCase)).then(function (opened) {
        if (saving || saveTimer) return;           // 復号している間に入力が始まっていたら、今回は取り込まない
        var seen = {};
        list.forEach(function (sc) { seen[sc.id] = true; });
        opened.forEach(function (c) {
          if (!c) return;
          cases[c.id] = c;
          if (current.id === c.id) { current = c; if (document.activeElement !== $('patient')) fillForm(); }
        });
        Object.keys(cases).forEach(function (id) {
          if (!seen[id] && cases[id].rev) {          // 他の人が削除した
            delete cases[id];
            if (current.id === id) { current = newCase(); fillForm(); }
          }
        });
        renderSaved(); render();
        if (initial) setStatus('');
      });
    });
  }

  function applies(item) { return !item.kinds || item.kinds.indexOf(current.kind) >= 0; }

  // ---------- 画面要素 ----------
  var $ = function (id) { return document.getElementById(id); };
  var el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function dueChip(due) {
    var chip = el('span', 'due');
    if (!due) return chip;
    var rel;
    if (due.timing.days === 0) rel = '輸血当日';
    else if (due.timing.days > 0) rel = '輸血' + due.timing.days + '日後';
    else rel = '輸血' + (-due.timing.days) + '日前';
    chip.textContent = fmt(due.date) + (due.timing.days < 0 ? ' までに' : '') + '（' + rel + (due.shifted < 0 ? '・休日のため繰上げ' : (due.shifted > 0 ? '・休日のため繰下げ' : '')) + '）';
    if (due.tooEarly) {
      var w = el('span', 'warn', '⚠ 輸血日の' + (-due.earliest) + '日前より早くなります。この日に採った検体は規則上使えません。輸血日の曜日を変えるか、期限内の別の日（土日を含む）に採血してください');
      var wrap = el('span', 'due-wrap'); wrap.appendChild(chip); wrap.appendChild(w); return wrap;
    }
    return chip;
  }
  function urgency(due, done) {
    if (done || !due) return '';
    var n = diffDays(due.date, today());
    if (due.tooEarly) return 'late';
    if (n < 0) return 'late';
    if (n === 0) return 'today';
    if (n <= 2) return 'soon';
    return '';
  }

  function renderNext() {
    var box = $('next-card');
    box.innerHTML = '';
    var tx = parseDate(current.txDate);
    if (!tx) {
      box.appendChild(el('h2', null, 'まず輸血予定日を入れてください'));
      box.appendChild(el('p', 'hint', '入れると、検査・発注・準備をそれぞれ「いつまでに」行うかが表示されます。'));
      return;
    }
    if (isClosed(tx)) {
      // 製剤は金曜午後までに受け取る運用（金曜夕方にBMLへクロスマッチを提出するため）。土日・祝日・年末年始は輸血日にしない
      var prevOpen = tx;
      do { prevOpen = addDays(prevOpen, -1); } while (isClosed(prevOpen));
      box.appendChild(el('h2', 'warn', '⚠ この日は輸血予定日にできません（受け取り不可）'));
      box.appendChild(el('p', 'hint', '製剤の受け取りは金曜日の午後までです。金曜夕方にBMLへクロスマッチを提出するため、土曜・日曜・祝日は受け取れません。輸血予定日を ' + fmt(prevOpen) + ' 以前にしてください。'));
      return;
    }
    var todo = [];
    P.phases.forEach(function (ph) {
      ph.items.forEach(function (it) {
        if (!applies(it) || current.checks[it.id]) return;
        var due = dueOf(it, tx);
        if (due) todo.push({ it: it, due: due });
      });
    });
    todo.sort(function (a, b) { return a.due.date - b.due.date; });
    var n = diffDays(tx, today());
    var head = n > 0 ? '輸血まであと ' + n + ' 日' : (n === 0 ? '今日は輸血日です' : '輸血日から ' + (-n) + ' 日経過');
    box.appendChild(el('h2', null, head + '（' + fmt(tx) + '）'));
    if (!todo.length) { box.appendChild(el('p', null, '期限のある項目はすべて完了しています。')); return; }
    box.appendChild(el('p', 'hint', '次にやること（期限の近い順）'));
    var ul = el('ul', 'next-list');
    todo.slice(0, 5).forEach(function (x) {
      var li = el('li', urgency(x.due, false));
      li.appendChild(dueChip(x.due));
      li.appendChild(el('span', null, x.it.text));
      li.addEventListener('click', function () {
        var row = document.querySelector('[data-item="' + x.it.id + '"]');
        if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'center' }); row.classList.add('flash'); setTimeout(function () { row.classList.remove('flash'); }, 1200); }
      });
      ul.appendChild(li);
    });
    box.appendChild(ul);
  }

  function renderPhases() {
    var root = $('phases');
    root.innerHTML = '';
    var tx = parseDate(current.txDate);
    var total = 0, done = 0;

    P.phases.forEach(function (ph, idx) {
      var items = ph.items.filter(applies);
      if (!items.length) return;
      var sec = el('section', 'card phase');
      sec.style.setProperty('--phase', ph.color || '#4a6fa5');
      var h = el('h2', null);
      h.appendChild(el('span', 'num', String(idx + 1)));
      h.appendChild(document.createTextNode(ph.title));
      var cnt = items.filter(function (i) { return current.checks[i.id]; }).length;
      h.appendChild(el('span', 'print-tag', (current.patient || '患者未入力') + '／輸血 ' + (tx ? fmt(tx) : '日付未定')));
      h.appendChild(el('span', 'count', cnt + ' / ' + items.length));
      sec.appendChild(h);
      if (ph.note) sec.appendChild(el('p', 'phase-note', ph.note));

      var ul = el('ul', 'items');
      items.forEach(function (it) {
        total++;
        var chk = current.checks[it.id];
        if (chk) done++;
        var due = dueOf(it, tx);
        var li = el('li', 'item ' + urgency(due, !!chk) + (chk ? ' done' : ''));
        li.setAttribute('data-item', it.id);

        var lab = el('label', 'item-main');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !!chk;
        cb.addEventListener('change', function () {
          if (cb.checked) current.checks[it.id] = { by: me, at: new Date().toISOString() };
          else delete current.checks[it.id];
          persist();
          render();
        });
        lab.appendChild(cb);
        var body = el('span', 'item-body');
        var title = el('span', 'item-text', it.text);
        body.appendChild(title);
        var meta = el('span', 'item-meta');
        if (it.who) meta.appendChild(el('span', 'who', it.who));
        if (due) meta.appendChild(dueChip(due));
        if (chk) meta.appendChild(el('span', 'stamp', '✓ ' + shortName(chk.by) + ' ' + fmtStamp(chk.at)));
        body.appendChild(meta);
        lab.appendChild(body);
        lab.appendChild(el('span', 'sign-box', '実施日　　／　サイン'));
        li.appendChild(lab);

        if (it.detail && it.detail.length) {
          var det = document.createElement('details');
          det.appendChild(el('summary', null, '詳しく'));
          var dl = el('ul', 'detail');
          it.detail.forEach(function (d) { dl.appendChild(el('li', null, d)); });
          det.appendChild(dl);
          li.appendChild(det);
        }
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      root.appendChild(sec);
    });

    var pct = total ? Math.round(done / total * 100) : 0;
    $('progress').querySelector('.bar').style.width = pct + '%';
    $('progress').querySelector('span').textContent = '完了 ' + done + ' / ' + total + '（' + pct + '%）';
  }

  function renderSaved() {
    var sel = $('saved-cases');
    sel.innerHTML = '';
    var opt0 = el('option', null, '― 新規 ―'); opt0.value = ''; sel.appendChild(opt0);
    Object.keys(cases).map(function (k) { return cases[k]; })
      .sort(function (a, b) { return (b.txDate || '').localeCompare(a.txDate || ''); })
      .forEach(function (c) {
        var o = el('option', null, (c.patient || '（IDなし）') + '　' + (c.txDate || '日付未定') + '　' + (c.kind === 'first' ? '在宅で初回' : '在宅で2回目以降'));
        o.value = c.id;
        if (c.id === current.id) o.selected = true;
        sel.appendChild(o);
      });
  }

  function fillForm() {
    $('patient').value = current.patient;
    $('tx-date').value = current.txDate;
    $('units').value = current.units;
    Array.prototype.forEach.call(document.querySelectorAll('input[name=kind]'), function (r) { r.checked = r.value === current.kind; });
  }

  function renderPrintMeta() {
    var d = new Date();
    $('print-meta').textContent = '印刷日 ' + d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() +
      '　／　患者 ' + (current.patient || '未入力') + '　／　輸血予定日 ' + (current.txDate ? fmt(parseDate(current.txDate)) : '未定') +
      '　／　' + (current.kind === 'first' ? '在宅で初回' : '在宅で2回目以降') + '　' + current.units + '単位';
  }
  function render() { renderNext(); renderPhases(); renderPrintMeta(); }

  // ---------- 設定画面 ----------
  function renderSettings() {
    var box = $('settings-fields');
    box.innerHTML = '';
    P.timings.forEach(function (t) {
      var row = el('label', 'set-row');
      row.appendChild(el('span', 'set-label', t.label));
      var inp = document.createElement('input');
      inp.type = 'number'; inp.step = '1'; inp.value = settings.days[t.key];
      inp.addEventListener('change', function () {
        var v = parseInt(inp.value, 10);
        if (!isNaN(v)) { settings.days[t.key] = v; save(KEY_SETTINGS, settings); render(); }
      });
      row.appendChild(inp);
      row.appendChild(el('span', 'set-unit', '日'));
      if (t.note) row.appendChild(el('span', 'set-note', t.note));
      box.appendChild(row);
    });
    $('set-avoid-weekend').checked = settings.avoidWeekend;
  }

  // ---------- イベント ----------
  function bind() {
    $('patient').addEventListener('input', function () { current.patient = this.value; persist(); });
    $('tx-date').addEventListener('change', function () { current.txDate = this.value; persist(); render(); });
    $('units').addEventListener('change', function () { current.units = this.value; persist(); });
    Array.prototype.forEach.call(document.querySelectorAll('input[name=kind]'), function (r) {
      r.addEventListener('change', function () { if (r.checked) { current.kind = r.value; persist(); render(); } });
    });

    $('saved-cases').addEventListener('change', function () {
      current = this.value && cases[this.value] ? cases[this.value] : newCase();
      fillForm(); render();
    });
    $('btn-new').addEventListener('click', function () { current = newCase(); fillForm(); renderSaved(); render(); });
    $('btn-delete').addEventListener('click', function () {
      if (!cases[current.id]) { current = newCase(); fillForm(); render(); return; }
      if (!confirm('「' + (current.patient || 'IDなし') + '」の記録を削除します。全員の画面から消えます。よろしいですか？')) return;
      var id = current.id;
      api('DELETE', '/api/cases/' + id).then(function (r) {
        if (r.status !== 200) throw new Error('delete');
        delete cases[id];
        current = newCase(); fillForm(); renderSaved(); render();
      }).catch(function (e) { if (e.login) loginExpired(); else alert('削除できませんでした。もう一度試してください。'); });
    });
    $('btn-export').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(current, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '輸血_' + (current.patient || 'patient').replace(/[^\w぀-ヿ一-鿿-]/g, '_') + '_' + (current.txDate || 'undated') + '.json';
      document.body.appendChild(a); a.click(); a.remove();
    });
    $('file-import').addEventListener('change', function () {
      var f = this.files[0]; if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        try {
          var c = JSON.parse(r.result);
          if (!c || typeof c.checks !== 'object') throw new Error('形式が違います');
          // 読み込んだ記録は新しい症例として登録する（他の人の記録を上書きしない）
          var n = newCase();
          n.patient = String(c.patient || '').slice(0, 40); n.txDate = c.txDate || ''; n.kind = c.kind === 'repeat' ? 'repeat' : 'first';
          n.units = String(c.units || '2'); n.checks = {};
          Object.keys(c.checks || {}).forEach(function (k) { n.checks[k] = { by: me, at: new Date().toISOString() }; });
          cases[n.id] = n; current = n;
          fillForm(); renderSaved(); render(); persist();
        } catch (e) { alert('読み込めませんでした：' + e.message); }
      };
      r.readAsText(f);
      this.value = '';
    });
    window.addEventListener('beforeprint', renderPrintMeta);
    $('btn-forget-key').addEventListener('click', function () {
      if (!confirm('この端末に保存した合言葉（鍵）を消します。次に開くとき、合言葉の入力が必要になります。よろしいですか？')) return;
      HTXCrypto.clearKey().then(function () { location.reload(); });
    });
    $('btn-print').addEventListener('click', function () {
      Array.prototype.forEach.call(document.querySelectorAll('details'), function (d) { d.open = true; });
      window.print();
    });
    $('btn-settings').addEventListener('click', function () { renderSettings(); $('settings-dialog').showModal(); });
    $('set-avoid-weekend').addEventListener('change', function () { settings.avoidWeekend = this.checked; save(KEY_SETTINGS, settings); render(); });
    $('btn-settings-reset').addEventListener('click', function () {
      if (!confirm('日数を初期値に戻します。よろしいですか？')) return;
      settings = defaultSettings(); save(KEY_SETTINGS, settings); renderSettings(); render();
    });
  }

  if (P.draft === false) $('draft-notice').hidden = true;
  bind(); fillForm(); renderSaved(); render();
  setStatus('読み込み中…');
  api('GET', '/api/me').then(function (r) {
    if (r.status !== 200) throw new Error('me');
    me = r.body.email; $('whoami').textContent = shortName(me) + ' でログイン中';
    return ensureKey();
  }).then(function (k) {
    key = k;
    return pull(true);
  }).then(function () {
    setInterval(function () { pull(false).catch(function () {}); }, 30000);
  }).catch(function (e) {
    if (e.login) loginExpired(); else setStatus('サーバーに接続できません', true);
  });
})();
