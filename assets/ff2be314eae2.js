
/* 간단 참여 30초 컷 — 가로로 넘치는 화면(휴대폰)에서 3.8초마다 다음 카드로 부드럽게 넘어간다.
   마우스를 올리거나 손으로 넘기는 동안에는 멈추고, 손을 떼면 다시 돈다. */
(function () {
  var list = document.querySelector('.quick-list');
  if (!list) return;
  var still = false;
  try { still = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) {}
  if (still) return;   // 움직임 줄이기를 켠 분에게는 자동으로 넘기지 않는다

  var INTERVAL = 3800;   // 다음 카드까지 머무는 시간
  var PAUSE_AFTER = 8000; // 손으로 넘긴 뒤 다시 돌기까지
  var hovering = false;
  var focused = false;
  var pausedUntil = 0;
  var inView = true;
  var selfScrollAt = 0;

  function nowMs() { try { return Date.now(); } catch (e) { return 0; } }
  function pointerOn() {
    // 이벤트가 아니라 지금 포인터가 그 영역 위에 있는지로 본다(카드 사이 여백도 포함).
    try { if (zone.matches && zone.matches(':hover')) return true; } catch (e) {}
    try { if (list.matches && list.matches(':hover')) return true; } catch (e) {}
    return false;
  }
  function allowed() {
    if (document.hidden || !inView) return false;
    if (hovering || focused || pointerOn()) return false;   // 마우스를 올리거나 입력 중이면 멈춘다
    if (nowMs() < pausedUntil) return false;                // 손으로 넘긴 직후에는 잠시 쉰다
    return true;
  }
  function step() {
    var first = list.querySelector('.quick-card');
    if (!first) return 0;
    var gap = 8;
    try {
      var cs = window.getComputedStyle ? window.getComputedStyle(list) : null;
      var g = cs ? (cs.columnGap || cs.gap) : '';
      if (g && g !== 'normal') gap = parseFloat(g) || 8;
    } catch (e) {}
    return Math.round(first.getBoundingClientRect().width + gap);
  }
  function maxLeft() { return (list.scrollWidth || 0) - (list.clientWidth || 0); }

  function advance() {
    var w = step();
    if (!w || maxLeft() < 8) return;   // 한 화면에 다 들어오면 넘길 것이 없다
    var next = (list.scrollLeft || 0) + w;
    if (next >= maxLeft() - 4) next = 0;   // 마지막 카드 다음은 처음으로
    selfScrollAt = nowMs();
    try { list.scrollTo({ left: next, behavior: 'smooth' }); }
    catch (e) { list.scrollLeft = next; }
  }

  setInterval(function () { if (allowed()) advance(); }, INTERVAL);

  // 마우스를 올린 동안 / 키보드로 들어와 있는 동안은 멈춘다.
  // 카드 사이 여백으로 포인터가 옮겨 가도 풀리지 않도록 넓은 영역(섹션)을 기준으로 본다.
  var zone = list.closest ? (list.closest('.quick-picks') || list) : list;
  zone.addEventListener('mouseenter', function () { hovering = true; });
  zone.addEventListener('mouseleave', function () { hovering = false; });
  zone.addEventListener('mousemove', function () { hovering = true; });
  list.addEventListener('focusin', function () { focused = true; });
  list.addEventListener('focusout', function () { focused = false; });
  // 손으로 넘기거나 굴리면 잠시 멈춘다.
  ['pointerdown', 'touchstart', 'wheel'].forEach(function (ev) {
    list.addEventListener(ev, function () { pausedUntil = nowMs() + PAUSE_AFTER; }, { passive: true });
  });

  // 화면에 보이는 동안에만 넘긴다(다른 곳을 보고 있을 때 저절로 움직이지 않게).
  if (window.IntersectionObserver) {
    new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { inView = !!en.isIntersecting; });
    }, { threshold: 0.25 }).observe(list);
  }

  // 손으로 넘긴 위치에서 이어서 돌도록, 자동 스크롤이 아닌 스크롤은 잠시 쉬게 한다.
  list.addEventListener('scroll', function () {
    if (nowMs() - selfScrollAt < 900) return;
    pausedUntil = nowMs() + 2500;
  }, { passive: true });
})();
