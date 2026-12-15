
/* 상단 메뉴 밑줄 슬라이드 인디케이터 — index.html과 안내 페이지가 같은 코드를 쓴다.
   index.html은 window.HanpunNav.setActive()로 탭·섹션에 맞춰 밑줄을 옮긴다. */
(function () {
  var nav = document.getElementById('nav');
  var ink = document.getElementById('nav-ink');
  if (!nav || !ink) return;
  var items = Array.prototype.slice.call(nav.querySelectorAll('.nav-item'));

  function activeItem() {
    return nav.querySelector('.nav-item.is-active');
  }
  function place(el, animate) {
    if (!el) {
      ink.style.width = '0px';
      return;
    }
    var nr = nav.getBoundingClientRect();
    var er = el.getBoundingClientRect();
    var x = er.left - nr.left + nav.scrollLeft;
    if (!animate) ink.classList.add('no-anim');
    ink.style.width = er.width + 'px';
    ink.style.transform = 'translateX(' + x + 'px)';
    if (!animate) {
      void ink.offsetWidth;   // 리플로우로 애니메이션 없이 위치를 바로 잡는다
      if (window.requestAnimationFrame) {
        window.requestAnimationFrame(function () { ink.classList.remove('no-anim'); });
      } else {
        ink.classList.remove('no-anim');
      }
    }
  }
  function setActive(el, animate) {
    items.forEach(function (it) {
      var on = it === el;
      it.classList.toggle('is-active', on);
      if (on) it.setAttribute('aria-current', 'page');
      else it.removeAttribute('aria-current');
    });
    place(el, animate);
  }

  place(activeItem(), false);
  window.addEventListener('resize', function () { place(activeItem(), false); });
  window.addEventListener('orientationchange', function () { place(activeItem(), false); });
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () { place(activeItem(), false); });
  }
  setTimeout(function () { place(activeItem(), false); }, 300);

  window.HanpunNav = {
    nav: nav, items: items, activeItem: activeItem, place: place, setActive: setActive
  };
})();

/* 검색창 지우기(×) — 글자가 있을 때만 보이고, 누르면 검색어만 비운 뒤 목록을 다시 그린다.
   index.html은 input 이벤트로 필터를 다시 적용하고, 안내 페이지는 입력값만 비운다. */
(function () {
  var input = document.getElementById('q');
  var clear = document.getElementById('q-clear');
  if (!input || !clear) return;
  var wrap = clear.parentNode;

  function sync() {
    var filled = !!(input.value || '').length;
    clear.hidden = !filled;
    if (wrap && wrap.classList) wrap.classList.toggle('is-filled', filled);
  }

  input.addEventListener('input', sync);
  input.addEventListener('change', sync);
  clear.addEventListener('click', function (ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    input.value = '';
    sync();
    var evt;
    try {
      evt = new Event('input', { bubbles: true });
    } catch (e) {
      evt = document.createEvent('Event');
      evt.initEvent('input', true, true);
    }
    input.dispatchEvent(evt);
    if (input.focus) {
      try { input.focus(); } catch (e) {}
    }
  });
  sync();
})();

/* 🕘 최근 검색어(2026-12-15) — 검색창을 누르고 비어 있으면 최근 검색어 8개를 보여 준다.
   이 브라우저(localStorage)에만 남고, 하나씩 또는 전체를 지울 수 있다. */
