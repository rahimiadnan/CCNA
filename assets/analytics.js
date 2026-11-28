/* Strengths & weaknesses analytics.
   - tools/analytics.html: full report (renderPage)
   - index.html: compact summary panel (renderSummary)
   Every quiz answer anywhere (notes, quiz tool, mock exams) is stored in ccna:quiz-history with
   its objective, domain and topic; keyword-drill results live in ccna:flashcards (Leitner);
   licensed practice-exam mistakes in ccna:practice-log + data/practice-log.json. */
(function () {
  'use strict';
  var C = window.CCNA;
  var el = C.util.el;
  var A = C.config.analytics;

  function pct(x) { return x === null || x === undefined || isNaN(x) ? '—' : Math.round(x * 100) + '%'; }
  function objTitle(id) { var o = C.data.objective(id); return o ? o.title : ''; }
  function noteFor(id) { var o = C.data.objective(id); return o && o.note && C.data.note(o.note) ? o.note : null; }
  function href(path) { return C.root + path; }

  function filterHistory(period, source) {
    var h = C.quiz.history();
    if (period && period !== 'all') {
      var d = new Date();
      d.setDate(d.getDate() - (+period) + 1);
      var from = C.util.todayStr(d);
      h = h.filter(function (r) { return r.date >= from; });
    }
    if (source && source !== 'all') h = h.filter(function (r) { return r.source === source; });
    return h;
  }

  function band(s) { var b = C.stats.band(s); return el('span', { class: 'band band-' + b, text: { strong: 'Strong', ok: 'OK', weak: 'Weak', untested: 'Not enough data' }[b] }); }
  var FLAG_TEXT = {
    overconfident: '⚠️ Overconfident: rated ✅ but scoring below ' + Math.round(A.weak * 100) + '%',
    underrated: '⬆ Better than you think: rated 😟/🤔 but scoring ' + Math.round(A.strong * 100) + '%+',
    'rated-untested': 'Rated, but fewer than ' + A.minAttempts + ' answers',
    unrated: 'Not rated yet',
    'no-data': '',
    aligned: '✓ Rating matches results'
  };
  function flag(level, s) { var f = C.stats.calibration(level, s); return el('span', { class: 'flag flag-' + f, text: FLAG_TEXT[f] }); }
  function spark(recent) {
    var s = el('span', { class: 'spark', 'aria-label': 'Last results: ' + recent.map(function (x) { return x ? 'right' : 'wrong'; }).join(', ') });
    recent.forEach(function (x) { s.appendChild(el('i', { class: x ? 'ok' : 'no' })); });
    return s;
  }
  function bar(acc, domain) {
    var b = el('div', { class: 'an-bar' + (domain ? ' domain-' + domain.toLowerCase() : ''), role: 'img', 'aria-label': 'Accuracy ' + pct(acc) });
    b.appendChild(el('span', { style: 'width:' + Math.round((acc || 0) * 100) + '%' }));
    b.appendChild(el('i', { class: 'an-mark', style: 'left:' + A.weak * 100 + '%' }));
    b.appendChild(el('i', { class: 'an-mark', style: 'left:' + A.strong * 100 + '%' }));
    return b;
  }
  function actions(id) {
    var n = noteFor(id);
    return el('span', { class: 'row' }, [
      n ? el('a', { class: 'btn btn-sm', href: href('notes/' + n + '.html'), text: '📘 Note' }) : null,
      el('a', { class: 'btn btn-sm', href: href('index.html#obj-' + id), text: '▶ Jeremy chapters' })
    ]);
  }
  function logMistakes() {
    var m = {};
    C.practiceLog.all().forEach(function (e) { if (e.objective) m[e.objective] = (m[e.objective] || 0) + 1; });
    return m;
  }
  function rankList(rows, emptyText) {
    if (!rows.length) return el('p', { class: 'muted', text: emptyText });
    return el('ul', { class: 'an-list' }, rows.map(function (s) {
      return el('li', null, [
        el('span', { class: 'obj-id', text: s.id }),
        el('span', { text: objTitle(s.id) }),
        spark(s.recent),
        el('span', { class: 'muted small', text: s.attempts + ' answers' }),
        el('span', { class: 'an-acc', text: pct(s.accuracy) }),
        actions(s.id)
      ]);
    }));
  }
  function ranked(byObj) {
    var tested = Object.keys(byObj).map(function (k) { return byObj[k]; }).filter(function (s) { return s.attempts >= A.minAttempts; });
    var weak = tested.slice().sort(function (a, b) { return a.accuracy - b.accuracy || b.attempts - a.attempts; }).filter(function (s) { return s.accuracy < A.strong; });
    var strong = tested.slice().sort(function (a, b) { return b.accuracy - a.accuracy || b.attempts - a.attempts; }).filter(function (s) { return s.accuracy >= A.weak; });
    return { tested: tested, weak: weak, strong: strong };
  }

  /* ---------------- compact summary (dashboard) ---------------- */
  function renderSummary(node) {
    node.innerHTML = '';
    var h = C.quiz.history();
    if (!h.length) {
      node.appendChild(el('p', { class: 'muted', text: 'No answers yet. Answer the practice questions in a note — your strengths and weaknesses will appear here.' }));
      node.appendChild(el('a', { class: 'btn btn-sm', href: href('tools/analytics.html'), text: '📊 Open analytics' }));
      return;
    }
    var right = h.filter(function (r) { return r.correct; }).length;
    var byObj = C.stats.byObjective(h);
    var r = ranked(byObj);
    var levels = C.objectives.all();
    var over = Object.keys(byObj).filter(function (id) { return C.stats.calibration(levels[id] && levels[id].level, byObj[id]) === 'overconfident'; });
    node.appendChild(el('div', { class: 'grid' }, [
      el('div', { class: 'stat' }, [el('span', { class: 'value', text: pct(right / h.length) }), el('span', { class: 'label', text: 'overall accuracy (' + h.length + ' answers)' })]),
      el('div', { class: 'stat' }, [el('span', { class: 'value', text: String(r.tested.length) }), el('span', { class: 'label', text: 'objectives with ' + A.minAttempts + '+ answers' })]),
      el('div', { class: 'stat' }, [el('span', { class: 'value', text: String(over.length) }), el('span', { class: 'label', text: 'overconfident objectives' })])
    ]));
    node.appendChild(el('div', { class: 'grid-2' }, [
      el('div', null, [el('h3', { text: '🔻 Weakest' }), rankList(r.weak.slice(0, 3), 'Nothing below ' + pct(A.strong) + ' yet (with ' + A.minAttempts + '+ answers).')]),
      el('div', null, [el('h3', { text: '🔺 Strongest' }), rankList(r.strong.slice(0, 3), 'Answer at least ' + A.minAttempts + ' questions per objective to see strengths.')])
    ]));
    node.appendChild(el('p', null, [el('a', { class: 'btn btn-sm btn-primary', href: href('tools/analytics.html'), text: '📊 Full analytics →' })]));
  }

  /* ---------------- full page ---------------- */
  function trendChart(daily) {
    var W = 720, H = 200, P = 30, n = daily.length, bw = (W - 2 * P) / n;
    var maxA = Math.max.apply(null, daily.map(function (d) { return d.attempts; }).concat([1]));
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('class', 'an-chart');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Answers per day (bars) and accuracy (line), last ' + n + ' days');
    function add(tag, attrs, text) { var e = document.createElementNS(NS, tag); Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); }); if (text) e.textContent = text; svg.appendChild(e); return e; }
    [0, A.weak, A.strong, 1].forEach(function (y) {
      var yy = H - P - y * (H - 2 * P);
      add('line', { x1: P, x2: W - P, y1: yy, y2: yy, style: 'stroke: var(--border); stroke-dasharray: 3 3' });
      add('text', { x: 2, y: yy + 4 }, Math.round(y * 100) + '%');
    });
    var pts = [];
    daily.forEach(function (d, i) {
      var x = P + i * bw;
      var h = d.attempts / maxA * (H - 2 * P) * 0.5;
      if (d.attempts) add('rect', { x: x + 1, y: H - P - h, width: Math.max(1, bw - 2), height: h, rx: 2, style: 'fill: rgba(var(--accent-rgb), .35)' });
      if (d.attempts) pts.push([x + bw / 2, H - P - (d.correct / d.attempts) * (H - 2 * P), d]);
      if (i % 7 === 0 || i === n - 1) add('text', { x: x, y: H - 8 }, d.date.slice(5));
    });
    if (pts.length > 1) add('polyline', { points: pts.map(function (p) { return p[0] + ',' + p[1]; }).join(' '), style: 'fill: none; stroke: var(--green); stroke-width: 2.5' });
    pts.forEach(function (p) {
      var c = add('circle', { cx: p[0], cy: p[1], r: 4, style: 'fill: var(--green)' });
      var t = document.createElementNS(NS, 'title');
      t.textContent = p[2].date + ': ' + p[2].correct + '/' + p[2].attempts + ' (' + pct(p[2].correct / p[2].attempts) + ')';
      c.appendChild(t);
    });
    return svg;
  }

  function renderPage(root) {
    var period = root.querySelector('#an-period'), source = root.querySelector('#an-source');
    var out = root.querySelector('#an-report');
    function draw() {
      out.innerHTML = '';
      var h = filterHistory(period.value, source.value);
      var all = C.quiz.history();
      if (!all.length) {
        out.appendChild(el('div', { class: 'box-tip' }, [el('p', { text: 'No answers yet. Open a deep-dive note and answer its practice and read-the-output questions — every answer is collected here.' })]));
      }
      var right = h.filter(function (r) { return r.correct; }).length;
      var byDom = C.stats.byDomain(h);
      var byObj = C.stats.byObjective(h);
      var levels = C.objectives.all();
      var r = ranked(byObj);
      var mist = logMistakes();

      // Summary
      out.appendChild(el('section', { class: 'lesson-header' }, [el('div', { class: 'grid' }, [
        el('div', { class: 'stat' }, [el('span', { class: 'value', text: String(h.length) }), el('span', { class: 'label', text: 'answers in this view' })]),
        el('div', { class: 'stat' }, [el('span', { class: 'value', text: h.length ? pct(right / h.length) : '—' }), el('span', { class: 'label', text: 'accuracy' })]),
        el('div', { class: 'stat' }, [el('span', { class: 'value', text: pct(C.stats.readiness(h)) }), el('span', { class: 'label', text: 'weighted readiness (Σ domain accuracy × weight)' })]),
        el('div', { class: 'stat' }, [el('span', { class: 'value', text: r.tested.length + ' / ' + C.data.objectives().length }), el('span', { class: 'label', text: 'objectives with ' + A.minAttempts + '+ answers' })])
      ])]));

      // Domains
      out.appendChild(el('h2', { id: 'an-domains', text: 'By exam domain' }));
      var dt = el('tbody');
      Object.keys(C.config.domains).forEach(function (d) {
        var info = C.config.domains[d], s = byDom[d];
        dt.appendChild(el('tr', { class: 'domain-' + d.toLowerCase() }, [
          el('td', null, [el('span', { class: 'badge-' + d.toLowerCase(), text: d }), ' ' + info.name]),
          el('td', { text: Math.round(info.weight * 100) + '%' }),
          el('td', { text: String(s.attempts) }),
          el('td', null, [bar(s.accuracy, d)]),
          el('td', { text: pct(s.accuracy) }),
          el('td', null, [band(s.attempts ? { attempts: s.attempts, accuracy: s.accuracy } : null)]),
          el('td', { text: s.accuracy === null ? '0%' : (s.accuracy * info.weight * 100).toFixed(1) + '%' })
        ]));
      });
      out.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
        el('thead', null, [el('tr', null, ['Domain', 'Weight', 'Answers', 'Accuracy', '', 'Band', 'Adds to readiness'].map(function (x) { return el('th', { text: x }); }))]), dt])]));
      out.appendChild(el('p', { class: 'small muted', text: 'Bands: Strong ≥ ' + pct(A.strong) + ', Weak < ' + pct(A.weak) + ' (marks on the bars). A topic needs ' + A.minAttempts + '+ answers before it is judged.' }));

      // Weak / strong
      out.appendChild(el('h2', { id: 'an-rank', text: 'Weakest and strongest objectives' }));
      out.appendChild(el('div', { class: 'grid-2' }, [
        el('div', null, [el('h3', { text: '🔻 Study these next' }), rankList(r.weak.slice(0, 10), 'No weak objectives yet.')]),
        el('div', null, [el('h3', { text: '🔺 Your strengths' }), rankList(r.strong.slice(0, 10), 'No strong objectives yet.')])
      ]));

      // Calibration
      out.appendChild(el('h2', { id: 'an-calibration', text: 'Self-rating vs results' }));
      var cal = { overconfident: [], underrated: [], 'rated-untested': [] };
      C.data.objectives().forEach(function (o) {
        var f = C.stats.calibration(levels[o.id] && levels[o.id].level, byObj[o.id]);
        if (cal[f]) cal[f].push(o);
      });
      out.appendChild(el('div', { class: 'grid' }, Object.keys(cal).map(function (k) {
        return el('div', { class: 'card' }, [el('strong', { text: FLAG_TEXT[k] }), cal[k].length
          ? el('ul', null, cal[k].map(function (o) { return el('li', null, [el('a', { href: href('index.html#obj-' + o.id), text: o.id + ' ' + o.title })]); }))
          : el('p', { class: 'muted small', text: 'None.' })]);
      })));

      // Trend
      out.appendChild(el('h2', { id: 'an-trend', text: 'Trend (last 30 days)' }));
      out.appendChild(trendChart(C.stats.daily(filterHistory('all', source.value), 30)));

      // Topics
      out.appendChild(el('h2', { id: 'an-topics', text: 'Weak topics (inside objectives)' }));
      var wt = C.stats.weakTopics(10, h);
      out.appendChild(wt.length ? el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
        el('thead', null, [el('tr', null, ['Topic', 'Domain', 'Answers', 'Wrong', 'Accuracy', 'Last wrong'].map(function (x) { return el('th', { text: x }); }))]),
        el('tbody', null, wt.map(function (t) {
          return el('tr', null, [el('td', { text: t.topic }), el('td', null, [t.domain ? el('span', { class: 'badge-' + t.domain.toLowerCase(), text: t.domain }) : '']),
            el('td', { text: String(t.attempts) }), el('td', { text: String(t.wrong) }), el('td', { text: pct(t.accuracy) }), el('td', { text: t.lastWrong || '' })]);
        }))])]) : el('p', { class: 'muted', text: 'No wrong answers in this view.' }));

      // Most missed questions
      out.appendChild(el('h2', { id: 'an-missed', text: 'Most-missed questions' }));
      var qIndex = {};
      C.data.questions().forEach(function (q) { qIndex[q.id] = q; });
      var miss = {};
      h.forEach(function (x) { if (!x.correct && x.qid) miss[x.qid] = (miss[x.qid] || 0) + 1; });
      var missed = Object.keys(miss).sort(function (a, b) { return miss[b] - miss[a]; }).slice(0, 10);
      out.appendChild(missed.length ? el('ul', { class: 'an-list' }, missed.map(function (id) {
        var q = qIndex[id];
        var link = q && q.file && C.data.note(q.file) ? href('notes/' + q.file + '.html#practice') : null;
        var qt = q ? q.q.replace(/[`*]/g, '') : '';
        return el('li', null, [el('code', { text: id }), el('span', { text: q ? q.topic + ' — ' + qt.slice(0, 90) + (qt.length > 90 ? '…' : '') : '(question no longer in bundle)' }),
          el('span', { class: 'an-acc', text: miss[id] + '× wrong' }), link ? el('a', { class: 'btn btn-sm', href: link, text: 'Retry' }) : null]);
      })) : el('p', { class: 'muted', text: 'No missed questions in this view.' }));

      // Keyword recall
      out.appendChild(el('h2', { id: 'an-recall', text: 'Keyword recall (Leitner boxes)' }));
      var fc = C.flashcards.all(), per = {};
      Object.keys(fc).forEach(function (id) {
        var s = fc[id], note = s.note || id.split(':')[0];
        var p = per[note] || (per[note] = { cards: 0, boxSum: 0, mastered: 0, due: 0, missed: 0 });
        p.cards++; p.boxSum += s.box || 0;
        if ((s.box || 0) >= 4) p.mastered++;
        if (!s.due || s.due <= C.util.todayStr()) p.due++;
        if (s.last === 'missed') p.missed++;
      });
      var keys = Object.keys(per);
      out.appendChild(keys.length ? el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
        el('thead', null, [el('tr', null, ['Note', 'Cards drilled', 'Average box (1–5)', 'Mastered (box 4–5)', 'Due today', 'Last result ✗'].map(function (x) { return el('th', { text: x }); }))]),
        el('tbody', null, keys.map(function (k) {
          var p = per[k], n = C.data.note(k);
          return el('tr', null, [el('td', null, [n ? el('a', { href: href('notes/' + k + '.html#keyword-drill'), text: n.title }) : k]), el('td', { text: String(p.cards) }),
            el('td', { text: (p.boxSum / p.cards).toFixed(1) }), el('td', { text: String(p.mastered) }), el('td', { text: String(p.due) }), el('td', { text: String(p.missed) })]);
        }))])]) : el('p', { class: 'muted', text: 'No keyword drills done yet.' }));

      // All objectives
      out.appendChild(el('h2', { id: 'an-all', text: 'All 53 objectives' }));
      var at = el('tbody');
      C.data.objectives().forEach(function (o) {
        var s = byObj[o.id], lvl = levels[o.id] && levels[o.id].level;
        at.appendChild(el('tr', { class: 'domain-' + o.domain.toLowerCase() }, [
          el('td', null, [el('a', { class: 'obj-id', href: href('index.html#obj-' + o.id), text: o.id })]),
          el('td', { text: o.title }),
          el('td', { text: lvl ? { weak: '😟', shaky: '🤔', confident: '✅' }[lvl] : '—' }),
          el('td', { text: s ? String(s.attempts) : '0' }),
          el('td', { text: s ? pct(s.accuracy) : '—' }),
          el('td', null, [s ? spark(s.recent) : '']),
          el('td', null, [band(s)]),
          el('td', null, [flag(lvl, s)]),
          el('td', { text: mist[o.id] ? String(mist[o.id]) : '' })
        ]));
      });
      out.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
        el('thead', null, [el('tr', null, ['Obj.', 'Title', 'Me', 'Answers', 'Accuracy', 'Last 10', 'Band', 'Rating check', 'Practice-log mistakes'].map(function (x) { return el('th', { text: x }); }))]), at])]));
    }
    period.addEventListener('change', draw);
    source.addEventListener('change', draw);
    draw();
  }

  function boot() {
    var s = document.getElementById('analytics-summary');
    if (s) renderSummary(s);
    var p = document.getElementById('analytics-page');
    if (p) renderPage(p);
  }
  C.analytics = { renderSummary: renderSummary, renderPage: renderPage };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
