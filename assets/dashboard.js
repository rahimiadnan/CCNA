/* Dashboard: exam objectives -> Jeremy's IT Lab videos and chapter timestamps.
   Needs data/bundle.js and assets/app.js loaded first. */
(function () {
  'use strict';
  var C = window.CCNA;
  var el = C.util.el;
  var LEVELS = [
    { id: 'weak', label: '😟 Weak' },
    { id: 'shaky', label: '🤔 Shaky' },
    { id: 'confident', label: '✅ Confident' }
  ];
  var FILTER_KEY = 'dashboard-filter';
  var fmtDuration = C.ui.fmtDuration;
  var renderVideo = C.ui.videoItem;


  function objectiveQuizStats() {
    var out = {};
    C.quiz.history().forEach(function (r) {
      if (!r.objective) return;
      var o = out[r.objective] || (out[r.objective] = { attempts: 0, correct: 0 });
      o.attempts++;
      if (r.correct) o.correct++;
    });
    return out;
  }

  function noteHref(key) { return 'notes/' + key + '.html'; }

  function renderConfidence(o) {
    var group = el('div', { class: 'conf-group', role: 'group', 'aria-label': 'My confidence for ' + o.id });
    var current = C.objectives.level(o.id);
    LEVELS.forEach(function (L) {
      var b = el('button', {
        type: 'button', class: 'conf-btn conf-' + L.id + (current === L.id ? ' is-active' : ''),
        'aria-pressed': current === L.id ? 'true' : 'false', 'data-level': L.id, text: L.label
      });
      b.addEventListener('click', function () {
        var now = C.objectives.level(o.id);
        var next = now === L.id ? null : L.id;
        C.objectives.setLevel(o.id, next);
        Array.prototype.forEach.call(group.children, function (x) {
          var on = x.dataset.level === next;
          x.classList.toggle('is-active', on);
          x.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var card = group.closest('.objective');
        card.dataset.level = next || '';
        updateDomainCounts();
        applyFilter();
      });
      group.appendChild(b);
    });
    return group;
  }

  function renderObjective(o, qstats, bp) {
    var level = C.objectives.level(o.id) || '';
    var card = el('article', {
      class: 'objective', id: 'obj-' + o.id, 'data-id': o.id, 'data-domain': o.domain,
      'data-hard': o.hard ? '1' : '', 'data-level': level,
      'data-search': (o.id + ' ' + o.title + ' ' + (o.sub || []).join(' ') + ' ' + o.videos.map(function (r) {
        var v = C.data.video(r.key); return v ? v.topic + ' ' + (r.chapters || []).map(function (i) { return v.chapters[i].title; }).join(' ') : '';
      }).join(' ')).toLowerCase()
    });
    var head = el('div', { class: 'obj-head' }, [
      el('span', { class: 'obj-id', text: o.id }),
      el('h3', { class: 'obj-title', text: o.title })
    ]);
    card.appendChild(head);

    var meta = el('div', { class: 'obj-meta' });
    if (o.hard) meta.appendChild(el('span', { class: 'hard-badge', title: 'You marked this as a hard topic', text: '🔥 Hard topic' }));
    if (o.note) {
      var hasNote = !!C.data.note(o.note);
      var title = (bp.notes[o.note] || {}).title || 'Deep-dive notes';
      meta.appendChild(hasNote
        ? el('a', { class: 'btn btn-sm btn-primary', href: noteHref(o.note), text: '📘 ' + title })
        : el('span', { class: 'muted small', text: '📘 ' + title + ' — coming soon' }));
      if (hasNote) meta.appendChild(el('a', {
        class: 'btn btn-sm', href: 'website/topics/' + o.note + '.html', text: 'Practice this topic'
      }));
    }
    var qs = qstats[o.id];
    if (qs) meta.appendChild(el('span', { class: 'small muted', text: 'Quiz: ' + qs.correct + '/' + qs.attempts + ' (' + Math.round(qs.correct / qs.attempts * 100) + '%)' }));
    meta.appendChild(renderConfidence(o));
    card.appendChild(meta);

    if (o.sub && o.sub.length) {
      card.appendChild(el('ul', { class: 'obj-sub' }, o.sub.map(function (s, i) {
        return el('li', { text: String.fromCharCode(97 + i) + '. ' + s });
      })));
    }
    if (o.verify) card.appendChild(el('p', { class: 'small muted', html: C.util.richText(o.verify) }));

    var list = el('ul', { class: 'obj-videos' });
    o.videos.forEach(function (ref) { var li = renderVideo(ref); if (li) list.appendChild(li); });
    card.appendChild(list);
    return card;
  }

  var root, blocks = {};

  function updateDomainCounts() {
    Object.keys(blocks).forEach(function (d) {
      var cards = blocks[d].querySelectorAll('.objective');
      var conf = blocks[d].querySelectorAll('.objective[data-level="confident"]').length;
      var weak = blocks[d].querySelectorAll('.objective[data-level="weak"]').length;
      blocks[d].querySelector('.dom-count').textContent = conf + '/' + cards.length + ' confident' + (weak ? ' · ' + weak + ' weak' : '');
      var bar = blocks[d].querySelector('.dom-bar > span');
      bar.style.width = (cards.length ? conf / cards.length * 100 : 0) + '%';
    });
    document.querySelectorAll('[data-stat="confident"]').forEach(function (n) {
      var c = C.stats.confidence(); n.textContent = c.confident + ' / ' + c.total;
    });
  }

  function applyFilter() {
    var f = root.querySelector('#obj-filter').value;
    var q = root.querySelector('#obj-search').value.trim().toLowerCase();
    try { localStorage.setItem('ccna:' + FILTER_KEY, f); } catch (e) { /* ignore */ }
    var shown = 0;
    root.querySelectorAll('.objective').forEach(function (card) {
      var lvl = card.dataset.level;
      var ok = f === 'all' ||
        (f === 'hard' && card.dataset.hard) ||
        (f === 'not-confident' && lvl !== 'confident') ||
        (f === 'weak' && (lvl === 'weak' || lvl === 'shaky')) ||
        (f === 'unrated' && !lvl);
      if (ok && q) ok = card.dataset.search.indexOf(q) !== -1;
      card.hidden = !ok;
      if (ok) shown++;
    });
    Object.keys(blocks).forEach(function (d) {
      var any = blocks[d].querySelector('.objective:not([hidden])');
      blocks[d].hidden = !any;
      if ((q || f !== 'all') && any) blocks[d].open = true;
    });
    root.querySelector('#obj-count').textContent = shown + ' objective' + (shown === 1 ? '' : 's');
  }

  function render() {
    root = document.getElementById('objectives');
    if (!root) return;
    var bp = C.data.blueprint();
    if (!bp.objectives || !bp.objectives.length) {
      root.appendChild(el('p', { class: 'muted', text: 'No objectives in data/bundle.js. Run scripts/build_bundle.py.' }));
      return;
    }
    var qstats = objectiveQuizStats();
    var saved = 'all';
    try { saved = localStorage.getItem('ccna:' + FILTER_KEY) || 'all'; } catch (e) { /* ignore */ }

    var filter = el('select', { id: 'obj-filter', 'aria-label': 'Filter objectives' });
    [['all', 'All objectives'], ['hard', '🔥 My hard topics'], ['weak', '😟 Weak or shaky'],
     ['not-confident', 'Not yet confident'], ['unrated', 'Not rated yet']].forEach(function (p) {
      filter.appendChild(el('option', { value: p[0], text: p[1], selected: p[0] === saved }));
    });
    var search = el('input', { id: 'obj-search', type: 'search', placeholder: 'Search topic or chapter, e.g. "DR/BDR"', 'aria-label': 'Search objectives' });
    root.appendChild(el('div', { class: 'obj-toolbar no-print' }, [
      search, filter,
      el('button', { type: 'button', class: 'btn btn-sm', 'data-expand-all': '#objectives', text: 'Expand all' }),
      el('button', { type: 'button', class: 'btn btn-sm', 'data-collapse-all': '#objectives', text: 'Collapse all' }),
      el('span', { id: 'obj-count', class: 'muted small' })
    ]));

    Object.keys(C.config.domains).forEach(function (d) {
      var info = C.config.domains[d];
      var objs = bp.objectives.filter(function (o) { return o.domain === d; });
      var block = el('details', { class: 'domain-block domain-' + d.toLowerCase(), id: 'domain-' + d.toLowerCase() });
      block.appendChild(el('summary', null, [
        el('span', { class: 'badge-' + d.toLowerCase(), text: d }),
        el('span', { class: 'dom-name', text: info.num + ' ' + info.name }),
        el('span', { class: 'muted small', text: Math.round(info.weight * 100) + '% of exam' }),
        el('span', { class: 'dom-count small' }),
        el('span', { class: 'dom-bar', 'aria-hidden': 'true' }, [el('span')])
      ]));
      objs.forEach(function (o) { block.appendChild(renderObjective(o, qstats, bp)); });
      blocks[d] = block;
      root.appendChild(block);
    });

    filter.addEventListener('change', applyFilter);
    search.addEventListener('input', applyFilter);
    C.init(root);
    updateDomainCounts();
    applyFilter();

    // Deep link: index.html#obj-3.4 opens the right domain.
    if (location.hash.indexOf('#obj-') === 0) {
      var target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (target) { target.closest('details').open = true; target.scrollIntoView(); target.classList.add('is-target'); }
    }
  }

  function renderDeepDives() {
    var box = document.getElementById('deep-dives');
    if (!box) return;
    var bp = C.data.blueprint();
    Object.keys(bp.notes || {}).forEach(function (k) {
      var n = bp.notes[k];
      var ready = !!C.data.note(k);
      var status = C.lessons.status(k);
      box.appendChild(el(ready ? 'a' : 'div', { class: 'card deep-dive' + (ready ? '' : ' is-pending'), href: ready ? noteHref(k) : null }, [
        el('strong', { text: n.title }),
        el('span', { class: 'small muted', text: 'Objectives ' + n.objectives.join(', ') }),
        el('span', { class: 'status status-' + (ready ? status : 'not-started'), text: ready ? (status === 'done' ? 'Reviewed' : status === 'in-progress' ? 'In progress' : 'Ready to read') : 'Coming soon' })
      ]));
    });
    var mega = C.data.video('mega-lab');
    if (mega) {
      var ml = document.getElementById('mega-lab');
      if (ml) {
        ml.href = mega.url;
        ml.textContent = '🧪 ' + mega.topic + ' (' + fmtDuration(mega.duration) + ')';
      }
    }
  }

  function boot() { renderDeepDives(); render(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
