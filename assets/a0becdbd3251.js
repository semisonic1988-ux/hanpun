
(function () {
  var DONE_KEY = 'hanpun_done_ids';
  // data.json(같은 폴더)을 읽어 후보를 만들고, 없으면 아래 샘플로 동작한다.
  var SAMPLE = [
    {id:'sample-1', displayTitle:'겨울 간식 자판기 응원하고 커피 받자', displayHost:'우리은행', prize:'메가커피 아메리카노 (9,000명)',
     method:'설문', difficulty:'1~2분', endDate:'2026-12-31', daysLeft:24, kind:'설문', easy:true, noSignup:true,
     url:'https://hanpun.xyz/', summary:'자판기에서 받고 싶은 간식을 남기면 추첨으로 증정'},
    {id:'sample-2', displayTitle:'비급여 진료비 퀴즈 풀고 네이버페이 받자', displayHost:'건강보험심사평가원', prize:'네이버페이 5천원 (100명)',
     method:'퀴즈', difficulty:'1~2분', endDate:'2026-12-13', daysLeft:6, kind:'퀴즈', easy:true, noSignup:true,
     url:'https://hanpun.xyz/', summary:'OX 퀴즈 정답을 고르면 응모 완료'},
    {id:'sample-3', displayTitle:'엘프 인증하고 상품권 3만원 받자', displayHost:'신세계V', prize:'신세계백화점 상품권 3만원권 (100명)',
     method:'설문', difficulty:'1~2분', endDate:'2026-12-24', daysLeft:17, kind:'설문', easy:true, noSignup:false,
     url:'https://hanpun.xyz/', summary:'앱에서 엘프 인증 후 간단 설문에 답하면 응모'},
    {id:'sample-4', displayTitle:'연하우표 퀴즈 맞히고 기념품 받자', displayHost:'한국우표포털', prize:'연하우표 기념품 (200명)',
     method:'퀴즈', difficulty:'1~2분', endDate:'2026-12-20', daysLeft:13, kind:'퀴즈', easy:true, noSignup:true,
     url:'https://hanpun.xyz/', summary:'우표에 담긴 동물을 맞히면 응모 완료'},
    {id:'sample-5', displayTitle:'뉴스포털 만족도 조사하고 네이버페이 받자', displayHost:'경기도', prize:'네이버페이 5천원 (400명)',
     method:'설문', difficulty:'3~5분', endDate:'2026-12-18', daysLeft:11, kind:'설문', easy:false, noSignup:true,
     url:'https://hanpun.xyz/', summary:'홈페이지 하단 만족도 조사에 답하면 응모'},
    {id:'sample-6', displayTitle:'디지털 소통 온라인 조사 참여하고 커피 받자', displayHost:'문화체육관광부', prize:'커피 교환권 (450명) 외 1종',
     method:'설문', difficulty:'1~3분', endDate:'2026-12-13', daysLeft:6, kind:'설문', easy:true, noSignup:true,
     url:'https://hanpun.xyz/', summary:'구글폼 설문에 답하면 응모 완료'}
  ];

  var events = SAMPLE;
  var picked = null;
  var lastId = '';

  function doneIds() {
    try {
      var raw = localStorage.getItem(DONE_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }
  function saveDone(ids) {
    try { localStorage.setItem(DONE_KEY, JSON.stringify(ids)); } catch (e) {}
  }
  function isDone(id) { return doneIds().indexOf(id) !== -1; }

  function candidates() {
    var done = doneIds();
    return events.filter(function (e) {
      if (e.closed) return false;
      if (done.indexOf(String(e.id)) !== -1) return false;
      if (!(e.easy || e.noSignup)) return false;
      return !!(e.url || '').trim();
    });
  }

  function dday(e) {
    if (e.daysLeft === 0) return {text: '오늘 마감', cls: 'urgent'};
    if (typeof e.daysLeft === 'number') {
      return {text: 'D-' + e.daysLeft, cls: e.daysLeft <= 3 ? 'urgent' : (e.daysLeft <= 7 ? 'soon' : '')};
    }
    return {text: e.endDate ? '~' + e.endDate.slice(5).replace('-', '/') : '상시', cls: ''};
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c];
    });
  }
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  function cardHtml(e) {
    var d = dday(e);
    return '<article class="card">' +
      '<div class="card-top"><span class="host">' + esc(e.displayHost || e.host || '주최 측') + '</span>' +
      '<span class="dday ' + d.cls + '">' + esc(d.text) + '</span></div>' +
      '<h3 class="card-title">' + esc(e.displayTitle || e.title) + '</h3>' +
      '<p class="card-sum"><span class="pill">' + esc(e.difficulty || '1~3분') + '</span>' +
      '<span class="pill brand">' + esc(e.method || '참여') + '</span></p>' +
      '</article>';
  }

  function renderPreview() {
    var pool = candidates();
    var done = doneIds().length;
    document.getElementById('pool').textContent = pool.length;
    document.getElementById('pool-done').textContent = done ? '내가 체크한 ' + done + '건은 제외' : '';
    var box = document.getElementById('preview');
    if (!pool.length) {
      box.innerHTML = '<p class="sheet-note">지금은 뽑을 수 있는 이벤트가 없어요. 마감된 건과 체크한 건은 후보에서 빠집니다.</p>';
      return;
    }
    // 후보 미리보기는 마감이 가까운 4건만.
    var near = pool.slice().sort(function (a, b) {
      var x = typeof a.daysLeft === 'number' ? a.daysLeft : 9999;
      var y = typeof b.daysLeft === 'number' ? b.daysLeft : 9999;
      return x - y;
    }).slice(0, 4);
    box.innerHTML = near.map(cardHtml).join('');
  }

  function openSheet(e, again) {
    var d = dday(e);
    document.getElementById('sheet-title').textContent = e.displayTitle || e.title;
    document.getElementById('sheet-host').textContent = (e.displayHost || e.host || '주최 측') + ' · ' + (e.kind || '이벤트');
    document.getElementById('spec-prize').innerHTML = '<b>' + esc(e.prize || '링크에서 확인') + '</b>';
    document.getElementById('spec-end').innerHTML = '<span class="dday ' + d.cls + '">' + esc(d.text) + '</span>' +
      (e.endDate ? ' <span style="color:var(--muted);font-size:12px">~' + esc(e.endDate.slice(5).replace('-', '/')) + '</span>' : '');
    document.getElementById('spec-method').textContent = (e.method || '참여') + (e.summary ? ' · ' + e.summary : '');
    document.getElementById('spec-diff').textContent = e.difficulty || '1~3분';
    document.getElementById('sheet-join').href = e.url || '#';
    var doneBtn = document.getElementById('sheet-done');
    var on = isDone(String(e.id));
    doneBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    doneBtn.textContent = on ? '✓ 참여완료 (누르면 취소)' : '✓ 참여완료';
    document.getElementById('sheet-wrap').classList.add('open');
    document.body.style.overflow = 'hidden';
    if (again) toast('한 건 다시 뽑았어요');
  }

  function closeSheet() {
    document.getElementById('sheet-wrap').classList.remove('open');
    document.body.style.overflow = '';
  }

  function roll() {
    var pool = candidates();
    if (!pool.length) {
      renderPreview();
      toast('지금은 뽑을 수 있는 이벤트가 없어요');
      return;
    }
    var next = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && String(next.id) === lastId) {
      var others = pool.filter(function (e) { return String(e.id) !== lastId; });
      next = others[Math.floor(Math.random() * others.length)];
    }
    lastId = String(next.id);
    picked = next;
    openSheet(next, false);
  }

  document.getElementById('roll').addEventListener('click', roll);
  document.getElementById('fab').addEventListener('click', roll);
  document.getElementById('sheet-again').addEventListener('click', function () {
    var pool = candidates();
    if (!pool.length) { closeSheet(); toast('후보를 다 뽑았어요'); renderPreview(); return; }
    roll();
  });
  document.getElementById('sheet-done').addEventListener('click', function () {
    if (!picked) return;
    var id = String(picked.id);
    var ids = doneIds();
    var i = ids.indexOf(id);
    if (i >= 0) ids.splice(i, 1); else ids.push(id);
    saveDone(ids);
    var on = i < 0;
    var btn = document.getElementById('sheet-done');
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.textContent = on ? '✓ 참여완료 (누르면 취소)' : '✓ 참여완료';
    toast(on ? '참여완료로 체크했어요' : '체크를 해제했어요');
    renderPreview();
  });
  document.getElementById('sheet-x').addEventListener('click', closeSheet);
  document.getElementById('sheet-bg').addEventListener('click', closeSheet);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeSheet(); });

  renderPreview();

  // 같은 폴더의 data.json이 있으면 실제 이벤트로 교체한다(로컬 서버로 띄울 때).
  if (typeof fetch === 'function') {
    fetch('data.json', {cache: 'no-store'}).then(function (r) {
      if (!r.ok) throw new Error('no data');
      return r.json();
    }).then(function (j) {
      if (j && Array.isArray(j.events) && j.events.length) {
        events = j.events;
        renderPreview();
      }
    }).catch(function () {});
  }
})();
