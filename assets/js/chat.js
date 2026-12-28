/* ============================================================
   Ponce Design — About portrait, now a chat
   Replaces portrait-about.js. The circle is the same authored dot
   portrait with the same behaviours (gathers in when it scrolls into
   view, drifts slowly and faster under the cursor, dots shoulder away from the cursor, a click replays the
   gather), drawn by DotOrb (chat-orb.js).

   "Talk to my AI" under the portrait starts a session: the face fades
   out and the text field fades in in its place. The × in the field, or
   Esc, ends it with the same fade the other way.

   The <img> stays as the source of truth: alt text, print, and what
   shows if the canvas cannot start.

   Any other .assistant on a page (the services hero) works the same way
   without a portrait: the button folds away and the field opens below.
   ============================================================ */
(function () {
  'use strict';

  if (!window.AI) return;
  Array.prototype.forEach.call(document.querySelectorAll('.assistant'), init);

  function init(root) {
  var orbEl    = root.querySelector('.orb');
  var canvas   = root.querySelector('.orb-canvas');
  var toggle   = root.querySelector('.chat-cta');
  var closeBtn = root.querySelector('.composer-close');
  var panel    = root.querySelector('.chat-panel');
  var thread   = root.querySelector('.thread');
  var form     = root.querySelector('.composer');
  var input    = form.querySelector('textarea');

  var orb = null;
  var open = false;
  var controller = null;
  var busy = false;
  var messages = [];

  // ---------- Orb ----------
  var D = window.PORTRAIT_DOTS;
  if (orbEl && canvas && window.DotOrb && D && D.dots && D.dots.length && canvas.getContext && canvas.getContext('2d')) {
    try {
      orb = new DotOrb(orbEl, canvas, D);
      // as before: start dispersed and gather in once the circle is well in view
      if (!orb.reduced) orb.T = 0;
      orb.draw();
      orbEl.classList.add('has-dots');
      if ('IntersectionObserver' in window && !orb.reduced) {
        var io = new IntersectionObserver(function (entries) {
          if (entries[entries.length - 1].intersectionRatio >= 0.6) { orb.gather(); io.disconnect(); }
        }, { rootMargin: '0px 0px -25% 0px', threshold: [0, 0.6, 1] });
        io.observe(orbEl);
      } else {
        orb.T = 3.4;   // settled portrait
        orb.draw();
      }
      document.addEventListener('themechange', function () { orb.draw(); });   // repaint settled dots in the new ink
    } catch (err) {
      console.error(err);
      orb = null;
      orbEl.classList.remove('has-dots');
    }
  }
  root.classList.add('is-ready');

  // ---------- Height ----------
  // The face and the field share one spot but not one size, so the column
  // is held at the height of whichever is showing and CSS eases between
  // the two: the text under it slides instead of jumping. It follows the
  // thread too, as messages arrive.
  var ctaRow = root.querySelector('.chat-cta-row');
  function size() {
    if (!orbEl) return;
    var bottom = open ? panel.offsetTop + panel.offsetHeight
                      : ctaRow.offsetTop + ctaRow.offsetHeight;
    root.style.height = (bottom - orbEl.offsetTop) + 'px';
  }
  if (orbEl) {
    size();
    requestAnimationFrame(function () { root.classList.add('is-sized'); });
    window.addEventListener('resize', size);
    if ('ResizeObserver' in window) {
      var ro = new ResizeObserver(size);
      ro.observe(orbEl); ro.observe(ctaRow); ro.observe(panel);
    }
  }

  // ---------- Session ----------
  function setOpen(next) {
    if (next === open) return;
    open = next;
    root.dataset.state = open ? 'open' : 'closed';
    toggle.setAttribute('aria-expanded', String(open));
    panel.inert = !open;
    // the open switch waits for the face to fade before the column shrinks
    root.classList.toggle('is-switching', open);
    clearTimeout(root._sw);
    root._sw = setTimeout(function () {
      root.classList.remove('is-switching');
      if (orb && open) orb.hold(true);   // the face has faded: stop drawing it
    }, 850);
    if (orb && !open) orb.hold(false);
    size();

    if (open) {
      setTimeout(function () { if (open) input.focus({ preventScroll: true }); }, 320);
    } else {
      if (controller) controller.abort();
      toggle.focus({ preventScroll: true });
    }
  }

  toggle.addEventListener('click', function (e) {
    e.stopPropagation();
    setOpen(true);
  });
  closeBtn.addEventListener('click', function () { setOpen(false); });

  // clicking the portrait replays the gather, as it always has
  if (orbEl) orbEl.addEventListener('click', function (e) {
    if (!open && orb && e.target !== toggle && !toggle.contains(e.target)) orb.gather();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && open) setOpen(false);
  });

  // ---------- Composer ----------
  function autosize() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 160) + 'px';
    form.toggleAttribute('data-has-text', input.value.trim().length > 0);
  }
  input.addEventListener('input', autosize);

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  form.addEventListener('submit', async function (e) {
    e.preventDefault();
    var text = input.value.trim();
    if (!text || busy) return;

    input.value = '';
    autosize();
    addMessage('user', text);
    messages.push({ role: 'user', content: text });

    var bubble = addMessage('assistant', '');
    bubble.setAttribute('data-pending', '');
    busy = true;
    controller = new AbortController();

    var reply = '';
    try {
      await AI.respond(messages.slice(), {
        signal: controller.signal,
        onToken: function (chunk) {
          reply += chunk;
          renderText(bubble, reply);
          thread.scrollTop = thread.scrollHeight;
        }
      });
      messages.push({ role: 'assistant', content: reply });
    } catch (err) {
      if (err.name !== 'AbortError') {
        bubble.textContent = err.userMessage || 'Something went wrong. Please try again.';
        bubble.classList.add('msg-error');
        // drop the unanswered question so the next request stays a clean user/assistant exchange
        if (!reply) messages.pop();
        console.error(err);
      } else if (reply) {
        messages.push({ role: 'assistant', content: reply });
      } else {
        bubble.remove();
        messages.pop();
      }
    } finally {
      bubble.removeAttribute('data-pending');
      thread.scrollTop = thread.scrollHeight;
      busy = false;
      controller = null;
    }
  });

  // Plain text with links: URLs in a reply become anchors (DOM nodes, never innerHTML).
  var URL_RE = /https?:\/\/[^\s<>"')]+[^\s<>"').,;:!?]/g;
  function renderText(el, text) {
    el.textContent = '';
    var last = 0, m;
    URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text))) {
      el.append(text.slice(last, m.index));
      var a = document.createElement('a');
      a.href = m[0];
      a.textContent = m[0].replace(/^https?:\/\/(www\.)?/, '');
      if (!/^https:\/\/(www\.)?poncedesign\.com\//.test(m[0])) { a.target = '_blank'; a.rel = 'noopener'; }
      el.append(a);
      last = m.index + m[0].length;
    }
    el.append(text.slice(last));
  }

  function addMessage(role, text) {
    var el = document.createElement('div');
    el.className = 'msg ' + (role === 'user' ? 'msg-user' : 'msg-ai');
    el.textContent = text;
    thread.appendChild(el);
    thread.scrollTop = thread.scrollHeight;
    return el;
  }
  }
})();
