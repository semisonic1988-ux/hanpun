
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
    } else if (h === 'mine') {
      if (window.HanpunMine) window.HanpunMine.open();
    } else if (h === 'hot' || h === 'top3' || h === 'hot-top3') {
      var top = nav.querySelector('[data-nav="top"]');
      if (top) setActive(top, true);
      revealTop(6);
    } else if (h === 'urgent' || h === 'region' || h === 'calendar') {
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
      activateTab(h === 'urgent' ? 'urgent' : 'all');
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
  window.HanpunGo = function (h) {
    if (h === 'mine') { if (window.HanpunMine) window.HanpunMine.open(); }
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
})();
