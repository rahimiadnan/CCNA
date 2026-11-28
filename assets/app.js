/* =====================================================================
   CCNA 200-301 Study System — shared components and progress logic
   Vanilla JS, no dependencies. Works on file:// and on GitHub Pages.
   Lesson data comes from window.CCNA_DATA (data/bundle.js).
   Public API: window.CCNA
   ===================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------------------
     1. Config (single source of truth for the front-end)
     ------------------------------------------------------------------ */
  var CONFIG = {
    examName: 'Cisco CCNA 200-301 v1.1',
    examDate: '2026-12-25',
    studyTime: { weekday: 90, weekend: 120 }, // minutes
    playlistUrl: 'https://www.youtube.com/playlist?list=PLxbwE86jKRgMpuZuLBivzlM8s2Dk5lXBQ',
    // Analytics thresholds: accuracy bands and the minimum attempts before judging a topic.
    analytics: { strong: 0.85, weak: 0.70, minAttempts: 3 },
    domains: {
      D1: { num: '1.0', name: 'Network Fundamentals', weight: 0.20, color: 'blue' },
      D2: { num: '2.0', name: 'Network Access', weight: 0.20, color: 'green' },
      D3: { num: '3.0', name: 'IP Connectivity', weight: 0.25, color: 'purple' },
      D4: { num: '4.0', name: 'IP Services', weight: 0.10, color: 'orange' },
      D5: { num: '5.0', name: 'Security Fundamentals', weight: 0.15, color: 'red' },
      D6: { num: '6.0', name: 'Automation & Programmability', weight: 0.10, color: 'yellow' }
    }
  };

  var NS = 'ccna:';
  var PROGRESS_KEYS = ['lessons', 'selfcheck', 'quiz-history', 'flashcards', 'streak', 'objectives', 'labs', 'practice-log', 'mock-exams'];
  var PROGRESS_TYPES = { lessons: 'object', selfcheck: 'object', 'quiz-history': 'array', flashcards: 'object', streak: 'object', objectives: 'object', labs: 'object', 'practice-log': 'array', 'mock-exams': 'array' };
  // Path from the current page to the repo root, taken from this script's own src ("../assets/app.js" → "../").
  var ROOT = (function () {
    var s = document.currentScript && document.currentScript.getAttribute('src');
    return s ? s.replace(/assets\/app\.js(\?.*)?$/, '') : '';
  })();
  var CONFIDENCE_LEVELS = ['weak', 'shaky', 'confident'];
  var HISTORY_CAP = 10000;

  /* ------------------------------------------------------------------
     2. Small helpers
     ------------------------------------------------------------------ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.innerHTML = v;
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function escapeHtml(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Escape, then allow `inline code` and **bold** in data strings.
  function richText(s) {
    return escapeHtml(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[VERIFY\]/g, '<span class="verify">[VERIFY]</span>');
  }

  function pad(n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; }

  // Local date as YYYY-MM-DD (NOT toISOString, which is UTC).
  function todayStr(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function daysBetween(a, b) {
    var ms = parseDate(todayStr(b)) - parseDate(todayStr(a));
    return Math.round(ms / 86400000);
  }

  function lessonKey(day, part) {
    var k = 'day' + pad(day);
    if (part !== null && part !== undefined && part !== '' && +part > 0) k += '-p' + part;
    return k;
  }

  /* ------------------------------------------------------------------
     3. Storage (localStorage under "ccna:")
     ------------------------------------------------------------------ */
  var memoryStore = {};
  function storageOk() {
    try { var t = NS + '__t'; localStorage.setItem(t, '1'); localStorage.removeItem(t); return true; }
    catch (e) { return false; }
  }
  var HAS_LS = storageOk();

  var store = {
    get: function (key, fallback) {
      var raw = HAS_LS ? localStorage.getItem(NS + key) : memoryStore[NS + key];
      if (raw === null || raw === undefined) return fallback;
      try { return JSON.parse(raw); } catch (e) { return fallback; }
    },
    set: function (key, value) {
      var raw = JSON.stringify(value);
      if (HAS_LS) {
        try { localStorage.setItem(NS + key, raw); }
        catch (e) { toast('Could not save progress (storage full?)'); }
      } else {
        memoryStore[NS + key] = raw;
      }
      emit('ccna:change', { key: key });
    },
    remove: function (key) {
      if (HAS_LS) localStorage.removeItem(NS + key); else delete memoryStore[NS + key];
      emit('ccna:change', { key: key });
    }
  };

  function emit(name, detail) {
    try { document.dispatchEvent(new CustomEvent(name, { detail: detail })); } catch (e) { /* old browsers */ }
  }

  /* ------------------------------------------------------------------
     4. Progress model
     ------------------------------------------------------------------ */
  var streak = {
    touch: function () {
      var s = store.get('streak', { days: [], best: 0 });
      var t = todayStr();
      if (s.days.indexOf(t) === -1) {
        s.days.push(t);
        s.days.sort();
        if (s.days.length > 800) s.days = s.days.slice(-800);
      }
      s.best = Math.max(s.best || 0, streak.current(s));
      store.set('streak', s);
      return s;
    },
    // Consecutive study days ending today (or yesterday, so the streak survives until you study today).
    current: function (s) {
      s = s || store.get('streak', { days: [], best: 0 });
      var set = {};
      s.days.forEach(function (d) { set[d] = true; });
      var d = new Date();
      if (!set[todayStr(d)]) d.setDate(d.getDate() - 1);
      var n = 0;
      while (set[todayStr(d)]) { n++; d.setDate(d.getDate() - 1); }
      return n;
    },
    best: function () { var s = store.get('streak', { days: [], best: 0 }); return Math.max(s.best || 0, streak.current(s)); }
  };

  var lessons = {
    all: function () { return store.get('lessons', {}); },
    status: function (key) { var l = lessons.all()[key]; return l ? l.status : 'not-started'; },
    setStatus: function (key, status) {
      var all = lessons.all();
      var prev = all[key] || {};
      all[key] = { status: status, updated: todayStr(), started: prev.started || todayStr() };
      if (status === 'done') all[key].completed = todayStr();
      store.set('lessons', all);
      if (status === 'done') streak.touch();
    },
    // Opening a lesson page marks it in-progress (never downgrades "done").
    open: function (key) { if (lessons.status(key) === 'not-started') lessons.setStatus(key, 'in-progress'); }
  };

  var selfcheck = {
    get: function (key) { return store.get('selfcheck', {})[key] || {}; },
    set: function (key, idx, checked) {
      var all = store.get('selfcheck', {});
      all[key] = all[key] || {};
      if (checked) all[key][idx] = todayStr(); else delete all[key][idx];
      store.set('selfcheck', all);
    }
  };

  var quiz = {
    history: function () { return store.get('quiz-history', []); },
    // rec: { qid, day, part, objective, domain, topic, source, correct, selected, mode }
    record: function (rec) {
      var h = quiz.history();
      var now = new Date();
      h.push({
        qid: rec.qid || null,
        day: rec.day === undefined ? null : rec.day,
        part: rec.part === undefined ? null : rec.part,
        objective: rec.objective || null,
        domain: rec.domain || null,
        topic: rec.topic || null,
        source: rec.source || null,
        correct: !!rec.correct,
        selected: rec.selected || null,
        mode: rec.mode || 'lesson',
        date: todayStr(now),
        ts: now.toISOString()
      });
      if (h.length > HISTORY_CAP) h = h.slice(-HISTORY_CAP);
      store.set('quiz-history', h);
      streak.touch();
    },
    wrong: function () { return quiz.history().filter(function (r) { return !r.correct; }); }
  };

  // Self-rated confidence per exam objective: { "3.4": { level: "shaky", updated } }
  var objectives = {
    all: function () { return store.get('objectives', {}); },
    level: function (id) { var o = objectives.all()[id]; return o ? o.level : null; },
    setLevel: function (id, level) {
      var all = objectives.all();
      if (!level || CONFIDENCE_LEVELS.indexOf(level) === -1) delete all[id];
      else all[id] = { level: level, updated: todayStr() };
      store.set('objectives', all);
      streak.touch();
    }
  };

  var flashcards = {
    all: function () { return store.get('flashcards', {}); },
    get: function (id) { return flashcards.all()[id] || null; },
    set: function (id, state) { var a = flashcards.all(); a[id] = state; store.set('flashcards', a); }
  };

  var stats = {
    byDomain: function (history) {
      history = history || quiz.history();
      var out = {};
      Object.keys(CONFIG.domains).forEach(function (d) { out[d] = { attempts: 0, correct: 0, accuracy: null }; });
      history.forEach(function (r) {
        if (!r.domain || !out[r.domain]) return;
        out[r.domain].attempts++;
        if (r.correct) out[r.domain].correct++;
      });
      Object.keys(out).forEach(function (d) {
        var o = out[d];
        o.accuracy = o.attempts ? o.correct / o.attempts : null;
      });
      return out;
    },
    // readiness = sum(domain accuracy x domain weight); untested domains count as 0.
    readiness: function (history) {
      var by = stats.byDomain(history), sum = 0;
      Object.keys(CONFIG.domains).forEach(function (d) { sum += (by[d].accuracy || 0) * CONFIG.domains[d].weight; });
      return sum;
    },
    byTopic: function (history) {
      history = history || quiz.history();
      var map = {};
      history.forEach(function (r) {
        var t = r.topic || '(no topic)';
        var k = (r.domain || '') + '|' + t;
        var o = map[k] || (map[k] = { topic: t, domain: r.domain, day: r.day, attempts: 0, correct: 0, wrong: 0, lastWrong: null });
        o.attempts++;
        if (r.correct) o.correct++; else { o.wrong++; o.lastWrong = r.date; o.day = r.day; }
      });
      return Object.keys(map).map(function (k) { var o = map[k]; o.accuracy = o.correct / o.attempts; return o; });
    },
    weakTopics: function (n, history) {
      return stats.byTopic(history)
        .filter(function (t) { return t.wrong > 0; })
        .sort(function (a, b) { return a.accuracy - b.accuracy || b.wrong - a.wrong; })
        .slice(0, n || 5);
    },
    completion: function () {
      var map = data.courseMap();
      if (!map.length) return { done: 0, total: 0, pct: 0 };
      var all = lessons.all(), done = 0;
      map.forEach(function (v) { var s = all[lessonKey(v.day, v.part)]; if (s && s.status === 'done') done++; });
      return { done: done, total: map.length, pct: done / map.length };
    },
    daysToExam: function () { return daysBetween(new Date(), parseDate(CONFIG.examDate)); },
    // Per exam objective: attempts, accuracy, last-10 results (oldest → newest).
    byObjective: function (history) {
      history = history || quiz.history();
      var out = {};
      history.forEach(function (r) {
        if (!r.objective) return;
        var o = out[r.objective] || (out[r.objective] = { id: r.objective, domain: r.domain, attempts: 0, correct: 0, recent: [], last: null });
        o.attempts++;
        if (r.correct) o.correct++;
        o.recent.push(!!r.correct);
        if (o.recent.length > 10) o.recent.shift();
        o.last = r.date;
      });
      Object.keys(out).forEach(function (k) {
        var o = out[k];
        o.accuracy = o.correct / o.attempts;
        o.recentAccuracy = o.recent.filter(Boolean).length / o.recent.length;
      });
      return out;
    },
    // strong / ok / weak / untested for an accuracy record.
    band: function (s) {
      var A = CONFIG.analytics;
      if (!s || s.attempts < A.minAttempts) return 'untested';
      return s.accuracy >= A.strong ? 'strong' : s.accuracy < A.weak ? 'weak' : 'ok';
    },
    // Compare the learner's own rating with measured accuracy.
    calibration: function (level, s) {
      var A = CONFIG.analytics;
      if (!s || s.attempts < A.minAttempts) return level ? 'rated-untested' : 'no-data';
      if (!level) return 'unrated';
      if (level === 'confident' && s.accuracy < A.weak) return 'overconfident';
      if ((level === 'weak' || level === 'shaky') && s.accuracy >= A.strong) return 'underrated';
      return 'aligned';
    },
    daily: function (history, days) {
      history = history || quiz.history();
      var map = {};
      history.forEach(function (r) { var d = map[r.date] || (map[r.date] = { date: r.date, attempts: 0, correct: 0 }); d.attempts++; if (r.correct) d.correct++; });
      var out = [];
      var d = new Date();
      d.setDate(d.getDate() - (days || 30) + 1);
      for (var i = 0; i < (days || 30); i++) {
        var k = todayStr(d);
        out.push(map[k] || { date: k, attempts: 0, correct: 0 });
        d.setDate(d.getDate() + 1);
      }
      return out;
    },
    // Share of exam objectives rated "confident".
    confidence: function () {
      var ids = data.objectives().map(function (o) { return o.id; });
      var all = objectives.all(), n = 0;
      ids.forEach(function (id) { if (all[id] && all[id].level === 'confident') n++; });
      return { confident: n, total: ids.length, pct: ids.length ? n / ids.length : 0 };
    }
  };

  /* ------------------------------------------------------------------
     5. Data access (window.CCNA_DATA from data/bundle.js)
     ------------------------------------------------------------------ */
  var data = {
    bundle: function () { return window.CCNA_DATA || { lessons: {}, courseMap: [] }; },
    loaded: function () { return !!window.CCNA_DATA; },
    courseMap: function () { return data.bundle().courseMap || []; },
    video: function (key) {
      if (!data._videoIndex) {
        data._videoIndex = {};
        data.courseMap().forEach(function (v) { if (v.key) data._videoIndex[v.key] = v; });
      }
      return data._videoIndex[key] || null;
    },
    blueprint: function () { return data.bundle().blueprint || { objectives: [], notes: {} }; },
    objectives: function () { return data.blueprint().objectives || []; },
    objective: function (id) { return data.objectives().filter(function (o) { return o.id === id; })[0] || null; },
    lessons: function () { return data.bundle().lessons || {}; },
    notes: function () { return data.bundle().notes || {}; },
    note: function (key) { return data.notes()[key] || null; },
    // A study file is either a per-video lesson (dayXX) or a topic note (e.g. "ospf").
    lesson: function (key) { return data.lessons()[key] || data.notes()[key] || null; },
    studyFiles: function () {
      var out = {}, ls = data.lessons(), ns = data.notes();
      Object.keys(ls).forEach(function (k) { out[k] = ls[k]; });
      Object.keys(ns).forEach(function (k) { out[k] = ns[k]; });
      return out;
    },
    questions: function (filter) {
      var out = [];
      var ls = data.studyFiles();
      Object.keys(ls).forEach(function (k) {
        (ls[k].questions || []).forEach(function (q) {
          var item = Object.assign({ day: ls[k].day === undefined ? null : ls[k].day, part: ls[k].part, file: k }, q);
          if (!filter || filter(item)) out.push(item);
        });
      });
      return out;
    },
    flashcards: function (filter) {
      var out = [];
      var ls = data.studyFiles();
      Object.keys(ls).forEach(function (k) {
        (ls[k].flashcards || []).forEach(function (c, i) {
          var item = Object.assign({ id: k + '-fc' + pad(i + 1), day: ls[k].day, part: ls[k].part, domain: (ls[k].domains || [])[0] }, c);
          if (!filter || filter(item)) out.push(item);
        });
      });
      return out;
    }
  };

  /* ------------------------------------------------------------------
     6. Export / Import progress
     ------------------------------------------------------------------ */
  function exportProgress() {
    var payload = { app: 'ccna-study-system', version: 1, exported: new Date().toISOString(), data: {} };
    PROGRESS_KEYS.forEach(function (k) { var v = store.get(k, null); if (v !== null) payload.data[k] = v; });
    var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = el('a', { href: url, download: 'ccna-progress-' + todayStr() + '.json' });
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
    toast('Progress exported');
    return payload;
  }

  function validateImport(obj) {
    if (!obj || typeof obj !== 'object') return 'Not a JSON object.';
    if (obj.app !== 'ccna-study-system') return 'This file is not a CCNA progress export.';
    if (!obj.data || typeof obj.data !== 'object') return 'Missing "data" section.';
    var types = PROGRESS_TYPES;
    for (var k in obj.data) {
      if (!Object.prototype.hasOwnProperty.call(obj.data, k)) continue;
      if (!types[k]) return 'Unknown key "' + k + '".';
      var isArr = Array.isArray(obj.data[k]);
      if ((types[k] === 'array') !== isArr || typeof obj.data[k] !== 'object') return 'Wrong type for "' + k + '".';
    }
    return null;
  }

  function importProgressObject(obj) {
    var err = validateImport(obj);
    if (err) throw new Error(err);
    PROGRESS_KEYS.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(obj.data, k)) store.set(k, obj.data[k]); else store.remove(k);
    });
  }

  function importProgressFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var obj = JSON.parse(reader.result);
          var err = validateImport(obj);
          if (err) throw new Error(err);
          if (!window.confirm('Replace ALL progress on this device with the file from ' + (obj.exported || 'unknown date') + '?')) {
            resolve(false); return;
          }
          importProgressObject(obj);
          toast('Progress imported');
          resolve(true);
        } catch (e) {
          toast('Import failed: ' + e.message);
          reject(e);
        }
      };
      reader.onerror = function () { reject(reader.error); };
      reader.readAsText(file);
    });
  }

  /* ------------------------------------------------------------------
     7. UI: toast, theme
     ------------------------------------------------------------------ */
  var toastTimer;
  function toast(msg) {
    var t = $('.toast');
    if (!t) { t = el('div', { class: 'toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('is-visible'); }, 2200);
  }

  var theme = {
    get: function () {
      try { return localStorage.getItem(NS + 'theme') || 'dark'; } catch (e) { return 'dark'; }
    },
    apply: function (t) {
      document.documentElement.setAttribute('data-theme', t);
      $all('[data-theme-toggle]').forEach(function (b) {
        b.textContent = t === 'dark' ? '☀️ Light' : '🌙 Dark';
        b.setAttribute('aria-label', 'Switch to ' + (t === 'dark' ? 'light' : 'dark') + ' mode');
      });
    },
    toggle: function () {
      var t = theme.get() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(NS + 'theme', t); } catch (e) { /* ignore */ }
      theme.apply(t);
    }
  };
  theme.apply(theme.get()); // run immediately to limit flash

  /* ------------------------------------------------------------------
     8. Clipboard
     ------------------------------------------------------------------ */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    var ta = el('textarea', { style: 'position:fixed;top:-1000px;opacity:0', readonly: true });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (!ok) throw new Error('copy failed');
    return true;
  }

  /* ------------------------------------------------------------------
     9. Components
     ------------------------------------------------------------------ */

  /* .cli-block: highlight prompts + Copy button.
     Markup: <div class="cli-block" data-title="R1"><pre>R1# show ip int brief
     ...output...</pre></div>
     Copy button copies only the commands (prompt removed). data-copy="all" copies everything. */
  var PROMPT_RE = /^([A-Za-z][\w.\-]*(?:\([\w\-\/.]+\))?[#>])(\s?)(.*)$/;
  function initCli(block) {
    if (block.dataset.ready) return;
    block.dataset.ready = '1';
    var pre = $('pre', block);
    if (!pre) return;
    var raw = pre.textContent.replace(/^\n+|\s+$/g, '');
    var commands = [];
    var html = raw.split('\n').map(function (line) {
      if (/^\s*!/.test(line)) return '<span class="cli-comment">' + escapeHtml(line) + '</span>';
      var m = PROMPT_RE.exec(line);
      if (m) {
        if (m[3].trim()) commands.push(m[3]);
        return '<span class="cli-prompt">' + escapeHtml(m[1]) + '</span>' + m[2] + '<span class="cli-cmd">' + escapeHtml(m[3]) + '</span>';
      }
      return '<span class="cli-out">' + escapeHtml(line) + '</span>';
    }).join('\n');
    pre.innerHTML = html;
    if (block.dataset.title && !$('.cli-title', block)) block.insertBefore(el('div', { class: 'cli-title', text: block.dataset.title }), pre);
    var copyAll = block.dataset.copy === 'all' || !commands.length;
    var btn = el('button', { type: 'button', class: 'cli-copy', 'aria-label': 'Copy commands', text: 'Copy' });
    btn.addEventListener('click', function () {
      copyText(copyAll ? raw : commands.join('\n')).then(function () {
        btn.textContent = 'Copied ✓'; btn.classList.add('is-copied');
        setTimeout(function () { btn.textContent = 'Copy'; btn.classList.remove('is-copied'); }, 1500);
      }, function () { toast('Copy failed — select the text manually'); });
    });
    block.appendChild(btn);
  }

  /* .stepper: SVG elements carry data-step="1" or data-step="1 2 3".
     <div class="stepper"><svg>…</svg><ol class="stepper-steps"><li>Step 1…</li>…</ol></div> */
  function initStepper(st) {
    if (st.dataset.ready) return;
    st.dataset.ready = '1';
    var steps = $all('.stepper-steps > li', st);
    if (!steps.length) return;
    var n = steps.length, i = 0;
    var back = el('button', { type: 'button', class: 'btn btn-sm', text: '◀ Back' });
    var next = el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Next ▶' });
    var count = el('span', { class: 'stepper-count', 'aria-live': 'polite' });
    var dots = el('div', { class: 'stepper-dots' });
    steps.forEach(function (_, k) {
      dots.appendChild(el('button', { type: 'button', 'aria-label': 'Go to step ' + (k + 1), onclick: function () { go(k); } }));
    });
    var controls = el('div', { class: 'stepper-controls' }, [back, el('div', { class: 'row' }, [count, dots]), next]);
    st.appendChild(controls);
    var parts = $all('svg [data-step]', st);
    function go(k) {
      i = Math.max(0, Math.min(n - 1, k));
      steps.forEach(function (li, j) { li.classList.toggle('is-active', j === i); });
      $all('button', dots).forEach(function (b, j) { b.classList.toggle('is-active', j === i); });
      parts.forEach(function (p) {
        var list = p.getAttribute('data-step').split(/[\s,]+/).map(Number);
        var active = list.indexOf(i + 1) !== -1;
        var done = !active && list.some(function (s) { return s < i + 1; });
        p.classList.toggle('is-active', active);
        p.classList.toggle('is-done', done);
      });
      count.textContent = 'Step ' + (i + 1) + ' / ' + n;
      back.disabled = i === 0;
      next.disabled = i === n - 1;
    }
    back.addEventListener('click', function () { go(i - 1); });
    next.addEventListener('click', function () { go(i + 1); });
    st.tabIndex = st.tabIndex >= 0 ? st.tabIndex : 0;
    st.addEventListener('keydown', function (e) {
      if (e.target !== st) return;
      if (e.key === 'ArrowRight') { go(i + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { go(i - 1); e.preventDefault(); }
    });
    go(0);
  }

  /* .flashcard: <div class="flashcard"><div class="flashcard-inner">
       <div class="flashcard-front">Q</div><div class="flashcard-back">A</div></div></div> */
  function initFlashcard(card) {
    if (card.dataset.ready) return;
    card.dataset.ready = '1';
    card.setAttribute('role', 'button');
    card.setAttribute('aria-pressed', 'false');
    if (!card.hasAttribute('tabindex')) card.tabIndex = 0;
    function flip() {
      var on = card.classList.toggle('is-flipped');
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
      emit('ccna:flashcard-flip', { id: card.dataset.cardId || null, flipped: on });
    }
    card.addEventListener('click', function (e) { if (!e.target.closest('a, button')) flip(); });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flip(); }
    });
  }

  function renderFlashcard(c) {
    return el('div', { class: 'flashcard', 'data-card-id': c.id || null }, [
      el('div', { class: 'flashcard-inner' }, [
        el('div', { class: 'flashcard-front' }, [
          c.topic ? el('div', { class: 'fc-topic', text: c.topic }) : null,
          el('div', { class: 'fc-text', html: richText(c.q) })
        ]),
        el('div', { class: 'flashcard-back' }, [
          el('div', { class: 'fc-text', html: richText(c.a) })
        ])
      ])
    ]);
  }

  /* .quiz-item
     Static markup:
       <div class="quiz-item" data-qid="d01-q01" data-day="1" data-domain="D1" data-topic="OSI"
            data-source="Agent Practice" data-type="single" data-answer="B">
         <p class="quiz-q">Question?</p>
         <ol class="quiz-options">
           <li data-key="A">Option text <span class="opt-explain">Why A is wrong</span></li> …
         </ol>
         <div class="quiz-explanation">Full explanation</div>
       </div>
     Or render from JSON with CCNA.renderQuestion(q). */
  function renderQuestion(q, ctx) {
    ctx = ctx || {};
    var keys = 'ABCDEFGH'.split('');
    var isVideo = /video/i.test(q.source || '');
    var item = el('div', {
      class: 'quiz-item',
      'data-qid': q.id, 'data-day': q.day !== undefined ? q.day : ctx.day,
      'data-part': q.part !== undefined && q.part !== null ? q.part : null,
      'data-objective': q.objective || null,
      'data-domain': q.domain, 'data-topic': q.topic, 'data-source': q.source,
      'data-type': q.type || 'single', 'data-answer': (q.answer || []).join(',')
    });
    var meta = el('div', { class: 'quiz-meta' }, [
      el('span', { class: isVideo ? 'tag-from-video' : 'tag-agent-practice', text: isVideo ? 'From Video' : 'Agent Practice' }),
      q.domain ? el('span', { class: 'badge-' + q.domain.toLowerCase(), text: q.domain }) : null,
      q.objective ? el('span', { class: 'obj-id', text: q.objective }) : null,
      q.topic ? el('span', { text: q.topic }) : null
    ]);
    item.appendChild(meta);
    if (q.exhibit) item.appendChild(el('div', { class: 'cli-block', 'data-title': 'Exhibit', 'data-copy': 'all' }, [el('pre', { text: q.exhibit })]));
    item.appendChild(el('p', { class: 'quiz-q', html: richText(q.q) }));
    var ol = el('ol', { class: 'quiz-options' });
    (q.options || []).forEach(function (opt, i) {
      var k = keys[i];
      var expl = q.optionExplanations && q.optionExplanations[k];
      ol.appendChild(el('li', { 'data-key': k }, [
        el('span', { html: richText(opt) }),
        expl ? el('span', { class: 'opt-explain', html: richText(expl) }) : null
      ]));
    });
    item.appendChild(ol);
    if (q.explanation) item.appendChild(el('div', { class: 'quiz-explanation', html: '<strong>Explanation:</strong> ' + richText(q.explanation) }));
    return item;
  }

  function initQuizItem(item) {
    if (item.dataset.ready) return;
    item.dataset.ready = '1';
    var answer = (item.dataset.answer || '').toUpperCase().split(/[\s,]+/).filter(Boolean);
    var multi = item.dataset.type === 'multi' || answer.length > 1;
    var keys = 'ABCDEFGH';
    var lis = $all('.quiz-options > li', item);
    var buttons = [];

    if (multi && !$('.quiz-hint', item)) {
      var qEl = $('.quiz-q', item);
      var hint = el('p', { class: 'quiz-hint', text: 'Choose ' + answer.length + '. Then press Check.' });
      if (qEl) qEl.after(hint);
    }

    lis.forEach(function (li, i) {
      var key = (li.dataset.key || keys[i]).toUpperCase();
      li.dataset.key = key;
      var explain = $('.opt-explain', li);
      if (explain) explain.remove();
      var body = el('span', { class: 'opt-body' });
      while (li.firstChild) body.appendChild(li.firstChild);
      if (explain) body.appendChild(explain);
      var btn = el('button', { type: 'button', class: 'quiz-option', 'data-key': key, 'aria-pressed': 'false' }, [
        el('span', { class: 'opt-key', text: key }), body
      ]);
      li.appendChild(btn);
      buttons.push(btn);
      btn.addEventListener('click', function () {
        if (item.classList.contains('is-answered')) return;
        if (multi) {
          var on = btn.classList.toggle('is-selected');
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        } else {
          btn.classList.add('is-selected');
          grade([key]);
        }
      });
    });

    var feedback = el('div', { class: 'quiz-feedback', 'aria-live': 'polite' });
    var actions = el('div', { class: 'quiz-actions' });
    if (multi) {
      actions.appendChild(el('button', {
        type: 'button', class: 'btn btn-sm btn-primary', text: 'Check',
        onclick: function () {
          var sel = buttons.filter(function (b) { return b.classList.contains('is-selected'); }).map(function (b) { return b.dataset.key; });
          if (!sel.length) { toast('Select at least one option'); return; }
          grade(sel);
        }
      }));
    }
    var retry = el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: '↺ Try again', hidden: true, onclick: reset });
    actions.appendChild(retry);
    var expl = $('.quiz-explanation', item);
    item.insertBefore(feedback, expl || null);
    item.insertBefore(actions, expl || null);

    function grade(sel) {
      var ok = sel.length === answer.length && sel.every(function (k) { return answer.indexOf(k) !== -1; });
      item.classList.add('is-answered');
      item.classList.toggle('was-correct', ok);
      buttons.forEach(function (b) {
        b.disabled = true;
        var k = b.dataset.key;
        if (answer.indexOf(k) !== -1) b.classList.add('is-correct');
        else if (sel.indexOf(k) !== -1) b.classList.add('is-wrong');
      });
      feedback.className = 'quiz-feedback ' + (ok ? 'is-correct' : 'is-wrong');
      feedback.textContent = ok ? '✓ Correct!' : '✗ Not quite. Correct answer: ' + answer.join(', ');
      retry.hidden = false;
      $all('.btn-primary', actions).forEach(function (b) { b.hidden = true; });
      if (item.dataset.record !== 'false') {
        quiz.record({
          qid: item.dataset.qid, day: item.dataset.day ? +item.dataset.day : null,
          part: item.dataset.part ? +item.dataset.part : null,
          objective: item.dataset.objective || null,
          domain: item.dataset.domain, topic: item.dataset.topic, source: item.dataset.source,
          correct: ok, selected: sel, mode: item.dataset.mode || 'lesson'
        });
      }
      emit('ccna:answer', { item: item, correct: ok, selected: sel });
      updateScore(item.closest('[data-quiz]'));
    }

    function reset() {
      item.classList.remove('is-answered', 'was-correct');
      buttons.forEach(function (b) {
        b.disabled = false;
        b.classList.remove('is-selected', 'is-correct', 'is-wrong');
        b.setAttribute('aria-pressed', 'false');
      });
      feedback.textContent = '';
      feedback.className = 'quiz-feedback';
      retry.hidden = true;
      $all('.btn-primary', actions).forEach(function (b) { b.hidden = false; });
      updateScore(item.closest('[data-quiz]'));
    }
  }

  // Container with data-quiz gets a live ".quiz-score" counter.
  function updateScore(container) {
    if (!container) return;
    var items = $all('.quiz-item', container);
    var answered = items.filter(function (i) { return i.classList.contains('is-answered'); });
    var right = answered.filter(function (i) { return i.classList.contains('was-correct'); });
    var score = $('.quiz-score', container);
    if (!score) { score = el('div', { class: 'quiz-score', 'aria-live': 'polite' }); container.appendChild(score); }
    score.textContent = 'Score: ' + right.length + ' / ' + answered.length + ' answered (' + items.length + ' total)';
  }

  /* .calc-block: inputs with data-answer="a|b" (alternatives). A Check button is added.
     Matching ignores case and spaces. Put the worked solution in <details class="calc-solution">. */
  function normAnswer(s) { return String(s).toLowerCase().replace(/\s+/g, '').replace(/^\/(\d+)$/, '$1'); }
  function initCalc(block) {
    if (block.dataset.ready) return;
    block.dataset.ready = '1';
    var inputs = $all('input[data-answer]', block);
    if (!inputs.length) return;
    inputs.forEach(function (inp) {
      inp.setAttribute('autocomplete', 'off');
      inp.setAttribute('spellcheck', 'false');
      if (!inp.nextElementSibling || !inp.nextElementSibling.classList.contains('calc-mark')) {
        inp.after(el('span', { class: 'calc-mark', 'aria-live': 'polite' }));
      }
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') check(); });
    });
    var btn = $('[data-calc-check]', block);
    if (!btn) {
      btn = el('button', { type: 'button', class: 'btn btn-sm btn-primary', text: 'Check my answer' });
      var sol = $('.calc-solution', block);
      block.insertBefore(el('div', { class: 'quiz-actions' }, [btn]), sol || null);
    }
    btn.addEventListener('click', check);
    function check() {
      var allOk = true;
      inputs.forEach(function (inp) {
        var accepted = inp.dataset.answer.split('|').map(normAnswer);
        var ok = inp.value.trim() !== '' && accepted.indexOf(normAnswer(inp.value)) !== -1;
        allOk = allOk && ok;
        inp.classList.toggle('is-correct', ok);
        inp.classList.toggle('is-wrong', !ok);
        var mark = inp.nextElementSibling;
        mark.className = 'calc-mark ' + (ok ? 'is-correct' : 'is-wrong');
        mark.textContent = ok ? '✓' : '✗';
      });
      toast(allOk ? 'All correct — nice!' : 'Some answers are wrong. Open the solution to see each step.');
      emit('ccna:calc', { block: block, correct: allOk });
    }
  }

  /* .binary-grid: <div class="binary-grid" data-octets="192.168.1.130" data-prefix="26"></div>
     Builds one 8-bit grid per octet. Without data-prefix only the 1-bits are highlighted. */
  var BIT_VALUES = [128, 64, 32, 16, 8, 4, 2, 1];
  function initBinaryGrid(g) {
    if (g.dataset.ready || g.children.length) return;
    g.dataset.ready = '1';
    var octets = String(g.dataset.octets || g.dataset.octet || '0').split('.').map(function (x) { return parseInt(x, 10) || 0; });
    var prefix = g.dataset.prefix !== undefined ? parseInt(g.dataset.prefix, 10) : null;
    var labels = g.dataset.labels ? g.dataset.labels.split('|') : null;
    octets.forEach(function (val, oi) {
      val = Math.max(0, Math.min(255, val));
      var head = el('tr'), row = el('tr');
      BIT_VALUES.forEach(function (bv, bi) {
        var idx = oi * 8 + bi;
        var part = prefix === null ? '' : (idx < prefix ? 'is-net' : 'is-host');
        head.appendChild(el('th', { scope: 'col', class: part || null, text: String(bv) }));
        var on = (val & bv) !== 0;
        row.appendChild(el('td', { class: [on ? 'bit-on' : '', part].join(' ').trim() || null, text: on ? '1' : '0' }));
      });
      var sum = BIT_VALUES.filter(function (bv) { return val & bv; });
      g.appendChild(el('div', { class: 'octet' }, [
        el('div', { class: 'octet-label', text: labels ? labels[oi] : String(val) }),
        el('table', { 'aria-label': 'Binary of ' + val }, [el('thead', null, [head]), el('tbody', null, [row])]),
        el('div', { class: 'octet-sum', text: sum.length ? sum.join(' + ') + ' = ' + val : '0' })
      ]));
    });
    var sib = g.nextElementSibling;
    if (prefix !== null && !(sib && sib.classList.contains('binary-legend'))) {
      g.after(el('div', { class: 'binary-legend' }, [
        el('span', { class: 'lg-net', text: 'Network bits (' + prefix + ')' }),
        el('span', { class: 'lg-host', text: 'Host bits (' + (octets.length * 8 - prefix) + ')' })
      ]));
    }
  }

  /* IPv4 helpers (used by subnet-map, calc blocks and tools) */
  var ip = {
    toInt: function (s) {
      var p = String(s).trim().split('.');
      if (p.length !== 4) return null;
      var n = 0;
      for (var i = 0; i < 4; i++) {
        if (!/^\d{1,3}$/.test(p[i])) return null;
        var v = +p[i];
        if (v > 255) return null;
        n = n * 256 + v;
      }
      return n;
    },
    fromInt: function (n) { return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.'); },
    maskInt: function (prefix) { return prefix === 0 ? 0 : (0xFFFFFFFF << (32 - prefix)) >>> 0; },
    mask: function (prefix) { return ip.fromInt(ip.maskInt(prefix)); },
    prefixFromMask: function (mask) {
      var n = ip.toInt(mask);
      if (n === null) return null;
      var bits = n.toString(2);
      while (bits.length < 32) bits = '0' + bits;
      return /^1*0*$/.test(bits) ? bits.indexOf('0') === -1 ? 32 : bits.indexOf('0') : null;
    },
    wildcard: function (prefix) { return ip.fromInt((~ip.maskInt(prefix)) >>> 0); },
    // Full facts for one subnet. /31 and /32 follow RFC 3021 / host-route rules.
    subnet: function (address, prefix) {
      var a = ip.toInt(address);
      if (a === null || prefix < 0 || prefix > 32) return null;
      var m = ip.maskInt(prefix);
      var net = (a & m) >>> 0;
      var size = Math.pow(2, 32 - prefix);
      var bcast = (net + size - 1) >>> 0;
      var usable = prefix >= 31 ? (prefix === 31 ? 2 : 1) : size - 2;
      return {
        network: ip.fromInt(net), broadcast: prefix >= 31 ? null : ip.fromInt(bcast),
        first: ip.fromInt(prefix >= 31 ? net : net + 1), last: ip.fromInt(prefix >= 31 ? bcast : bcast - 1),
        mask: ip.mask(prefix), wildcard: ip.wildcard(prefix), prefix: prefix,
        size: size, usable: usable, blockSize: size > 256 ? null : size
      };
    }
  };

  /* .subnet-map auto-generation:
     <table class="subnet-map" data-base="192.168.1.0/24" data-new-prefix="26" data-highlight="192.168.1.130"></table>
     Leaves hand-written tables (with a <tbody>) alone. */
  function initSubnetMap(t) {
    if (t.dataset.ready || !t.dataset.base || $('tbody', t)) return;
    t.dataset.ready = '1';
    var parts = t.dataset.base.split('/');
    var basePrefix = +parts[1], newPrefix = +(t.dataset.newPrefix || basePrefix);
    var base = ip.subnet(parts[0], basePrefix);
    if (!base || newPrefix < basePrefix || newPrefix > 32) { t.appendChild(el('caption', { text: 'Invalid subnet-map settings' })); return; }
    var count = Math.pow(2, newPrefix - basePrefix);
    var max = +(t.dataset.max || 64);
    var hl = t.dataset.highlight ? ip.toInt(t.dataset.highlight) : null;
    t.appendChild(el('thead', null, [el('tr', null, ['#', 'Network ID', 'First usable', 'Last usable', 'Broadcast', 'Usable hosts'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]));
    var tb = el('tbody');
    var start = ip.toInt(base.network), size = Math.pow(2, 32 - newPrefix);
    for (var i = 0; i < Math.min(count, max); i++) {
      var s = ip.subnet(ip.fromInt((start + i * size) >>> 0), newPrefix);
      var netInt = ip.toInt(s.network);
      var isHl = hl !== null && hl >= netInt && hl <= netInt + size - 1;
      tb.appendChild(el('tr', { class: isHl ? 'is-highlight' : null }, [
        el('td', { text: String(i + 1) }),
        el('td', { class: 'col-net', text: s.network + '/' + newPrefix }),
        el('td', { class: 'col-first', text: s.first }),
        el('td', { class: 'col-last', text: s.last }),
        el('td', { class: 'col-bcast', text: s.broadcast || '—' }),
        el('td', { class: 'col-hosts', text: String(s.usable) })
      ]));
    }
    t.appendChild(tb);
    if (count > max) t.appendChild(el('caption', { class: 'muted small', text: 'Showing ' + max + ' of ' + count + ' subnets' }));
    if (!t.parentElement.classList.contains('table-wrap')) {
      var wrap = el('div', { class: 'table-wrap' });
      t.parentNode.insertBefore(wrap, t);
      wrap.appendChild(t);
    }
  }

  /* .progress-ring: <div class="progress-ring d3" data-value="72" data-label="Ready"></div>
     value is 0–100. Call CCNA.setRing(el, value) to update. */
  function initRing(r) {
    if (!r.dataset.ready) {
      r.dataset.ready = '1';
      var NSVG = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(NSVG, 'svg');
      svg.setAttribute('viewBox', '0 0 120 120');
      svg.setAttribute('aria-hidden', 'true');
      ['ring-track', 'ring-bar'].forEach(function (cls) {
        var c = document.createElementNS(NSVG, 'circle');
        c.setAttribute('class', cls);
        c.setAttribute('cx', '60'); c.setAttribute('cy', '60'); c.setAttribute('r', '52');
        c.setAttribute('stroke-width', '12');
        svg.appendChild(c);
      });
      r.appendChild(svg);
      r.appendChild(el('div', { class: 'ring-text' }, [el('span', { class: 'ring-value' }), el('span', { class: 'ring-label' })]));
      r.setAttribute('role', 'img');
    }
    setRing(r, r.dataset.value, r.dataset.label);
  }
  function setRing(r, value, label) {
    if (!r.dataset.ready) {
      r.dataset.value = value;
      if (label !== undefined) r.dataset.label = label;
      initRing(r);
      return;
    }
    var v = Math.max(0, Math.min(100, Number(value) || 0));
    r.dataset.value = v;
    var circ = 2 * Math.PI * 52;
    var bar = $('.ring-bar', r);
    if (bar) { bar.style.strokeDasharray = circ; bar.style.strokeDashoffset = circ * (1 - v / 100); }
    var txt = r.dataset.text !== undefined ? r.dataset.text : Math.round(v) + '%';
    $('.ring-value', r).textContent = txt;
    if (label !== undefined) { r.dataset.label = label; $('.ring-label', r).textContent = label; }
    r.setAttribute('aria-label', (r.dataset.label || 'Progress') + ': ' + txt);
  }

  /* .section-nav: <nav class="section-nav"></nav> auto-builds from h2[id] in <main>.
     Hand-written links (<a href="#id">) are kept. Highlights the section in view. */
  function slugify(s) {
    return String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'section';
  }
  function initSectionNav(nav) {
    if (nav.dataset.ready) return;
    nav.dataset.ready = '1';
    nav.setAttribute('aria-label', nav.getAttribute('aria-label') || 'On this page');
    if (!$('a', nav)) {
      var scope = document.querySelector(nav.dataset.scope || 'main') || document.body;
      var heads = $all('h2', scope).filter(function (h) { return !h.closest('.section-nav'); });
      var used = {};
      var ol = el('ol');
      heads.forEach(function (h) {
        if (!h.id) {
          var id = slugify(h.textContent), base = id, n = 2;
          while (used[id] || document.getElementById(id)) id = base + '-' + n++;
          h.id = id;
        }
        used[h.id] = true;
        ol.appendChild(el('li', null, [el('a', { href: '#' + h.id, text: h.dataset.navLabel || h.textContent })]));
      });
      nav.appendChild(el('div', { class: 'nav-title', text: 'On this page' }));
      nav.appendChild(ol);
    }
    var links = $all('a[href^="#"]', nav);
    var targets = links.map(function (a) { return document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1))); });
    function setActive(idx) {
      links.forEach(function (a, i) {
        var on = i === idx;
        a.classList.toggle('is-active', on);
        if (on) {
          a.setAttribute('aria-current', 'true');
          // keep the active chip visible in the mobile horizontal bar
          var list = a.closest('ol');
          if (list && list.scrollWidth > list.clientWidth) list.scrollLeft = a.offsetLeft - list.clientWidth / 2 + a.offsetWidth / 2;
        } else a.removeAttribute('aria-current');
      });
    }
    var ticking = false;
    function onScroll() {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(function () {
        ticking = false;
        var offset = (parseInt(getComputedStyle(document.documentElement).getPropertyValue('--header-h'), 10) || 56) + 80;
        var idx = 0;
        targets.forEach(function (t, i) { if (t && t.getBoundingClientRect().top - offset <= 0) idx = i; });
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) idx = targets.length - 1;
        setActive(idx);
      });
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    onScroll();
  }

  /* Self-check list: <ul class="self-check" data-lesson="day01"><li>I can …</li></ul>
     Plain <li> text is turned into a checkbox; state saved in ccna:selfcheck. */
  function initSelfCheck(ul) {
    if (ul.dataset.scReady) return;
    ul.dataset.scReady = '1';
    var key = ul.dataset.lesson || document.body.dataset.lesson || location.pathname;
    var saved = selfcheck.get(key);
    $all(':scope > li', ul).forEach(function (li, i) {
      var input = $('input[type="checkbox"]', li);
      if (!input) {
        var text = li.innerHTML;
        li.innerHTML = '';
        input = el('input', { type: 'checkbox' });
        li.appendChild(el('label', null, [input, el('span', { html: text })]));
      }
      input.checked = !!saved[i];
      input.addEventListener('change', function () {
        selfcheck.set(key, i, input.checked);
        if (input.checked) streak.touch();
      });
    });
  }

  /* Mark-complete button: <button data-mark-complete>Mark complete</button>
     Uses <body data-lesson="day01">. */
  function initMarkComplete(btn) {
    if (btn.dataset.ready) return;
    btn.dataset.ready = '1';
    var key = btn.dataset.lesson || document.body.dataset.lesson;
    if (!key) return;
    function render() {
      var done = lessons.status(key) === 'done';
      btn.classList.toggle('is-done', done);
      btn.textContent = done ? '✓ Completed' : 'Mark complete';
      btn.setAttribute('aria-pressed', done ? 'true' : 'false');
    }
    btn.addEventListener('click', function () {
      var done = lessons.status(key) === 'done';
      lessons.setStatus(key, done ? 'in-progress' : 'done');
      toast(done ? 'Marked as in progress' : 'Lesson completed 🎉');
      render();
    });
    render();
  }

  /* Data-driven blocks:
     <div data-render="questions" data-lesson="day01" data-source="Agent Practice"></div>
     <div data-render="flashcards" data-lesson="day01"></div>
     <ul data-render="selfcheck" data-lesson="day01"></ul>
     <div data-render="videos" data-objectives="3.4 3.5"></div>          Jeremy videos + chapter links
     <div data-render="video-quizzes" data-objectives="3.4"></div>       links to Jeremy's in-video quiz chapters */
  function fmtTime(s) {
    s = Math.max(0, Math.round(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    var mm = (h ? pad(m) : String(m)) + ':' + pad(sec);
    return h ? h + ':' + mm : mm;
  }
  function fmtDuration(s) {
    var m = Math.round((s || 0) / 60);
    return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min';
  }
  function videoLabel(v) {
    var day = v.day ? 'Day ' + v.day : 'Mega Lab';
    if (v.part) day += ' (part ' + v.part + ')';
    var suffix = v.type === 'lab' ? ' Lab' : v.type === 'extra' ? ' Extra' : '';
    return day + suffix + ' · ' + v.topic;
  }
  function typeIcon(v) { return v.type === 'lab' ? '🧪' : v.type === 'extra' ? '📎' : '🎬'; }

  // ref = { key, chapters: [chapter indices], partial }
  function videoItem(ref) {
    var v = data.video(ref.key);
    if (!v) return null;
    var li = el('li', { class: 'obj-video' });
    li.appendChild(el('div', { class: 'obj-video-head' }, [
      el('span', { class: 'obj-video-icon', 'aria-hidden': 'true', text: typeIcon(v) }),
      el('a', { href: v.url, target: '_blank', rel: 'noopener', text: videoLabel(v) }),
      el('span', { class: 'muted small', text: fmtDuration(v.duration) })
    ]));
    var chapters = (ref.chapters || []).map(function (i) { return v.chapters[i]; }).filter(Boolean);
    if (chapters.length) {
      var d = el('details', { class: 'chapters' });
      d.appendChild(el('summary', { text: chapters.length + (ref.partial ? ' relevant chapter' : ' chapter') + (chapters.length > 1 ? 's' : '') }));
      var ol = el('ol');
      chapters.forEach(function (c) {
        ol.appendChild(el('li', null, [
          el('a', { href: c.url, target: '_blank', rel: 'noopener' }, [el('span', { class: 'ts', text: fmtTime(c.t) }), ' ' + c.title])
        ]));
      });
      d.appendChild(ol);
      li.appendChild(d);
    }
    return li;
  }

  // Merge the video refs of several objectives (same video listed once, chapters combined).
  function objectiveVideoRefs(ids) {
    var order = [], byKey = {};
    ids.forEach(function (id) {
      var o = data.objective(id);
      (o ? o.videos : []).forEach(function (r) {
        if (!byKey[r.key]) { byKey[r.key] = { key: r.key, chapters: [], partial: r.partial }; order.push(r.key); }
        var m = byKey[r.key];
        m.partial = m.partial && r.partial;
        r.chapters.forEach(function (i) { if (m.chapters.indexOf(i) === -1) m.chapters.push(i); });
      });
    });
    order.forEach(function (k) { byKey[k].chapters.sort(function (a, b) { return a - b; }); });
    return order.map(function (k) { return byKey[k]; });
  }

  function initRender(node) {
    if (node.dataset.ready) return;
    node.dataset.ready = '1';
    var kind = node.dataset.render;
    if (kind === 'videos' || kind === 'video-quizzes') {
      var ids = (node.dataset.objectives || '').split(/[\s,]+/).filter(Boolean);
      var refs = objectiveVideoRefs(ids);
      if (!refs.length) { fallbackInto(node, data.loaded() ? 'no videos mapped to ' + ids.join(', ') : null); return; }
      if (kind === 'videos') {
        var ul = el('ul', { class: 'obj-videos' });
        refs.forEach(function (r) { var li = videoItem(r); if (li) ul.appendChild(li); });
        node.appendChild(ul);
      } else {
        var list = el('ul', { class: 'obj-videos' });
        refs.forEach(function (r) {
          var v = data.video(r.key);
          var qs = v ? (v.chapters || []).filter(function (c) { return /\bquiz\s*\d+\b/i.test(c.title); }) : [];
          if (!qs.length) return;
          list.appendChild(el('li', { class: 'obj-video' }, [
            el('div', { class: 'obj-video-head' }, [
              el('span', { 'aria-hidden': 'true', text: typeIcon(v) }), el('strong', { text: videoLabel(v) })
            ]),
            el('div', { class: 'row' }, qs.map(function (c) {
              return el('a', { class: 'btn btn-sm', href: c.url, target: '_blank', rel: 'noopener', text: '▶ ' + c.title + ' (' + fmtTime(c.t) + ')' });
            }))
          ]));
        });
        node.appendChild(list.children.length ? list : el('p', { class: 'muted', text: 'These videos have no quiz chapters.' }));
      }
      return;
    }
    var key = node.dataset.lesson || document.body.dataset.lesson;
    if (kind === 'practice-log') { renderPracticeLog(node, key); return; }
    if (kind === 'referenced-by') { renderReferencedBy(node, key); return; }
    var lesson = data.lesson(key);
    var R = RENDERERS[kind];
    if (!R) { fallbackInto(node, 'Unknown data-render="' + kind + '"'); return; }
    if (!lesson) { fallbackInto(node); return; }
    R(node, lesson, key);
  }

  /* ---------- Fallback when bundle data is missing ---------- */
  var MISSING = '⚠️ Data not loaded. Run build_bundle.py';
  function fallbackInto(node, detail) {
    var msg = MISSING + (detail ? ' (' + detail + ')' : '');
    var tag = node.tagName;
    var item;
    if (tag === 'UL' || tag === 'OL') item = el('li', { class: 'data-missing', role: 'status', text: msg });
    else if (tag === 'TBODY') {
      var cols = 1;
      var head = node.parentNode && node.parentNode.querySelector('thead tr');
      if (head) cols = head.children.length;
      item = el('tr', null, [el('td', { class: 'data-missing', role: 'status', colspan: String(cols), text: msg })]);
    } else item = el('p', { class: 'data-missing', role: 'status', text: msg });
    node.appendChild(item);
  }
  // A field that is absent (not just empty) means the JSON/bundle is not built correctly.
  function need(node, lesson, field) {
    if (!Array.isArray(lesson[field])) { fallbackInto(node, field + ' missing'); return null; }
    return lesson[field];
  }
  function emptyInto(node, msg) {
    var tag = node.tagName;
    if (tag === 'TBODY') {
      var head = node.parentNode && node.parentNode.querySelector('thead tr');
      node.appendChild(el('tr', null, [el('td', { class: 'muted', colspan: String(head ? head.children.length : 1), text: msg })]));
    } else node.appendChild(el(tag === 'UL' || tag === 'OL' ? 'li' : 'p', { class: 'muted', text: msg }));
  }

  // Resolve a repo-root path ("notes/stp.html#x") for the current page. Links to notes that do not
  // exist yet fall back to the objective on the dashboard.
  function rootHref(path, objective) {
    if (!path) return objective ? ROOT + 'index.html#obj-' + objective : null;
    if (/^(https?:|#)/.test(path)) return path;
    var m = /^notes\/([\w-]+)\.html/.exec(path);
    if (m && !data.note(m[1])) return objective ? ROOT + 'index.html#obj-' + objective : ROOT + 'index.html';
    return ROOT + path;
  }

  /* ---------- Simple data tables ---------- */
  var RENDERERS = {
    questions: function (node, lesson) {
      var all = need(node, lesson, 'questions');
      if (!all) return;
      var src = node.dataset.source, fmt = node.dataset.format;
      var qs = all.filter(function (q) { return (!src || q.source === src) && (!fmt || (q.format || 'standard') === fmt); });
      if (!qs.length) emptyInto(node, src === 'From Video' ? 'No end-of-video quiz questions were found in the transcript.' : 'No questions yet.');
      if (!node.hasAttribute('data-quiz')) node.setAttribute('data-quiz', '');
      qs.forEach(function (q) { node.appendChild(renderQuestion(Object.assign({ day: lesson.day === undefined ? null : lesson.day, part: lesson.part }, q))); });
    },
    flashcards: function (node, lesson, key) {
      var cards = need(node, lesson, 'flashcards');
      if (!cards) return;
      node.classList.add('flashcards');
      if (!cards.length) emptyInto(node, 'No flashcards yet.');
      cards.forEach(function (c, i) { node.appendChild(renderFlashcard(Object.assign({ id: key + '-fc' + pad(i + 1) }, c))); });
    },
    selfcheck: function (node, lesson, key) {
      var items = need(node, lesson, 'selfCheck');
      if (!items) return;
      node.classList.add('self-check');
      node.dataset.lesson = key;
      items.forEach(function (s) { node.appendChild(el('li', { html: richText(s) })); });
    },
    commands: function (node, lesson) {
      var rows = need(node, lesson, 'commands');
      if (!rows) return;
      if (!rows.length) emptyInto(node, 'No commands for this topic.');
      rows.forEach(function (c) {
        node.appendChild(el('tr', null, [el('td', null, [el('code', { text: c.cmd })]), el('td', { text: c.mode }), el('td', { html: richText(c.purpose) })]));
      });
    },
    memorize: function (node, lesson) {
      var rows = need(node, lesson, 'mustMemorize');
      if (!rows) return;
      rows.forEach(function (m) {
        var cls = m.priority === 'High' ? 'status status-in-progress' : m.priority === 'Med' ? 'status status-not-started' : 'status';
        node.appendChild(el('tr', null, [
          el('td', null, [el('strong', { html: richText(m.term) })]), el('td', { html: richText(m.meaning) }),
          el('td', { html: richText(m.trick) }), el('td', null, [el('span', { class: cls, text: m.priority })])
        ]));
      });
    },
    verify: function (node, lesson) {
      var items = need(node, lesson, 'verify');
      if (!items) return;
      if (!items.length) emptyInto(node, 'Nothing flagged for this note.');
      items.forEach(function (v) { node.appendChild(el('li', { html: richText(v) })); });
    },
    confusables: function (node, lesson) {
      var rows = need(node, lesson, 'confusables');
      if (!rows) return;
      var tb = el('tbody');
      rows.forEach(function (c) {
        var href = rootHref(c.link, c.objective);
        tb.appendChild(el('tr', null, [
          el('td', { html: richText(c.fact) }), el('td', { html: richText(c.confusedWith) }),
          el('td', { html: richText(c.difference) }),
          el('td', null, [href ? el('a', { href: href, text: c.linkText || (c.objective ? 'Objective ' + c.objective : 'Open') }) : el('span', { class: 'muted', text: '—' })])
        ]));
      });
      node.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
        el('thead', null, [el('tr', null, ["This topic's fact", 'Easily confused with', 'The difference', 'Other topic'].map(function (h) { return el('th', { scope: 'col', text: h }); }))]),
        tb
      ])]));
      if (!rows.length) emptyInto(tb, 'No confusables listed.');
    },
    prerequisites: function (node, lesson) {
      var items = need(node, lesson, 'prerequisites');
      if (!items) return;
      if (!items.length) { emptyInto(node, 'None — this is a starting topic.'); return; }
      var ul = el('ul');
      items.forEach(function (p) {
        var href = rootHref(p.link, p.objective);
        ul.appendChild(el('li', null, [
          href ? el('a', { href: href, text: p.title }) : el('strong', { text: p.title }),
          p.why ? el('span', { class: 'muted', html: ' — ' + richText(p.why) }) : null
        ]));
      });
      node.appendChild(ul);
    },
    keywords: function (node, lesson, key) { renderKeywordDrill(node, lesson, key); },
    lab: function (node, lesson, key) { renderLab(node, lesson, key); }
  };

  /* ---------- Leitner state (shared by flashcards tool and keyword drill) ---------- */
  var LEITNER_DAYS = [1, 2, 4, 7, 14];
  var leitner = {
    get: function (id) { return flashcards.get(id) || { box: 0, due: null, knew: 0, missed: 0, last: null }; },
    grade: function (id, knew, meta) {
      var s = leitner.get(id);
      s.box = knew ? Math.min(5, (s.box || 0) + 1) : 1;
      var d = new Date();
      d.setDate(d.getDate() + LEITNER_DAYS[s.box - 1]);
      s.due = todayStr(d);
      s.last = knew ? 'knew' : 'missed';
      s.updated = todayStr();
      if (knew) s.knew = (s.knew || 0) + 1; else s.missed = (s.missed || 0) + 1;
      if (meta) { s.note = meta.note; s.topic = meta.topic; s.objective = meta.objective; }
      flashcards.set(id, s);
      streak.touch();
      return s;
    },
    isDue: function (id) { var s = flashcards.get(id); return !s || !s.due || s.due <= todayStr(); }
  };

  /* ---------- Keyword drill ----------
     <div class="keyword-drill" data-render="keywords"></div>  (uses lesson.keywords)
     keyword: { id, front, back, mode: term|reverse|number|cloze|type, accept: [..], topic, hint } */
  var KD_MODES = { term: 'Term → Meaning', reverse: 'Meaning → Term', number: 'Numbers', cloze: 'Fill the blank', type: 'Type the command' };
  var TYPED_MODES = { number: 1, cloze: 1, type: 1 };
  function stripMarkup(s) { return String(s || '').replace(/`/g, '').replace(/\*\*/g, ''); }
  function normLoose(s) { return stripMarkup(s).toLowerCase().replace(/[\s.,;:!?'"()]+$/g, '').replace(/\s+/g, ' ').trim(); }
  // IOS-style abbreviation: same number of words; keyword words may be shortened to a prefix
  // (min 2 letters); arguments (numbers, addresses, interface ids) must be exact.
  function cliMatch(typed, canon) {
    var t = normLoose(typed).split(' '), c = normLoose(canon).split(' ');
    if (!t[0] || t.length !== c.length) return false;
    return c.every(function (word, i) {
      var w = t[i];
      if (/^[a-z][a-z-]*$/.test(word)) return word.indexOf(w) === 0 && w.length >= Math.min(2, word.length);
      return w === word;
    });
  }
  function keywordAnswerOk(card, typed) {
    var cands = [card.back].concat(card.accept || []);
    return cands.some(function (c) { return card.mode === 'type' ? cliMatch(typed, c) : normLoose(typed) === normLoose(c); });
  }

  function renderKeywordDrill(node, lesson, key) {
    var cards = need(node, lesson, 'keywords');
    if (!cards) return;
    node.classList.add('keyword-drill');
    if (!cards.length) { emptyInto(node, 'No keywords yet.'); return; }
    node.tabIndex = 0;
    var deck = [], idx = 0, session = {}, flipped = false;

    var modeSel = el('select', { class: 'kd-mode', 'aria-label': 'Drill mode' }, [el('option', { value: 'all', text: 'All modes' })]);
    Object.keys(KD_MODES).forEach(function (m) {
      if (cards.some(function (c) { return c.mode === m; })) modeSel.appendChild(el('option', { value: m, text: KD_MODES[m] }));
    });
    var btnMissed = el('button', { type: 'button', class: 'btn btn-sm', 'aria-pressed': 'false' });
    var btnDue = el('button', { type: 'button', class: 'btn btn-sm', 'aria-pressed': 'false' });
    var btnShuffle = el('button', { type: 'button', class: 'btn btn-sm', text: '🔀 Shuffle' });
    var score = el('span', { class: 'kd-score', 'aria-live': 'polite' });
    var barKnew = el('span', { class: 'kd-bar-knew' }), barMissed = el('span', { class: 'kd-bar-missed' });
    var meta = el('div', { class: 'kd-meta' });
    var front = el('div', { class: 'kd-front' });
    var input = el('input', { type: 'text', class: 'kd-input', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your answer' });
    var checkBtn = el('button', { type: 'submit', class: 'btn btn-sm btn-primary', text: 'Check' });
    var form = el('form', { class: 'kd-type' }, [input, checkBtn]);
    var back = el('div', { class: 'kd-back', hidden: true });
    var feedback = el('div', { class: 'kd-feedback', 'aria-live': 'polite' });
    var flipBtn = el('button', { type: 'button', class: 'btn', text: 'Show answer (Space)' });
    var knewBtn = el('button', { type: 'button', class: 'btn kd-knew', text: '✓ Knew it (1)' });
    var didntBtn = el('button', { type: 'button', class: 'btn kd-didnt', text: "✗ Didn't (2)" });
    var card = el('div', { class: 'kd-card' }, [meta, front, form, back, feedback]);

    node.appendChild(el('div', { class: 'kd-toolbar' }, [modeSel, btnMissed, btnDue, btnShuffle]));
    node.appendChild(el('div', { class: 'kd-scorebar' }, [score, el('div', { class: 'kd-bar', 'aria-hidden': 'true' }, [barKnew, barMissed])]));
    node.appendChild(card);
    node.appendChild(el('div', { class: 'kd-actions' }, [flipBtn, knewBtn, didntBtn]));
    node.appendChild(el('p', { class: 'small muted', text: 'Keys: Space = show answer · 1 = knew it · 2 = didn\'t. Results move cards between Leitner boxes (review after 1/2/4/7/14 days).' }));

    var onlyMissed = false, onlyDue = false;
    function cardId(c) { return key + ':' + c.id; }
    function isMissed(c) { var s = flashcards.get(cardId(c)); return session[c.id] === false || (session[c.id] === undefined && s && s.last === 'missed'); }
    function counts() {
      btnMissed.textContent = '❌ Only my misses (' + cards.filter(isMissed).length + ')';
      btnDue.textContent = '📅 Due today (' + cards.filter(function (c) { return leitner.isDue(cardId(c)); }).length + ')';
    }
    function build() {
      var m = modeSel.value;
      deck = cards.filter(function (c) {
        return (m === 'all' || c.mode === m) && (!onlyMissed || isMissed(c)) && (!onlyDue || leitner.isDue(cardId(c)));
      });
      idx = 0;
      session = {};
      show();
    }
    function updateScore() {
      var k = 0, x = 0;
      Object.keys(session).forEach(function (id) { if (session[id]) k++; else x++; });
      var total = deck.length || 1;
      score.textContent = k + ' ✓ · ' + x + ' ✗ · ' + Math.max(0, deck.length - k - x) + ' left';
      barKnew.style.width = (k / total * 100) + '%';
      barMissed.style.width = (x / total * 100) + '%';
      counts();
    }
    function show() {
      flipped = false;
      back.hidden = true;
      feedback.textContent = '';
      feedback.className = 'kd-feedback';
      input.value = '';
      input.className = 'kd-input';
      updateScore();
      if (idx >= deck.length) {
        meta.textContent = '';
        var k = Object.keys(session).filter(function (id) { return session[id]; }).length;
        front.innerHTML = deck.length
          ? '<strong>Round done: ' + k + ' / ' + deck.length + ' known.</strong> Press Shuffle to go again, or drill only your misses.'
          : 'No cards match this filter.';
        form.hidden = true;
        [flipBtn, knewBtn, didntBtn].forEach(function (b) { b.disabled = true; });
        return;
      }
      [flipBtn, knewBtn, didntBtn].forEach(function (b) { b.disabled = false; });
      var c = deck[idx];
      var st = leitner.get(cardId(c));
      meta.textContent = KD_MODES[c.mode] + (c.topic ? ' · ' + c.topic : '') + ' · card ' + (idx + 1) + '/' + deck.length + (st.box ? ' · box ' + st.box : ' · new');
      front.innerHTML = richText(c.front);
      form.hidden = !TYPED_MODES[c.mode];
      back.innerHTML = '<strong>Answer:</strong> ' + richText(c.back) + (c.hint ? '<div class="kd-hint">🧠 ' + richText(c.hint) + '</div>' : '');
    }
    function flip() { if (idx < deck.length) { flipped = true; back.hidden = false; } }
    function grade(knew) {
      if (idx >= deck.length) return;
      var c = deck[idx];
      leitner.grade(cardId(c), knew, { note: key, topic: c.topic, objective: (lesson.objectives || [])[0] });
      session[c.id] = knew;
      idx++;
      show();
      node.focus({ preventScroll: true });
    }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (idx >= deck.length) return;
      var ok = keywordAnswerOk(deck[idx], input.value);
      input.className = 'kd-input ' + (ok ? 'is-correct' : 'is-wrong');
      feedback.className = 'kd-feedback ' + (ok ? 'is-correct' : 'is-wrong');
      feedback.textContent = ok ? '✓ Correct — press 1 (or ✓ Knew it)' : '✗ Not quite — check the answer, then press 2';
      flip();
      (ok ? knewBtn : didntBtn).focus();
    });
    flipBtn.addEventListener('click', flip);
    knewBtn.addEventListener('click', function () { grade(true); });
    didntBtn.addEventListener('click', function () { grade(false); });
    modeSel.addEventListener('change', build);
    btnShuffle.addEventListener('click', function () {
      build();
      for (var i = deck.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = deck[i]; deck[i] = deck[j]; deck[j] = t; }
      show();
    });
    btnMissed.addEventListener('click', function () { onlyMissed = !onlyMissed; btnMissed.setAttribute('aria-pressed', String(onlyMissed)); build(); });
    btnDue.addEventListener('click', function () { onlyDue = !onlyDue; btnDue.setAttribute('aria-pressed', String(onlyDue)); build(); });
    node.addEventListener('keydown', function (e) {
      if (e.target === input || e.target.tagName === 'SELECT') return;
      if (e.key === ' ') { e.preventDefault(); flip(); }
      else if (e.key === '1') { e.preventDefault(); grade(true); }
      else if (e.key === '2') { e.preventDefault(); grade(false); }
    });
    build();
  }

  /* ---------- Mini lab ----------
     lab: { objective, time, devices:[{name, role, interfaces:[{name, ip, connectsTo, notes}]}], tasks:[..],
            solution:{R1:"config"}, verify:[{cmd, expect, proves}], breakFix:[{fault, symptom, fix}] } */
  var labs = {
    get: function (key) { return store.get('labs', {})[key] || { tasks: {}, breakfix: {} }; },
    set: function (key, part, i, on) {
      var all = store.get('labs', {});
      var l = all[key] || { tasks: {}, breakfix: {} };
      l[part] = l[part] || {};
      if (on) l[part][i] = todayStr(); else delete l[part][i];
      all[key] = l;
      store.set('labs', all);
      if (on) streak.touch();
    }
  };
  function renderLab(node, lesson, key) {
    var lab = lesson.lab;
    if (!lab || typeof lab !== 'object') { fallbackInto(node, 'lab missing'); return; }
    node.classList.add('mini-lab');
    var saved = labs.get(key);
    var progress = el('p', { class: 'lab-progress', 'aria-live': 'polite' });
    var boxes = [];
    function check(part, i, labelHtml) {
      var input = el('input', { type: 'checkbox' });
      input.checked = !!(saved[part] && saved[part][i]);
      input.addEventListener('change', function () { labs.set(key, part, i, input.checked); updateProgress(); });
      boxes.push(input);
      return el('label', { class: 'lab-check' }, [input, el('span', { html: labelHtml })]);
    }
    function updateProgress() {
      var done = boxes.filter(function (b) { return b.checked; }).length;
      progress.textContent = 'Lab checklist: ' + done + ' / ' + boxes.length + ' done';
    }

    node.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [el('tbody', null, [
      el('tr', null, [el('th', { scope: 'row', text: 'Objective' }), el('td', { html: richText(lab.objective || '') })]),
      el('tr', null, [el('th', { scope: 'row', text: 'Time' }), el('td', { text: lab.time || '20–40 min' })]),
      el('tr', null, [el('th', { scope: 'row', text: 'Devices' }), el('td', { text: (lab.devices || []).map(function (d) { return d.name + (d.role ? ' (' + d.role + ')' : ''); }).join(', ') })])
    ])])]));

    node.appendChild(el('h3', { text: 'Addressing table' }));
    var at = el('tbody');
    (lab.devices || []).forEach(function (d) {
      (d.interfaces || []).forEach(function (itf) {
        at.appendChild(el('tr', null, [el('td', { text: d.name }), el('td', { text: itf.name }), el('td', null, [el('code', { text: itf.ip })]),
          el('td', { text: itf.connectsTo || '' }), el('td', { html: richText(itf.notes || '') })]));
      });
    });
    node.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
      el('thead', null, [el('tr', null, ['Device', 'Interface', 'IP / prefix', 'Connects to', 'Notes'].map(function (h) { return el('th', { text: h }); }))]), at])]));

    node.appendChild(el('h3', { text: 'Tasks (no commands — work them out)' }));
    var ol = el('ol', { class: 'lab-tasks' });
    (lab.tasks || []).forEach(function (t, i) { ol.appendChild(el('li', null, [check('tasks', i, richText(t))])); });
    node.appendChild(ol);

    node.appendChild(el('h3', { text: 'Solution (open one device at a time)' }));
    Object.keys(lab.solution || {}).forEach(function (dev) {
      node.appendChild(el('details', { class: 'collapsible' }, [
        el('summary', { text: 'Solution — ' + dev }),
        el('div', { class: 'cli-block', 'data-title': dev, 'data-copy': 'all' }, [el('pre', { text: lab.solution[dev] })])
      ]));
    });

    node.appendChild(el('h3', { text: 'Verification' }));
    var vt = el('tbody');
    (lab.verify || []).forEach(function (v) {
      vt.appendChild(el('tr', null, [el('td', null, [el('code', { text: v.cmd })]), el('td', null, [el('pre', { class: 'lab-expect', text: v.expect })]), el('td', { html: richText(v.proves) })]));
    });
    node.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
      el('thead', null, [el('tr', null, ['Command', 'Expected output', 'What proves success'].map(function (h) { return el('th', { text: h }); }))]), vt])]));

    node.appendChild(el('h3', { text: 'Break-Fix challenge' }));
    var bf = el('div', { class: 'lab-breakfix' });
    (lab.breakFix || []).forEach(function (b, i) {
      bf.appendChild(el('div', { class: 'card' }, [
        el('p', null, [el('strong', { text: 'Fault ' + (i + 1) + ': ' }), el('span', { html: richText(b.fault) })]),
        el('p', null, [el('strong', { text: 'Symptom: ' }), el('span', { html: richText(b.symptom) })]),
        el('details', { class: 'collapsible' }, [el('summary', { text: 'Show the fix' }), el('div', { html: richText(b.fix) })]),
        check('breakfix', i, 'I found and fixed it')
      ]));
    });
    node.appendChild(bf);
    node.appendChild(progress);
    updateProgress();
  }

  /* ---------- Binary walkthrough ----------
     <div class="binary-walk" data-ip="10.0.12.1" data-prefix="30" data-tasks="wildcard network broadcast inrange" data-test-ip="10.0.12.3"></div>
     Builds 6 reveal-one-at-a-time steps. Binary and decimal-shortcut answers are computed separately and compared. */
  function bitCells(n, opts) {
    opts = opts || {};
    var wrap = el('div', { class: 'bw-row' });
    if (opts.label) wrap.appendChild(el('span', { class: 'bw-label', text: opts.label }));
    for (var o = 0; o < 4; o++) {
      var oct = el('span', { class: 'bw-octet' });
      for (var b = 7; b >= 0; b--) {
        var pos = o * 8 + (7 - b);
        var bit = (n >>> (31 - pos)) & 1;
        var changed = opts.changed !== undefined && ((opts.changed >>> (31 - pos)) & 1);
        oct.appendChild(el('span', { class: 'bw-bit ' + (bit ? 'b1' : 'b0') + (changed ? ' chg' : '') + (opts.prefix !== undefined && pos === opts.prefix - 1 ? ' edge' : ''), text: String(bit) }));
      }
      wrap.appendChild(oct);
      if (o < 3) wrap.appendChild(el('span', { class: 'bw-dot', text: '.' }));
    }
    wrap.appendChild(el('span', { class: 'bw-dec', text: '= ' + ip.fromInt(n) }));
    return wrap;
  }
  function octetSum(v) {
    var parts = BIT_VALUES.filter(function (b) { return v & b; });
    return parts.length ? parts.join(' + ') + ' = ' + v : '0 (no 1-bits)';
  }
  function initBinaryWalk(w) {
    if (w.dataset.ready) return;
    w.dataset.ready = '1';
    var addr = ip.toInt(w.dataset.ip), prefix = parseInt(w.dataset.prefix, 10);
    if (addr === null || isNaN(prefix) || prefix < 0 || prefix > 32) { w.appendChild(el('p', { class: 'data-missing', text: '⚠️ binary-walk needs valid data-ip and data-prefix' })); return; }
    var tasks = (w.dataset.tasks || 'wildcard network').split(/[\s,]+/);
    var mask = ip.maskInt(prefix), wild = (~mask) >>> 0, net = (addr & mask) >>> 0, bc = (net | wild) >>> 0;
    var test = w.dataset.testIp ? ip.toInt(w.dataset.testIp) : null;

    // Decimal shortcut, computed WITHOUT bit operations (independent check).
    var ipOct = w.dataset.ip.split('.').map(Number);
    var mOct = [0, 1, 2, 3].map(function (i) { var bits = Math.max(0, Math.min(8, prefix - 8 * i)); return bits ? 256 - Math.pow(2, 8 - bits) : 0; });
    var wOct = mOct.map(function (m) { return 255 - m; });
    var nOct = ipOct.map(function (v, i) { var m = mOct[i]; if (m === 255) return v; if (m === 0) return 0; var blk = 256 - m; return Math.floor(v / blk) * blk; });
    var bOct = nOct.map(function (v, i) { return v + wOct[i]; });
    var interesting = mOct.findIndex(function (m) { return m < 255; });
    if (interesting === -1) interesting = 3;

    function step(n, title, children) {
      return el('details', { class: 'bw-step' }, [el('summary', { text: 'Step ' + n + ' — ' + title })].concat(children));
    }
    var hostBits = 32 - prefix;
    var s1 = step(1, 'Count the bits', [
      el('p', { html: '/' + prefix + ' → <strong>' + prefix + '</strong> network bits (1s) and 32 − ' + prefix + ' = <strong>' + hostBits + '</strong> host bits (0s).' }),
      bitCells(mask, { label: 'Mask', prefix: prefix })
    ]);
    var place = el('table', { class: 'bw-place' }, [
      el('thead', null, [el('tr', null, [el('th', { text: 'Octet ' + (interesting + 1) })].concat(BIT_VALUES.map(function (b) { return el('th', { text: String(b) }); })).concat([el('th', { text: 'Sum' })]))]),
      el('tbody', null, [['IP', ipOct[interesting]], ['Mask', mOct[interesting]]].map(function (r) {
        return el('tr', null, [el('th', { text: r[0] + ' ' + r[1] })].concat(BIT_VALUES.map(function (b) {
          var on = (r[1] & b) !== 0; return el('td', { class: 'bw-bit ' + (on ? 'b1' : 'b0'), text: on ? '1' : '0' });
        })).concat([el('td', { text: octetSum(r[1]) })]));
      }))
    ]);
    var s2 = step(2, 'Place-value table (128 … 1)', [
      el('p', { text: 'Write the IP and the mask in binary. The interesting octet is where the mask changes from 1s to 0s.' }),
      bitCells(addr, { label: 'IP', prefix: prefix }), bitCells(mask, { label: 'Mask', prefix: prefix }),
      el('div', { class: 'table-wrap' }, [place])
    ]);
    var ops = [], results = [];
    tasks.forEach(function (t) {
      if (t === 'wildcard') {
        ops.push(el('p', { html: '<strong>Wildcard = invert the mask</strong> (every 1 → 0, every 0 → 1). Yellow = bits that became 1.' }), bitCells(mask, { label: 'Mask' }), bitCells(wild, { label: 'Wildcard', changed: wild }));
        results.push({ name: 'Wildcard', bin: wild, dec: wOct.join('.'), how: '255 − each mask octet: ' + mOct.map(function (m) { return '255 − ' + m + ' = ' + (255 - m); }).join(', ') });
      } else if (t === 'network') {
        ops.push(el('p', { html: '<strong>Network = IP AND mask</strong> (1 only where both are 1). Yellow = bits switched off.' }), bitCells(addr, { label: 'IP' }), bitCells(mask, { label: 'AND mask' }), bitCells(net, { label: 'Network', changed: (addr & ~mask) >>> 0 }));
        results.push({ name: 'Network ID', bin: net, dec: nOct.join('.'), how: 'Block size = 256 − ' + mOct[interesting] + ' = ' + (256 - mOct[interesting]) + '; highest multiple of ' + (256 - mOct[interesting]) + ' that is ≤ ' + ipOct[interesting] + ' is ' + nOct[interesting] });
      } else if (t === 'broadcast') {
        ops.push(el('p', { html: '<strong>Broadcast = network OR wildcard</strong> (turn all host bits on). Yellow = bits switched on.' }), bitCells(net, { label: 'Network' }), bitCells(wild, { label: 'OR wildcard' }), bitCells(bc, { label: 'Broadcast', changed: (wild & ~net) >>> 0 }));
        results.push({ name: 'Broadcast', bin: bc, dec: bOct.join('.'), how: 'Network + wildcard per octet: ' + nOct[interesting] + ' + ' + wOct[interesting] + ' = ' + bOct[interesting] });
      } else if (t === 'inrange' && test !== null) {
        var tNet = (test & mask) >>> 0;
        ops.push(el('p', { html: '<strong>Is ' + w.dataset.testIp + ' in the range?</strong> AND it with the mask and compare to the network ID.' }), bitCells(test, { label: 'Test IP' }), bitCells(mask, { label: 'AND mask' }), bitCells(tNet, { label: 'Result', changed: (test & ~mask) >>> 0 }));
        var tOct = w.dataset.testIp.split('.').map(Number);
        var inShort = tOct.every(function (v, i) { return v >= nOct[i] && v <= bOct[i]; });
        results.push({ name: 'In range?', bin: tNet === net ? 'yes' : 'no', dec: inShort ? 'yes' : 'no', how: 'Each octet between network and broadcast (' + nOct.join('.') + ' – ' + bOct.join('.') + ')', bool: true });
      }
    });
    var s3 = step(3, 'Do the operation', ops);
    var conv = el('ul');
    results.forEach(function (r) {
      if (r.bool) { conv.appendChild(el('li', { text: r.name + ' → ' + r.bin })); return; }
      var o = (r.bin >>> (24 - 8 * interesting)) & 255;
      conv.appendChild(el('li', { text: r.name + ': octet ' + (interesting + 1) + ' = ' + octetSum(o) + ' → ' + ip.fromInt(r.bin) }));
    });
    var s4 = step(4, 'Convert back to decimal', [el('p', { text: 'Add the place values of the 1-bits in the octet that changed. The other octets are all 0s (0) or all 1s (255) or unchanged.' }), conv]);
    var s5 = step(5, 'Shortcut method (no binary)', [el('ul', null, results.map(function (r) { return el('li', { text: r.name + ': ' + r.how + ' → ' + r.dec }); }))]);
    var allOk = true;
    var tb = el('tbody');
    results.forEach(function (r) {
      var b = r.bool ? r.bin : ip.fromInt(r.bin);
      var ok = b === r.dec;
      allOk = allOk && ok;
      tb.appendChild(el('tr', null, [el('td', { text: r.name }), el('td', null, [el('code', { text: b })]), el('td', null, [el('code', { text: r.dec })]), el('td', { class: ok ? 'yes' : 'no', text: ok ? '✓ match' : '✗ MISMATCH' })]));
    });
    var s6 = step(6, 'Confirm both methods agree', [el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
      el('thead', null, [el('tr', null, ['Result', 'Binary method', 'Shortcut method', 'Check'].map(function (h) { return el('th', { text: h }); }))]), tb])])]);
    w.appendChild(el('div', { class: 'bw-legend small' }, [el('span', { class: 'bw-bit b1', text: '1' }), ' 1-bit ', el('span', { class: 'bw-bit b0', text: '0' }), ' 0-bit ', el('span', { class: 'bw-bit b1 chg', text: '1' }), ' changed bit · open each step in order']));
    [s1, s2, s3, s4, s5, s6].forEach(function (s) { w.appendChild(s); });
    if (!allOk) w.appendChild(el('p', { class: 'data-missing', text: '⚠️ Binary and shortcut results disagree — report this.' }));
  }

  /* ---------- External practice bank (error log) ----------
     <div data-render="practice-log" data-objectives="3.4"></div>
     Entries from data/practice-log.json (bundle) + this browser (ccna:practice-log). */
  var PRACTICE_SOURCES = ['Boson ExSim-Max', 'Cisco Press OCG practice test', 'Cisco U', "Jeremy's IT Lab quiz", 'Other licensed source'];
  var practiceLog = {
    local: function () { return store.get('practice-log', []); },
    file: function () { return data.bundle().practiceLog || []; },
    all: function () { return practiceLog.file().map(function (e) { return Object.assign({ _from: 'file' }, e); }).concat(practiceLog.local().map(function (e, i) { return Object.assign({ _from: 'local', _i: i }, e); })); },
    add: function (e) { var l = practiceLog.local(); l.push(e); store.set('practice-log', l); streak.touch(); },
    remove: function (i) { var l = practiceLog.local(); l.splice(i, 1); store.set('practice-log', l); }
  };
  function renderPracticeLog(node, key) {
    var lesson = data.lesson(key);
    var objs = (node.dataset.objectives || '').split(/[\s,]+/).filter(Boolean);
    if (!objs.length && lesson) objs = lesson.objectives || [];
    var list = el('div', { class: 'plog-list' });
    function draw() {
      list.innerHTML = '';
      var rows = practiceLog.all().filter(function (e) { return !objs.length || objs.indexOf(e.objective) !== -1; });
      if (!rows.length) { list.appendChild(el('p', { class: 'muted', text: 'No entries yet. Add the questions you get wrong in practice exams.' })); return; }
      var tb = el('tbody');
      rows.forEach(function (e) {
        tb.appendChild(el('tr', null, [
          el('td', { text: e.date || '' }), el('td', { text: e.source || '' }), el('td', { text: e.ref || '' }), el('td', { text: e.objective || '' }),
          el('td', { html: richText(e.myMistake || '') }), el('td', { html: richText(e.correctConcept || '') }),
          el('td', null, [e._from === 'local'
            ? el('button', { type: 'button', class: 'btn btn-sm btn-ghost', text: '🗑', 'aria-label': 'Delete entry', onclick: function () { if (window.confirm('Delete this entry?')) { practiceLog.remove(e._i); draw(); } } })
            : el('span', { class: 'muted small', text: 'file' })])
        ]));
      });
      list.appendChild(el('div', { class: 'table-wrap' }, [el('table', { class: 'compare-table' }, [
        el('thead', null, [el('tr', null, ['Date', 'Source', 'Ref', 'Obj.', 'My mistake', 'Correct concept', ''].map(function (h) { return el('th', { text: h }); }))]), tb])]));
    }
    var allIds = data.objectives().map(function (o) { return o.id; });
    var src = el('select', { name: 'source', required: true }, PRACTICE_SOURCES.map(function (s) { return el('option', { value: s, text: s }); }));
    var ref = el('input', { type: 'text', name: 'ref', placeholder: 'e.g. ExSim exam B, Q37', required: true });
    var obj = el('select', { name: 'objective' }, (allIds.length ? allIds : objs).map(function (id) { return el('option', { value: id, text: id, selected: id === objs[0] }); }));
    var mistake = el('textarea', { name: 'myMistake', rows: '2', required: true, placeholder: 'What I thought / why I chose the wrong answer (my own words)' });
    var concept = el('textarea', { name: 'correctConcept', rows: '2', required: true, placeholder: 'The correct concept in my own words' });
    var form = el('form', { class: 'plog-form' }, [
      el('label', null, ['Source ', src]), el('label', null, ['Reference ', ref]), el('label', null, ['Objective ', obj]),
      el('label', { class: 'wide' }, ['My mistake ', mistake]), el('label', { class: 'wide' }, ['Correct concept ', concept]),
      el('div', { class: 'row wide' }, [el('button', { type: 'submit', class: 'btn btn-sm btn-primary', text: '+ Add entry' }),
        el('button', { type: 'button', class: 'btn btn-sm', text: '⬇ Download practice-log.json', onclick: function () {
          var out = practiceLog.all().map(function (e) { var c = Object.assign({}, e); delete c._from; delete c._i; return c; });
          var blob = new Blob([JSON.stringify(out, null, 1) + '\n'], { type: 'application/json' });
          var a = el('a', { href: URL.createObjectURL(blob), download: 'practice-log.json' });
          document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        } })])
    ]);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      practiceLog.add({ source: src.value, ref: ref.value.trim(), objective: obj.value, myMistake: mistake.value.trim(),
        correctConcept: concept.value.trim(), linkTo: location.pathname.split('/').slice(-2).join('/'), date: todayStr() });
      ref.value = mistake.value = concept.value = '';
      toast('Entry added');
      draw();
    });
    node.appendChild(el('div', { class: 'box-tip' }, [el('p', { html: 'Log only a <strong>reference</strong> (exam + question number) and <strong>your own reflection</strong>. Never paste licensed question text, and never use leaked "dump" questions.' })]));
    node.appendChild(list);
    node.appendChild(el('details', { class: 'collapsible' }, [el('summary', { text: '+ Add a mistake to the log' }), form]));
    draw();
  }

  /* ---------- Referenced by (computed by build_bundle.py) ---------- */
  function renderReferencedBy(node, key) {
    var map = data.bundle().referencedBy;
    if (!map) { fallbackInto(node, 'referencedBy missing'); return; }
    var refs = map[key] || [];
    if (!refs.length) { emptyInto(node, 'No other notes reference this one yet.'); return; }
    var ul = el('ul');
    refs.forEach(function (r) { ul.appendChild(el('li', null, [el('a', { href: ROOT + 'notes/' + r.key + '.html', text: r.title }), r.terms && r.terms.length ? el('span', { class: 'muted small', text: ' — mentions ' + r.terms.join(', ') }) : null])); });
    node.appendChild(ul);
  }

  /* Domain badges: <span data-badges="D1 D3"></span> */
  function initBadges(node) {
    if (node.dataset.ready) return;
    node.dataset.ready = '1';
    node.dataset.badges.split(/[\s,]+/).filter(Boolean).forEach(function (d) {
      var info = CONFIG.domains[d.toUpperCase()];
      node.appendChild(el('span', { class: 'badge-' + d.toLowerCase(), title: info ? info.num + ' ' + info.name : d, text: info ? d.toUpperCase() + ' ' + info.name : d }));
      node.appendChild(document.createTextNode(' '));
    });
  }

  /* Expand / collapse all <details> in a scope */
  function initExpandButtons() {
    $all('[data-expand-all], [data-collapse-all]').forEach(function (b) {
      if (b.dataset.ready) return;
      b.dataset.ready = '1';
      b.addEventListener('click', function () {
        var open = b.hasAttribute('data-expand-all');
        var scope = document.querySelector(b.getAttribute(open ? 'data-expand-all' : 'data-collapse-all') || 'main') || document;
        $all('details', scope).forEach(function (d) { d.open = open; });
      });
    });
  }

  function initExportImport() {
    $all('[data-export]').forEach(function (b) {
      if (b.dataset.ready) return;
      b.dataset.ready = '1';
      b.addEventListener('click', exportProgress);
    });
    $all('[data-import]').forEach(function (b) {
      if (b.dataset.ready) return;
      b.dataset.ready = '1';
      var input = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
      b.after(input);
      b.addEventListener('click', function () { input.click(); });
      input.addEventListener('change', function () {
        if (!input.files.length) return;
        importProgressFile(input.files[0]).then(function (ok) { if (ok) setTimeout(function () { location.reload(); }, 600); }, function () {});
        input.value = '';
      });
    });
  }

  /* Live stat placeholders: <span data-stat="days-to-exam|streak|best-streak|completion|readiness"></span> */
  function renderStats() {
    $all('[data-stat]').forEach(function (n) {
      var k = n.dataset.stat, v;
      if (k === 'days-to-exam') v = String(stats.daysToExam());
      else if (k === 'exam-date') v = CONFIG.examDate;
      else if (k === 'streak') v = String(streak.current());
      else if (k === 'best-streak') v = String(streak.best());
      else if (k === 'completion') v = Math.round(stats.completion().pct * 100) + '%';
      else if (k === 'readiness') v = Math.round(stats.readiness() * 100) + '%';
      else if (k === 'confident') { var c = stats.confidence(); v = c.confident + ' / ' + c.total; }
      else return;
      n.textContent = v;
    });
  }

  // Print: open every <details> so solutions appear on paper, then restore.
  var openedForPrint = [];
  window.addEventListener('beforeprint', function () {
    openedForPrint = $all('details:not([open])');
    openedForPrint.forEach(function (d) { d.open = true; });
  });
  window.addEventListener('afterprint', function () {
    openedForPrint.forEach(function (d) { d.open = false; });
    openedForPrint = [];
  });

  /* ------------------------------------------------------------------
     10. Init
     ------------------------------------------------------------------ */
  function init(root) {
    root = root || document;
    $all('[data-render]', root).forEach(initRender);
    $all('.cli-block', root).forEach(initCli);
    $all('.stepper', root).forEach(initStepper);
    $all('.flashcard', root).forEach(initFlashcard);
    $all('.quiz-item', root).forEach(initQuizItem);
    $all('[data-quiz]', root).forEach(updateScore);
    $all('.calc-block', root).forEach(initCalc);
    $all('.binary-grid', root).forEach(initBinaryGrid);
    $all('.binary-walk', root).forEach(initBinaryWalk);
    $all('table.subnet-map[data-base]', root).forEach(initSubnetMap);
    $all('.progress-ring', root).forEach(initRing);
    $all('.self-check', root).forEach(initSelfCheck);
    $all('[data-mark-complete]', root).forEach(initMarkComplete);
    $all('[data-badges]', root).forEach(initBadges);
    $all('.section-nav', root).forEach(initSectionNav);
    $all('[data-theme-toggle]', root).forEach(function (b) {
      if (b.dataset.ready) return;
      b.dataset.ready = '1';
      b.addEventListener('click', theme.toggle);
    });
    theme.apply(theme.get());
    initExpandButtons();
    initExportImport();
    renderStats();
  }

  function boot() {
    var key = document.body.dataset.lesson;
    if (key) lessons.open(key);
    init(document);
  }

  document.addEventListener('ccna:change', renderStats);
  // Keep tabs in sync when progress changes in another tab.
  window.addEventListener('storage', function (e) { if (e.key && e.key.indexOf(NS) === 0) renderStats(); });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.CCNA = {
    config: CONFIG,
    store: store,
    lessons: lessons,
    selfcheck: selfcheck,
    quiz: quiz,
    objectives: objectives,
    flashcards: flashcards,
    streak: streak,
    stats: stats,
    data: data,
    ip: ip,
    init: init,
    renderQuestion: renderQuestion,
    renderFlashcard: renderFlashcard,
    setRing: setRing,
    exportProgress: exportProgress,
    importProgressObject: importProgressObject,
    importProgressFile: importProgressFile,
    toast: toast,
    copyText: copyText,
    ui: { fmtTime: fmtTime, fmtDuration: fmtDuration, videoLabel: videoLabel, typeIcon: typeIcon, videoItem: videoItem, objectiveVideoRefs: objectiveVideoRefs },
    leitner: leitner,
    labs: labs,
    practiceLog: practiceLog,
    root: ROOT,
    rootHref: rootHref,
    cliMatch: cliMatch,
    util: { el: el, escapeHtml: escapeHtml, richText: richText, todayStr: todayStr, parseDate: parseDate, daysBetween: daysBetween, lessonKey: lessonKey, pad: pad }
  };
})();
