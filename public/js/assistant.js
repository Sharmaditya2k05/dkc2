/* Website assistant: the chat box in the corner of every page. */
(function () {
  'use strict';
  var D = window.DKC;
  var launch = document.getElementById('chat-launch');
  var panel = document.getElementById('chat-panel');
  if (!D || !launch || !panel) return;

  var log = document.getElementById('chat-log');
  var form = document.getElementById('chat-form');
  var input = document.getElementById('chat-input');
  var send = form.querySelector('button[type="submit"]');
  var suggest = document.getElementById('chat-suggest');
  var KEY = 'dkc_chat_v1';
  var busy = false;

  // The conversation stays while the visitor moves between pages, and is
  // forgotten when the tab is closed.
  var state = { open: false, messages: [] };
  try {
    var saved = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (saved && Array.isArray(saved.messages)) {
      state.open = Boolean(saved.open);
      state.messages = saved.messages.filter(function (m) {
        return m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string';
      }).slice(-30);
    }
  } catch (e) { /* private mode */ }

  function save() {
    try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  }

  function bubble(cls, text) {
    var el = document.createElement('div');
    el.className = 'chat-msg ' + cls;
    el.textContent = text;
    log.appendChild(el);
    log.scrollTop = log.scrollHeight;
    return el;
  }

  function addSources(el, sources) {
    if (!sources || !sources.length) return;
    var box = document.createElement('div');
    box.className = 'chat-more';
    var label = document.createElement('b');
    label.textContent = D.t('chat.more');
    box.appendChild(label);
    sources.forEach(function (s) {
      if (!s || typeof s.url !== 'string' || s.url.charAt(0) !== '/' || s.url.charAt(1) === '/') return;
      var a = document.createElement('a');
      a.href = D.url(s.url);
      a.textContent = String(s.title || '').slice(0, 60);
      box.appendChild(a);
    });
    if (box.children.length > 1) el.appendChild(box);
  }

  function render() {
    log.textContent = '';
    bubble('bot', D.t('chat.welcome'));
    state.messages.forEach(function (m) {
      var el = bubble(m.role === 'user' ? 'me' : 'bot', m.text);
      if (m.role === 'assistant') addSources(el, m.sources);
    });
    suggest.hidden = state.messages.length > 0;
  }

  function setOpen(open, focus) {
    state.open = open;
    panel.hidden = !open;
    launch.hidden = open;
    launch.setAttribute('aria-expanded', open ? 'true' : 'false');
    save();
    if (open) {
      log.scrollTop = log.scrollHeight;
      if (focus) input.focus();
    } else if (focus) {
      launch.focus();
    }
  }

  function fail(text) {
    var el = bubble('bot fail', text + ' ');
    var wa = panel.getAttribute('data-wa');
    if (wa) {
      var a = document.createElement('a');
      a.href = wa;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = 'WhatsApp';
      el.appendChild(a);
    }
    log.scrollTop = log.scrollHeight;
  }

  function ask(text) {
    text = String(text || '').trim().slice(0, 600);
    if (!text || busy) return;
    var history = state.messages.slice(-8).map(function (m) { return { role: m.role, content: m.text }; });
    state.messages.push({ role: 'user', text: text });
    save();
    bubble('me', text);
    suggest.hidden = true;
    input.value = '';
    input.style.height = '';
    input.style.overflowY = 'hidden';
    busy = true;
    send.disabled = true;
    var wait = bubble('bot wait', D.t('chat.thinking'));
    D.post('/api/assistant', { message: text, history: history, lang: D.client.lang }).then(function (r) {
      wait.remove();
      if (r.ok && r.json && typeof r.json.answer === 'string') {
        var m = { role: 'assistant', text: r.json.answer, sources: Array.isArray(r.json.sources) ? r.json.sources : [] };
        state.messages.push(m);
        save();
        addSources(bubble('bot', m.text), m.sources);
      } else {
        // The unanswered question is dropped from what is sent next time.
        state.messages.pop();
        save();
        fail(D.t(r.status === 429 ? 'chat.busy' : 'chat.error'));
      }
    }).catch(function () {
      wait.remove();
      state.messages.pop();
      save();
      fail(D.t('chat.error'));
    }).then(function () {
      busy = false;
      send.disabled = false;
    });
  }

  launch.addEventListener('click', function () { setOpen(true, true); });
  document.getElementById('chat-close').addEventListener('click', function () { setOpen(false, true); });
  document.getElementById('chat-clear').addEventListener('click', function () {
    if (busy) return;
    state.messages = [];
    save();
    render();
    input.focus();
  });
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    ask(input.value);
  });
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      ask(input.value);
    }
  });
  input.addEventListener('input', function () {
    input.style.height = 'auto';
    input.style.height = Math.min(110, input.scrollHeight + 2) + 'px';
    input.style.overflowY = input.scrollHeight > 110 ? 'auto' : 'hidden';
  });
  suggest.addEventListener('click', function (e) {
    var b = e.target.closest('[data-chat-q]');
    if (b) ask(b.textContent);
  });
  panel.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setOpen(false, true);
  });

  render();
  setOpen(state.open, false);
})();
