/* Note pages: glossary auto-linking.
   Links the FIRST occurrence of each glossary term (data/glossary.json) inside <article> to the
   term's home note, with a tooltip. Never links a term on its own home page. If the home note does
   not exist yet, the link goes to the objective on the dashboard.
   (Tables such as commands / Must Memorize are rendered by app.js via data-render.) */
(function () {
  'use strict';
  var C = window.CCNA;
  var el = C.util.el;
  // Never auto-link inside these (headings, code, answers, interactive widgets).
  var SKIP = 'h1, h2, h3, h4, code, pre, a, button, summary, select, option, textarea, label, svg, script, style, ' +
    '.cli-block, .quiz-item, .keyword-drill, .flashcard, .binary-walk, .mini-lab, .section-nav, .lesson-header, .no-autolink, .box-teachback details, .box-prereq, .box-confuse td:last-child, [data-render="practice-log"], [data-render="referenced-by"]';

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  function autolink() {
    var glossary = C.data.bundle().glossary;
    var scope = document.querySelector('article');
    if (!glossary || !scope) return;
    var key = document.body.dataset.lesson;
    if (C.data.note(key) && !scope.querySelector('[data-topic-practice]')) {
      var practice = el('section', { 'data-topic-practice': key, class: 'card no-autolink' }, [
        el('h2', { text: 'Practice this topic and check your understanding' }),
        el('p', { text: 'Questions are grouped by the supplied topic map. First-answer accuracy and coverage are separate from exam readiness. Some variants have topic-conflict or source warnings.' }),
        el('a', { class: 'btn btn-primary', href: '../website/topics/' + key + '.html', text: 'Start ' + key + ' topic practice' })
      ]);
      var anchor = scope.querySelector('#practice');
      if (anchor) scope.insertBefore(practice, anchor);
      else scope.appendChild(practice);
    }
    var entries = [];
    glossary.forEach(function (g) {
      var m = /^notes\/([\w-]+)\.html/.exec(g.home || '');
      if (m && m[1] === key) return;
      [g.term].concat(g.aliases || []).forEach(function (t) { entries.push({ text: t, g: g }); });
    });
    // Longest first so "Backup Designated Router" wins over "Designated Router".
    entries.sort(function (a, b) { return b.text.length - a.text.length; });
    var done = {};
    entries.forEach(function (e) {
      if (done[e.g.term]) return;
      var caseSensitive = !/[a-z]/.test(e.text); // acronyms like DR, AD, BPDU
      var re = new RegExp('(^|[^\\w-])(' + escRe(e.text) + ')(?![\\w-])', caseSensitive ? '' : 'i');
      var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
        acceptNode: function (n) {
          if (!n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
          var p = n.parentElement;
          return p && !p.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        }
      });
      var n;
      while ((n = walker.nextNode())) {
        var m = re.exec(n.nodeValue);
        if (!m) continue;
        var mid = n.splitText(m.index + m[1].length);
        mid.splitText(m[2].length);
        var a = el('a', {
          class: 'glossary-link', href: C.rootHref(e.g.home, e.g.objective),
          title: e.g.term + ' — ' + e.g.oneLine, 'data-term': e.g.term, text: mid.nodeValue
        });
        mid.parentNode.replaceChild(a, mid);
        done[e.g.term] = true;
        break;
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autolink);
  else autolink();
})();