(function () {
  var input = document.getElementById('q');
  if (!input || !input.parentNode) return;
  var KEY = 'hanpun_recent_q';
  var MAX = 8;
  var wrap = input.parentNode;
  var form = wrap.tagName === 'FORM' ? wrap : null;
  var box = document.createElement('div');
  box.className = 'q-recent';
  box.hidden = true;
  wrap.appendChild(box);

  function load() {
    try {
      var list = JSON.parse(localStorage.getItem(KEY) || '[]');
      return Array.isArray(list) ? list.filter(function (w) { return typeof w === 'string' && w; }) : [];
    } catch (e) { return []; }
  }
  function store(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch (e) {}
  }
  function remember(word) {
    word = (word || '').replace(/\s+/g, ' ').trim();
    if (word.length < 2 || word.length > 30) return;
    var list = load().filter(function (w) { return w !== word; });
    list.unshift(word);
    store(list);
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function hide() { box.hidden = true; }
  function show() {
    var list = load();
    if (input.value || !list.length) { hide(); return; }
    var html = '<div class="q-recent-head"><span>최근 검색어</span><button type="button" class="q-recent-all">전체 삭제</button></div><ul>';
    for (var i = 0; i < list.length; i += 1) {
      html += '<li><button type="button" class="q-recent-word" data-w="' + esc(list[i]) + '">' + esc(list[i]) + '</button>'
        + '<button type="button" class="q-recent-del" data-w="' + esc(list[i]) + '" aria-label="' + esc(list[i]) + ' 지우기">×</button></li>';
    }
    box.innerHTML = html + '</ul>';
    box.hidden = false;
  }
  function run(word) {
    input.value = word;
    remember(word);
    hide();
    if (form) { form.submit(); return; }
    var evt;
    try { evt = new Event('input', { bubbles: true }); } catch (e) { evt = document.createEvent('Event'); evt.initEvent('input', true, true); }
    input.dispatchEvent(evt);
    try { input.blur(); } catch (e) {}
  }

  // 누른 직후 검색창이 포커스를 잃어 목록이 닫히지 않게 mousedown을 막는다
  box.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
  box.addEventListener('click', function (ev) {
    var t = ev.target;
    if (!t || !t.classList) return;
    if (t.classList.contains('q-recent-word')) run(t.getAttribute('data-w') || '');
    else if (t.classList.contains('q-recent-del')) {
      var w = t.getAttribute('data-w');
      store(load().filter(function (x) { return x !== w; }));
      show();
    } else if (t.classList.contains('q-recent-all')) {
      store([]);
      hide();
    }
  });
  input.addEventListener('focus', show);
  input.addEventListener('blur', function () { setTimeout(hide, 120); });
  var idle = null;
  input.addEventListener('input', function () {
    if (input.value) hide(); else if (document.activeElement === input) show();
    // 입력을 멈추고 1.5초 지나면 검색어로 남긴다(목록 화면은 따로 '검색' 버튼이 없다)
    if (idle) clearTimeout(idle);
    idle = setTimeout(function () { remember(input.value); }, 1500);
  });
  input.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') { remember(input.value); hide(); }
    if (ev.key === 'Escape') hide();
  });
  if (form) form.addEventListener('submit', function () { remember(input.value); });
})();

