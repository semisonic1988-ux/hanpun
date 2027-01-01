
/* 상단 메뉴 클릭 — 이벤트·마감·발표·인기 TOP은 이 페이지 안의 탭·섹션으로 이동한다.
   밑줄 인디케이터는 site_chrome.CHROME_JS(window.HanpunNav)가 그린다. */
(function () {
  var Nav = window.HanpunNav;
  if (!Nav) return;
  var nav = Nav.nav;
  var setActive = Nav.setActive;

  function headerH() {
    var h = document.querySelector('.site-header');
    return h ? h.offsetHeight : 0;
  }
  function scrollToEl(el) {
    if (!el) return;
    var y = el.getBoundingClientRect().top + window.pageYOffset - headerH() - 10;
    try { window.scrollTo({ top: y, behavior: 'smooth' }); }
    catch (e) { window.scrollTo(0, y); }
  }
  function activateTab(filter) {
    var t = document.getElementById('tab-' + filter);
    if (t) t.click();
  }
  // 인기 TOP 3 상자는 순위를 계산한 뒤에 열린다(아직 목록이 비어 있으면 잠시 뒤 다시 시도).
  function revealTop(tries) {
    var box = document.getElementById('hot-top3');
    var list = document.getElementById('hot-list');
    if (box && list && list.children.length) {
      box.hidden = false;
      box.classList.add('is-called');
      scrollToEl(box);
      return true;
    }
    if (tries > 0) setTimeout(function () { revealTop(tries - 1); }, 400);
    return false;
  }

  nav.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('.nav-item') : null;
    if (!el) return;
    var k = el.getAttribute('data-nav');
    // '⭐ 내 활동'은 목록 대신 전용 화면을 연다(닫기는 패널의 '← 이벤트 목록'·다른 메뉴).
    if (k === 'mine') {
      if (window.HanpunMine) window.HanpunMine.open();
      return;
    }
    if (window.HanpunMine) window.HanpunMine.close();
    setActive(el, true);
    if (k === 'events') {
      activateTab('all');
      scrollToEl(document.querySelector('.toolbar'));
    } else if (k === 'closed') {
      activateTab('closed');
      scrollToEl(document.querySelector('.toolbar'));
    } else if (k === 'top') {
      revealTop(3);
    }
  });

  // 목록의 탭을 직접 눌러도 대응하는 메뉴로 밑줄이 따라간다.
  [['all', 'events'], ['closed', 'closed']].forEach(function (pair) {
    var t = document.getElementById('tab-' + pair[0]);
    if (t) t.addEventListener('click', function () {
      var el = nav.querySelector('[data-nav="' + pair[1] + '"]');
      if (el) setActive(el, true);
    });
  });

  /* 안내 페이지의 메뉴에서 넘어온 주소(index.html#closed · #events · #hot)를 받아
     해당 탭·섹션을 연다. index.html 안에서 직접 눌러도 같은 방식으로 동작한다. */
  function applyHash() {
    var h = '';
    try { h = String(location.hash || '').replace(/^#/, ''); } catch (e) { return; }
    if (!h) return;
    if (h === 'events' || h === 'closed') {
      activateTab(h);
      var item = nav.querySelector('[data-nav="' + h + '"]');
      if (item) setActive(item, true);
      setTimeout(function () { scrollToEl(document.querySelector('.toolbar')); }, 80);
    } else if (h === 'mine' || h === 'ann') {
      // 📅 아래 메뉴 '발표일'(2026-12-25)은 내 활동의 '내 발표일 타임라인'을 바로 연다
      if (window.HanpunMine) window.HanpunMine.open(h === 'ann' ? 'ann' : '');
    } else if (h === 'hot' || h === 'top3' || h === 'hot-top3') {
      var top = nav.querySelector('[data-nav="top"]');
      if (top) setActive(top, true);
      revealTop(6);
    } else if (h === 'urgent' || h === 'quick' || h === 'region' || h === 'calendar') {
      goTab(h);
    }
    if (window.HanpunTabbar) window.HanpunTabbar(h === 'closed' || h === 'hot' ? '' : h);
  }
  /* 📱 아래 고정 메뉴(2026-12-10): 마감 임박 탭 · 지역 고르기 · 달력 보기로 바로 간다. */
  function goTab(h) {
    if (window.HanpunMine) window.HanpunMine.close();
    var ev = nav.querySelector('[data-nav="events"]');
    if (ev) setActive(ev, true);
    var listBtn = document.querySelector('[data-view="list"]');
    var calBtn = document.querySelector('[data-view="calendar"]');
    if (h === 'calendar') {
      activateTab('all');
      if (calBtn && calBtn.getAttribute('aria-pressed') !== 'true') calBtn.click();
    } else {
      if (listBtn && listBtn.getAttribute('aria-pressed') !== 'true') listBtn.click();
      // 하단 '1분 컷'(2026-12-13, 우리 동네 자리)은 목록의 '⚡ 1분 컷' 탭을 연다
      activateTab(h === 'urgent' || h === 'quick' ? h : 'all');
    }
    setTimeout(function () {
      scrollToEl(document.querySelector('.toolbar'));
      if (h === 'region') {
        var sel = document.getElementById('region');
        if (sel) {
          try { sel.focus({ preventScroll: true }); if (sel.showPicker) sel.showPicker(); } catch (e) {}
        }
      }
    }, 60);
  }
  /* 🎞️ 히어로 슬라이드(2026-12-10): 5초마다 넘김 · 손가락으로 밀기 · 점 누르기.
     마우스를 올리거나 탭을 숨기면 멈춘다. 움직임 줄이기 설정이면 자동으로 넘기지 않는다. */
  (function () {
    var ago = document.getElementById('hero-ago');
    if (ago) {
      var gen = ago.getAttribute('data-gen') || '';
      var t = Date.parse(gen.replace(' ', 'T') + ':00+09:00');
      var tick = function () {
        if (isNaN(t)) return;
        var m = Math.floor((Date.now() - t) / 60000);
        ago.textContent = m < 2 ? '방금 업데이트' : m < 60 ? m + '분 전 갱신' : m < 1440 ? Math.floor(m / 60) + '시간 전 갱신' : gen + ' 갱신';
      };
      tick();
      setInterval(tick, 30000);
    }
    /* 🧾 숫자 알약: 누르면 그 목록으로 */
    var pills = document.querySelector('.hero-pills');
    var heroGo = function (e) {
      var b = e.target.closest && e.target.closest('[data-hero-go]');
      if (!b) return;
      var go = b.getAttribute('data-hero-go');
      var toTools = function () { setTimeout(function () { var tb = document.querySelector('.toolbar'); if (tb) tb.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 80); };
      if (go === 'nosignup') {
        if (window.HanpunGo) window.HanpunGo('events');
        var f = document.getElementById('f-nosignup');
        if (f && f.getAttribute('aria-pressed') !== 'true') f.click();
        toTools();
      } else if (go === 'new' || go === 'urgent') {
        // 2026-12-19 키링 지적: '새로 +N'은 정렬만, '오늘 마감 N'은 마감 임박(3일) 탭으로만 넘어가 숫자가 안 맞았다.
        // 전체 목록에서 상세 필터(새로 올라온=오늘 / 마감=오늘)를 걸어 알약 숫자만큼만 보이게 한다.
        if (window.HanpunGo) window.HanpunGo('events');
        var advSel = document.getElementById(go === 'new' ? 'adv-new' : 'adv-due');
        var want = go === 'new' ? 'today' : '0';
        if (advSel && advSel.value !== want) { advSel.value = want; advSel.dispatchEvent(new Event('change', { bubbles: true })); }
        if (go === 'new') {
          var so = document.getElementById('sort');
          if (so && so.value !== 'new') { so.value = 'new'; so.dispatchEvent(new Event('change', { bubbles: true })); }
        }
        toTools();
      } else if (go === 'calendar') {
        // 2027-01-01 제안: '오늘 발표 17'을 누르면 그달 전체(455)가 아니라 오늘 날짜가 골라진 달력이 열린다
        if (window.HanpunGo) window.HanpunGo('calendar');
        if (window.HanpunCalPick) window.HanpunCalPick(b.getAttribute('data-date') || '', 'ann');
      } else if (window.HanpunGo) {
        window.HanpunGo(go);
      }
    };
    if (pills) pills.addEventListener('click', heroGo);
    var tkAll = document.querySelector('.tk-all');
    if (tkAll) tkAll.addEventListener('click', heroGo);
    /* 📰 '방금 올라온' 한 줄: 4초마다 다음 이벤트로. 마우스를 올리거나 탭이 숨으면 멈춘다 */
    var tk = document.getElementById('hero-ticker');
    if (!tk) return;
    var items = tk.querySelectorAll('.tk-item');
    if (items.length < 2) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var cur = 0, paused = false;
    tk.addEventListener('mouseenter', function () { paused = true; });
    tk.addEventListener('mouseleave', function () { paused = false; });
    setInterval(function () {
      if (paused || document.hidden) return;
      items[cur].hidden = true;
      cur = (cur + 1) % items.length;
      items[cur].hidden = false;
    }, 4000);
  })();
  window.HanpunGo = function (h) {
    if (h === 'mine' || h === 'ann') { if (window.HanpunMine) window.HanpunMine.open(h === 'ann' ? 'ann' : ''); }
    else if (h === 'events') {
      if (window.HanpunMine) window.HanpunMine.close();
      var lb = document.querySelector('[data-view="list"]');
      if (lb && lb.getAttribute('aria-pressed') !== 'true') lb.click();
      var ev = nav.querySelector('[data-nav="events"]');
      if (ev) setActive(ev, true);
      activateTab('all');
      scrollToEl(document.querySelector('.toolbar'));
    } else goTab(h);
    if (window.HanpunTabbar) window.HanpunTabbar(h);
  };
  window.addEventListener('hashchange', applyHash);
  setTimeout(applyHash, 60);
  // 다른 페이지의 하단 메뉴로 들어오면(index.html#urgent·#quick …) 첫 화면이 다 그려진 뒤 목록으로 한 번 더 내려간다
  // — 60ms 때는 위쪽 상자들이 아직 자리를 잡지 않아 맨 위에 머물렀다(2026-12-13).
  (function () {
    var listHash = ['events', 'closed', 'urgent', 'quick', 'region', 'calendar'];
    function settle() {
      var h = String(location.hash || '').replace(/^#/, '');
      if (listHash.indexOf(h) >= 0) setTimeout(function () { scrollToEl(document.querySelector('.toolbar')); }, 120);
    }
    if (document.readyState === 'complete') settle();
    else window.addEventListener('load', settle);
  })();
})();
