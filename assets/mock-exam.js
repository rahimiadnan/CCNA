/* Mock exam (tools/mock-exam.html).
   Draws questions from every note (CCNA.data.questions), weighted by the exam domain weights in CCNA.config.
   One question at a time, no going back, countdown timer that keeps running if the page is closed.
   In-progress state: store "mock-current" (device only). Finished attempts: store "mock-exams" (exported with progress).
   Answers are added to quiz history with mode "mock" so Analytics includes them. */
(function () {
  'use strict';
  var C = window.CCNA;
  var el = C.util.el, richText = C.util.richText;
  var DOMAINS = C.config.domains;
  var DKEYS = Object.keys(DOMAINS);
  var MODES = {
    full: { label: 'Full exam', questions: 100, minutes: 120 },
    quick: { label: 'Quick exam', questions: 25, minutes: 30 }
  };
  var HISTORY_MAX = 50;
  var TARGET = C.config.analytics.strong;
  var root = document.getElementById('mock-root');
  var timerId = null;
  var byId = {};
  C.data.questions().forEach(function (q) { if (q.id) byId[q.id] = q; });

  function $(sel, r) { return (r || document).querySelector(sel); }
  function pctText(x) { return Math.round(x * 100) + '%'; }
  function fmtClock(ms) {
    var s = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return (h ? h + ':' + C.util.pad(m) : String(m)) + ':' + C.util.pad(sec);
  }
  function fmtMinutes(sec) { var m = Math.round(sec / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function history() { return C.store.get('mock-exams', []); }
  function current() { return C.store.get('mock-current', null); }

  // Largest-remainder split of n questions across domains by exam weight.
  function allocate(n) {
    var rows = DKEYS.map(function (d, i) { var exact = DOMAINS[d].weight * n; return { d: d, i: i, n: Math.floor(exact), rem: exact - Math.floor(exact) }; });
    var left = n - rows.reduce(function (s, r) { return s + r.n; }, 0);
    rows.slice().sort(function (a, b) { return b.rem - a.rem || a.i - b.i; }).slice(0, left).forEach(function (r) { r.n++; });
    var out = {};
    rows.forEach(function (r) { out[r.d] = r.n; });
    return out;
  }

  function pool() {
    var out = {};
    DKEYS.forEach(function (d) { out[d] = []; });
    Object.keys(byId).forEach(function (id) { var q = byId[id]; if (out[q.domain]) out[q.domain].push(q); });
    return out;
  }

  // Prefer questions used least often in earlier mocks; random among equals.
  function pickQuestions(mode) {
    var seen = {};
    history().forEach(function (h) { (h.items || []).forEach(function (it) { seen[it.id] = (seen[it.id] || 0) + 1; }); });
    var need = allocate(MODES[mode].questions), p = pool(), ids = [];
    DKEYS.forEach(function (d) {
      var list = shuffle(p[d].slice()).sort(function (a, b) { return (seen[a.id] || 0) - (seen[b.id] || 0); });
      list.slice(0, need[d]).forEach(function (q) { ids.push(q.id); });
    });
    return shuffle(ids);
  }

  function answerOf(q) { return (q.answer || []).map(function (k) { return String(k).toUpperCase(); }); }
  function isCorrect(q, sel) {
    var a = answerOf(q);
    return !!sel && sel.length === a.length && sel.every(function (k) { return a.indexOf(k) !== -1; });
  }

  /* ---------------- Start screen ---------------- */
  function renderStart() {
    stopTimer();
    window.onbeforeunload = null;
    root.innerHTML = '';
    var p = pool();
    var total = DKEYS.reduce(function (s, d) { return s + p[d].length; }, 0);
    var cur = current();

    if (cur) {
      var left = cur.endsAt - Date.now();
      root.appendChild(el('div', { class: 'card mock-resume' }, [
        el('h2', { text: 'Exam in progress' }),
        el('p', { text: MODES[cur.mode].label + ': question ' + (cur.idx + 1) + ' of ' + cur.ids.length + '. ' +
          (left > 0 ? fmtClock(left) + ' left on the clock.' : 'Time is up — it will be marked now.') }),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn btn-primary', text: left > 0 ? '▶ Resume' : 'See results', onclick: resume }),
          el('button', { type: 'button', class: 'btn btn-ghost', text: 'Abandon (not scored)', onclick: function () {
            if (window.confirm('Abandon this exam? It will not be scored or saved.')) { C.store.remove('mock-current'); renderStart(); }
          } })
        ])
      ]));
    }

    var rules = el('div', { class: 'card' }, [
      el('h2', { text: 'Rules (like the real exam)' }),
      el('ul', null, [
        el('li', { html: 'Questions are drawn from all <strong>' + total + '</strong> original practice questions in the notes, weighted by the official domain weights.' }),
        el('li', { html: '<strong>One question at a time. No going back</strong> once you press Next.' }),
        el('li', { html: 'Multiple-answer questions tell you how many to choose; you must choose exactly that many.' }),
        el('li', { html: 'No feedback until the end. The <strong>timer keeps running</strong> if you close the page; you can resume until it runs out.' }),
        el('li', { html: 'Unanswered questions count as wrong. Results show your score per domain, weak objectives and a full review.' }),
        el('li', { html: 'Cisco does not publish a fixed pass mark. Aim for <strong>' + pctText(TARGET) + '+</strong> here before booking.' })
      ])
    ]);
    root.appendChild(rules);

    var grid = el('div', { class: 'grid grid-2' });
    Object.keys(MODES).forEach(function (m) {
      var alloc = allocate(MODES[m].questions);
      grid.appendChild(el('div', { class: 'card mock-mode' }, [
        el('h2', { text: MODES[m].label }),
        el('p', { class: 'muted', text: MODES[m].questions + ' questions · ' + MODES[m].minutes + ' minutes' }),
        el('p', { class: 'small', text: DKEYS.map(function (d) { return d + ' ' + Math.min(alloc[d], p[d].length); }).join(' · ') }),
        el('button', { type: 'button', class: 'btn btn-primary', 'data-start': m, text: 'Start ' + MODES[m].label.toLowerCase(), disabled: !!cur, onclick: function () { start(m); } }),
        cur ? el('p', { class: 'small muted', text: 'Finish or abandon the exam in progress first.' }) : null
      ]));
    });
    root.appendChild(grid);
    root.appendChild(renderHistory());
  }

  function renderHistory() {
    var h = history();
    var wrap = el('div', { class: 'card' }, [el('h2', { text: 'Past attempts' })]);
    if (!h.length) { wrap.appendChild(el('p', { class: 'muted', text: 'No mock exams yet.' })); return wrap; }
    var tbody = el('tbody');
    h.slice().reverse().forEach(function (a, i) {
      var idx = h.length - 1 - i;
      tbody.appendChild(el('tr', null, [
        el('td', { text: a.date }),
        el('td', { text: MODES[a.mode] ? MODES[a.mode].label : a.mode }),
        el('td', null, [el('strong', { text: a.correct + ' / ' + a.total + ' (' + pctText(a.pct) + ')' })]),
        el('td', { class: 'small', text: DKEYS.map(function (d) { var o = a.byDomain[d]; return d + ' ' + (o && o.n ? pctText(o.c / o.n) : '–'); }).join(' · ') }),
        el('td', { text: fmtMinutes(a.durationSec) + (a.timeUp ? ' ⏰' : '') }),
        el('td', null, [el('button', { type: 'button', class: 'btn btn-sm', text: 'Review', onclick: function () { renderResults(history()[idx]); } })])
      ]));
    });
    wrap.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
      el('thead', null, [el('tr', null, ['Date', 'Mode', 'Score', 'By domain', 'Time', ''].map(function (t) { return el('th', { text: t }); }))]),
      tbody
    ])]));
    return wrap;
  }

  /* ---------------- Exam ---------------- */
  function start(mode) {
    var now = Date.now();
    var state = { v: 1, mode: mode, ids: pickQuestions(mode), answers: {}, idx: 0, startedAt: now, endsAt: now + MODES[mode].minutes * 60000 };
    C.store.set('mock-current', state);
    renderExam(state);
  }

  function resume() {
    var s = current();
    if (!s) { renderStart(); return; }
    if (Date.now() >= s.endsAt) finish(s, true); else renderExam(s);
  }

  function renderExam(state) {
    root.innerHTML = '';
    window.onbeforeunload = function () { return 'Your exam is still running.'; };
    var timer = el('span', { class: 'mock-timer', 'aria-label': 'Time left' });
    var counter = el('span', { class: 'mock-counter' });
    var fill = el('span');
    var bar = el('div', { class: 'mock-bar' }, [
      counter,
      el('div', { class: 'an-bar mock-progress' }, [fill]),
      timer,
      el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: 'End exam', onclick: function () {
        var s = current();
        var unanswered = s.ids.length - Object.keys(s.answers).length;
        if (window.confirm('End the exam now? ' + unanswered + ' unanswered question(s) will count as wrong.')) finish(s, false);
      } })
    ]);
    var stage = el('div', { class: 'mock-stage' });
    root.appendChild(bar);
    root.appendChild(stage);

    function tick() {
      var s = current();
      if (!s) return;
      var left = s.endsAt - Date.now();
      timer.textContent = '⏱ ' + fmtClock(left);
      timer.classList.toggle('is-low', left < 10 * 60000);
      if (left <= 0) finish(s, true);
    }
    stopTimer();
    timerId = setInterval(tick, 1000);
    tick();
    showQuestion();

    function showQuestion() {
      var s = current();
      if (!s) return;
      var q = byId[s.ids[s.idx]];
      counter.textContent = 'Question ' + (s.idx + 1) + ' of ' + s.ids.length;
      fill.style.width = (s.idx / s.ids.length * 100) + '%';
      stage.innerHTML = '';
      if (!q) { next([]); return; }
      var need = answerOf(q).length;
      var multi = q.type === 'multi' || need > 1;
      var item = el('div', { class: 'quiz-item mock-q', 'data-qid': q.id });
      if (q.exhibit) item.appendChild(el('div', { class: 'cli-block', 'data-title': 'Exhibit', 'data-copy': 'all' }, [el('pre', { text: q.exhibit })]));
      item.appendChild(el('p', { class: 'quiz-q', html: richText(q.q) }));
      if (multi) item.appendChild(el('p', { class: 'quiz-hint', text: 'Choose ' + need + '.' }));
      var ol = el('ol', { class: 'quiz-options' });
      var buttons = [];
      (q.options || []).forEach(function (opt, i) {
        var key = 'ABCDEFGH'.charAt(i);
        var btn = el('button', { type: 'button', class: 'quiz-option', 'data-key': key, 'aria-pressed': 'false' }, [
          el('span', { class: 'opt-key', text: key }), el('span', { class: 'opt-body', html: richText(opt) })
        ]);
        btn.addEventListener('click', function () { choose(key); });
        buttons.push(btn);
        ol.appendChild(el('li', { 'data-key': key }, [btn]));
      });
      item.appendChild(ol);
      var nextBtn = el('button', { type: 'button', class: 'btn btn-primary', 'data-next': '1', disabled: true,
        text: s.idx === s.ids.length - 1 ? 'Finish exam' : 'Next ›', onclick: function () { next(selected()); } });
      item.appendChild(el('div', { class: 'quiz-actions' }, [nextBtn,
        el('span', { class: 'small muted', text: 'You cannot return to this question after pressing ' + (s.idx === s.ids.length - 1 ? 'Finish' : 'Next') + '.' })]));
      stage.appendChild(item);
      // Mark as initialised so the normal quiz handler (instant grading + recording) skips it; init still sets up the exhibit block.
      item.dataset.ready = '1';
      C.init(item);

      function selected() { return buttons.filter(function (b) { return b.classList.contains('is-selected'); }).map(function (b) { return b.dataset.key; }); }
      function choose(key) {
        buttons.forEach(function (b) {
          var on = b.dataset.key === key ? (multi ? !b.classList.contains('is-selected') : true) : (multi ? b.classList.contains('is-selected') : false);
          b.classList.toggle('is-selected', on);
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        nextBtn.disabled = selected().length !== need;
      }
      document.onkeydown = function (e) {
        if (e.ctrlKey || e.altKey || e.metaKey) return;
        var k = (e.key || '').toUpperCase();
        if (k.length === 1 && k >= 'A' && k < 'ABCDEFGH'.charAt(buttons.length)) { choose(k); e.preventDefault(); }
        else if (e.key === 'Enter' && !nextBtn.disabled) { nextBtn.click(); e.preventDefault(); }
      };
      var first = buttons[0];
      if (first) first.focus({ preventScroll: true });
    }

    function next(sel) {
      var s = current();
      if (!s) return;
      if (Date.now() >= s.endsAt) { finish(s, true); return; }
      s.answers[s.ids[s.idx]] = sel;
      if (s.idx >= s.ids.length - 1) { C.store.set('mock-current', s); finish(s, false); return; }
      s.idx++;
      C.store.set('mock-current', s);
      showQuestion();
      window.scrollTo(0, 0);
    }
  }

  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } document.onkeydown = null; }

  /* ---------------- Marking ---------------- */
  function finish(state, timeUp) {
    stopTimer();
    window.onbeforeunload = null;
    if (!current()) return;
    var end = Math.min(Date.now(), state.endsAt);
    var byDomain = {};
    DKEYS.forEach(function (d) { byDomain[d] = { n: 0, c: 0 }; });
    var items = [], correct = 0, now = new Date(), recs = [];
    state.ids.forEach(function (id) {
      var q = byId[id];
      if (!q) return;
      var sel = state.answers[id] || null;
      var ok = isCorrect(q, sel);
      if (ok) correct++;
      if (byDomain[q.domain]) { byDomain[q.domain].n++; if (ok) byDomain[q.domain].c++; }
      items.push({ id: id, sel: sel, ok: ok });
      if (sel) recs.push({ qid: id, day: null, part: null, objective: q.objective || null, domain: q.domain || null, topic: q.topic || null,
        source: q.source || null, correct: ok, selected: sel, mode: 'mock', date: C.util.todayStr(now), ts: now.toISOString() });
    });
    var attempt = {
      date: C.util.todayStr(now), ts: now.toISOString(), mode: state.mode, total: items.length, correct: correct,
      pct: items.length ? correct / items.length : 0, durationSec: Math.round((end - state.startedAt) / 1000),
      timeUp: !!timeUp, byDomain: byDomain, items: items
    };
    // One write for all answers instead of 100 separate quiz.record() calls.
    if (recs.length) {
      var h = C.quiz.history().concat(recs);
      if (h.length > 10000) h = h.slice(-10000);
      C.store.set('quiz-history', h);
      C.streak.touch();
    }
    var all = history();
    all.push(attempt);
    if (all.length > HISTORY_MAX) all = all.slice(-HISTORY_MAX);
    C.store.set('mock-exams', all);
    C.store.remove('mock-current');
    if (timeUp) C.toast('⏰ Time is up — exam submitted');
    renderResults(attempt);
  }

  /* ---------------- Results ---------------- */
  function renderResults(a) {
    stopTimer();
    root.innerHTML = '';
    window.scrollTo(0, 0);
    var answered = a.items.filter(function (it) { return it.sel; }).length;
    root.appendChild(el('div', { class: 'row no-print' }, [
      el('button', { type: 'button', class: 'btn', text: '← Mock exam home', onclick: renderStart })
    ]));
    root.appendChild(el('div', { class: 'grid mock-summary' }, [
      stat('Score', a.correct + ' / ' + a.total, pctText(a.pct) + (a.pct >= TARGET ? ' ✓ on target' : ' · target ' + pctText(TARGET))),
      stat('Answered', answered + ' / ' + a.total, a.timeUp ? 'time ran out' : 'submitted'),
      stat('Time used', fmtMinutes(a.durationSec), 'of ' + MODES[a.mode].minutes + ' min'),
      stat('Date', a.date, MODES[a.mode].label)
    ]));

    var tbody = el('tbody');
    DKEYS.forEach(function (d) {
      var o = a.byDomain[d] || { n: 0, c: 0 };
      var acc = o.n ? o.c / o.n : 0;
      tbody.appendChild(el('tr', { class: 'domain-' + d.toLowerCase(), 'data-domain': d }, [
        el('td', null, [el('span', { class: 'badge-' + d.toLowerCase(), text: d }), document.createTextNode(' ' + DOMAINS[d].name)]),
        el('td', { text: Math.round(DOMAINS[d].weight * 100) + '%' }),
        el('td', { text: o.c + ' / ' + o.n }),
        el('td', null, [el('div', { class: 'an-bar', title: pctText(acc) }, [
          el('span', { style: 'width:' + (acc * 100) + '%' }),
          el('span', { class: 'an-mark', style: 'left:' + (TARGET * 100) + '%' })
        ])]),
        el('td', null, [el('strong', { text: o.n ? pctText(acc) : '–' })])
      ]));
    });
    root.appendChild(el('div', { class: 'card' }, [
      el('h2', { text: 'Score by domain' }),
      el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table mock-domains' }, [
        el('thead', null, [el('tr', null, ['Domain', 'Exam weight', 'Correct', 'Accuracy (line = target)', ''].map(function (t) { return el('th', { text: t }); }))]),
        tbody
      ])])
    ]));

    // Objectives with wrong answers, worst first, linked to their note.
    var objs = {};
    a.items.forEach(function (it) {
      var q = byId[it.id];
      if (!q || it.ok) return;
      var o = objs[q.objective] || (objs[q.objective] = { id: q.objective, wrong: 0, total: 0 });
      o.wrong++;
    });
    a.items.forEach(function (it) { var q = byId[it.id]; if (q && objs[q.objective]) objs[q.objective].total++; });
    var weak = Object.keys(objs).map(function (k) { return objs[k]; }).sort(function (x, y) { return y.wrong - x.wrong || (y.wrong / y.total) - (x.wrong / x.total); });
    var list = el('ul', { class: 'an-list mock-weak' });
    weak.slice(0, 10).forEach(function (o) {
      var obj = C.data.objective(o.id) || { title: '' };
      var href = obj.note ? '../notes/' + obj.note + '.html' : '../index.html#obj-' + o.id;
      list.appendChild(el('li', null, [
        el('span', { class: 'obj-id', text: o.id }),
        el('a', { href: href, text: obj.title }),
        el('span', { class: 'an-acc', text: o.wrong + ' wrong of ' + o.total })
      ]));
    });
    root.appendChild(el('div', { class: 'card' }, [
      el('h2', { text: 'Objectives to revise' }),
      weak.length ? list : el('p', { text: '🎉 No wrong answers. Nothing to revise from this attempt.' })
    ]));

    // Review
    var reviewList = el('div', { class: 'mock-review' });
    var filters = el('div', { class: 'obj-toolbar no-print' });
    var counts = { all: a.items.length, wrong: a.items.filter(function (i) { return !i.ok; }).length, unanswered: a.total - answered };
    ['all', 'wrong', 'unanswered'].forEach(function (f) {
      filters.appendChild(el('button', { type: 'button', class: 'btn btn-sm' + (f === 'wrong' ? ' btn-primary' : ''), 'data-filter': f,
        text: { all: 'All', wrong: 'Wrong', unanswered: 'Unanswered' }[f] + ' (' + counts[f] + ')',
        onclick: function () { applyFilter(f); } }));
    });
    a.items.forEach(function (it, i) {
      var q = byId[it.id];
      if (!q) return;
      var node = reviewItem(q, it.sel, i + 1);
      node.dataset.ok = it.ok ? '1' : '0';
      node.dataset.answered = it.sel ? '1' : '0';
      reviewList.appendChild(node);
    });
    root.appendChild(el('div', { class: 'card' }, [el('h2', { text: 'Review answers' }), filters, reviewList]));
    C.init(reviewList);
    applyFilter(counts.wrong ? 'wrong' : 'all');

    function applyFilter(f) {
      Array.prototype.forEach.call(reviewList.children, function (n) {
        n.hidden = f === 'wrong' ? n.dataset.ok === '1' : f === 'unanswered' ? n.dataset.answered === '1' : false;
      });
      Array.prototype.forEach.call(filters.children, function (b) { b.classList.toggle('btn-primary', b.dataset.filter === f); });
    }
  }

  function stat(label, value, sub) {
    return el('div', { class: 'stat' }, [el('div', { class: 'label', text: label }), el('div', { class: 'value', text: value }), el('div', { class: 'small muted', text: sub })]);
  }

  // Read-only, already-marked version of a question.
  function reviewItem(q, sel, n) {
    var item = C.renderQuestion(q);
    var answer = answerOf(q);
    var ok = isCorrect(q, sel);
    item.classList.add('is-answered', 'mock-review-item');
    item.classList.toggle('was-correct', ok);
    item.insertBefore(el('p', { class: 'small muted mock-qnum', text: 'Question ' + n }), item.firstChild);
    Array.prototype.forEach.call(item.querySelectorAll('.quiz-options > li'), function (li) {
      var key = li.dataset.key;
      var body = el('span', { class: 'opt-body' });
      while (li.firstChild) body.appendChild(li.firstChild);
      var btn = el('button', { type: 'button', class: 'quiz-option', disabled: true, 'data-key': key }, [el('span', { class: 'opt-key', text: key }), body]);
      if (sel && sel.indexOf(key) !== -1) btn.classList.add('is-selected');
      if (answer.indexOf(key) !== -1) btn.classList.add('is-correct');
      else if (sel && sel.indexOf(key) !== -1) btn.classList.add('is-wrong');
      li.appendChild(btn);
    });
    var fb = el('div', { class: 'quiz-feedback ' + (ok ? 'is-correct' : 'is-wrong'), text:
      ok ? '✓ Correct' : (sel ? '✗ You chose ' + sel.join(', ') + '. Correct answer: ' + answer.join(', ') : '— Not answered. Correct answer: ' + answer.join(', ')) });
    item.insertBefore(fb, item.querySelector('.quiz-explanation'));
    item.dataset.ready = '1';
    return item;
  }

  if (!C.data.loaded()) {
    root.appendChild(el('p', { class: 'muted', text: 'Data not loaded: run scripts/build_bundle.py.' }));
    return;
  }
  renderStart();
  window.CCNA.mock = { allocate: allocate, pool: pool, pickQuestions: pickQuestions };
})();