/* 📱 휴대폰 메뉴(2026-12-10) — 검색 펼치기 · 전체 메뉴 판 · 아래 고정 메뉴 */
(function () {
  var header = document.querySelector('.site-header');
  var sBtn = document.getElementById('search-toggle');
  var input = document.getElementById('q');
  if (header && sBtn) sBtn.addEventListener('click', function () {
    var open = !header.classList.contains('search-open');
    header.classList.toggle('search-open', open);
    sBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && input) { try { input.focus(); } catch (e) {} }
  });
  var mBtn = document.getElementById('menu-toggle');
  var sheet = document.getElementById('menu-sheet');
  function setSheet(open) {
    if (!sheet || !mBtn) return;
    sheet.hidden = !open;
    if (open) sheet.removeAttribute('hidden'); else sheet.setAttribute('hidden', 'hidden');
    mBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.documentElement.style.overflow = open ? 'hidden' : '';
  }
  if (mBtn) mBtn.addEventListener('click', function () { setSheet(sheet && sheet.hidden); });
  if (sheet) sheet.addEventListener('click', function (ev) {
    if (ev.target === sheet || (ev.target.closest && ev.target.closest('a'))) setSheet(false);
  });
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') setSheet(false); });
  // 아래 메뉴: 홈에서는 페이지를 다시 열지 않고 바로 그 화면으로 간다(window.HanpunGo).
  var bar = document.querySelector('.tabbar');
  if (bar) bar.addEventListener('click', function (ev) {
    var a = ev.target.closest ? ev.target.closest('a[data-tab]') : null;
    if (!a || typeof window.HanpunGo !== 'function') return;
    ev.preventDefault();
    window.HanpunGo(a.getAttribute('data-tab'));
  });
  // 휴대폰: 아래로 스크롤하면 위·아래 메뉴를 숨기고 위로 올리면 보인다(2026-12-12).
  // 맨 위·맨 아래, 검색창·메뉴·입력 중에는 늘 보인다. 8px 미만 떨림은 무시한다.
  (function () {
    var root = document.documentElement;
    var mq = window.matchMedia ? window.matchMedia('(max-width:720px)') : null;
    var lastY = window.pageYOffset || 0;
    var ticking = false;
    // 메뉴를 눌러 자동으로 스크롤되는 1.2초 동안은 숨기지 않는다(2026-12-13).
    var holdUntil = 0;
    function show() { root.classList.remove('hp-chrome-hide'); }
    function hold() { holdUntil = Date.now() + 1200; show(); }
    document.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('.tabbar, .menu-sheet, .header-nav')) hold();
    }, true);
    window.addEventListener('hashchange', hold);
    // 다른 페이지에서 메뉴로 넘어와 #위치로 바로 내려가는 첫 스크롤도 숨김으로 치지 않는다.
    if (location.hash) hold();
    // 글자를 치는 중일 때만 메뉴를 붙잡는다. 아이폰은 지역 고르기(select)를 닫아도 초점이 남아 있어
    // 예전처럼 SELECT까지 세면 그 뒤로 메뉴가 영영 안 숨는다(2026-12-13).
    function typing() {
      var el = document.activeElement;
      if (!el) return false;
      if (el.tagName === 'TEXTAREA') return true;
      return el.tagName === 'INPUT' && /^(text|search|email|tel|url|number|)$/i.test(el.type || '');
    }
    function update() {
      ticking = false;
      var y = window.pageYOffset || 0;
      var dy = y - lastY;
      if (Date.now() < holdUntil) { show(); lastY = y; return; }
      if (!mq || !mq.matches) { show(); lastY = y; return; }
      var bottom = y + window.innerHeight >= document.documentElement.scrollHeight - 4;
      var busy = (header && header.classList.contains('search-open')) || (sheet && !sheet.hidden) ||
        typing();
      if (y < 60 || busy || bottom) { show(); lastY = y; return; }
      if (Math.abs(dy) < 8) return;
      if (dy > 0) root.classList.add('hp-chrome-hide'); else show();
      lastY = y;
    }
    window.addEventListener('scroll', function () {
      if (!ticking) { ticking = true; window.requestAnimationFrame(update); }
    }, { passive: true });
    window.HanpunShowChrome = show;
    window.HanpunHoldChrome = hold;
  })();
  window.HanpunTabbar = function (key) {
    if (!bar) return;
    Array.prototype.forEach.call(bar.querySelectorAll('a[data-tab]'), function (a) {
      var on = a.getAttribute('data-tab') === key;
      a.classList.toggle('is-on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  };
})();

/* ⭐ 내 활동 숫자 배지 — index.html뿐 아니라 앱테크·설문, 상세페이지, 안내 페이지에서도 같은 숫자를 띄운다. */
(function () {
  function readJson(key, fallback) {
    try {
      var raw = window.localStorage && window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function syncMineBadge() {
    var el = document.getElementById('nav-mine-n') || document.getElementById('tab-mine-n');
    if (!el) return;
    var seen = {};
    var n = 0;
    var favs = readJson('hanpun_favs', []);
    if (Array.isArray(favs)) {
      for (var i = 0; i < favs.length; i += 1) {
        if (favs[i] && !seen[favs[i]]) { seen[favs[i]] = 1; n += 1; }
      }
    }
    var done = readJson('hanpun_done_ids', []);
    if (Array.isArray(done)) {
      for (var j = 0; j < done.length; j += 1) {
        if (done[j] && !seen[done[j]]) { seen[done[j]] = 1; n += 1; }
      }
    }
    var att = readJson('hanpun_attest_v1', {});
    if (att && typeof att === 'object') {
      for (var k in att) {
        if (Object.prototype.hasOwnProperty.call(att, k) && att[k] && att[k].win && !seen[k]) {
          seen[k] = 1; n += 1;
        }
      }
    }
    [el, document.getElementById('tab-mine-n')].forEach(function (b) {
      if (!b) return;
      b.textContent = n ? String(n) : '';
      if (n) { b.hidden = false; b.removeAttribute('hidden'); }
      else { b.hidden = true; b.setAttribute('hidden', 'hidden'); }
    });
    if (window.HanpunNav && window.HanpunNav.place && window.HanpunNav.activeItem) {
      window.HanpunNav.place(window.HanpunNav.activeItem(), false);
    }
  }
  syncMineBadge();
  window.addEventListener('pageshow', syncMineBadge);
  window.addEventListener('storage', syncMineBadge);
})();
