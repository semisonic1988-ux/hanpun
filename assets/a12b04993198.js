
(function () {
  var list = document.getElementById('arc-list');
  if (!list) return;
  var q = document.getElementById('arc-q');
  var host = document.getElementById('arc-host');
  var ann = document.getElementById('arc-ann');
  var reset = document.getElementById('arc-reset');
  var countEl = document.getElementById('arc-count');
  var moreBtn = document.getElementById('arc-more');
  var moreWrap = document.getElementById('arc-more-wrap');
  var emptyEl = document.getElementById('arc-empty');
  var monthBtns = Array.prototype.slice.call(document.querySelectorAll('.arc-month-btn'));
  var rows = Array.prototype.slice.call(list.querySelectorAll('.arc-row'));
  var page = parseInt(list.getAttribute('data-page') || '60', 10) || 60;
  var limit = page;
  var month = '';

  function norm(s) { return String(s || '').replace(/\s+/g, ' ').trim().toLowerCase(); }

  function matches(row) {
    if (month && (row.getAttribute('data-month') || '') !== month) return false;
    if (ann && ann.checked && !(Number(row.getAttribute('data-ann-count')) > 0)) return false;
    var wantHost = host ? host.value : '';
    if (wantHost && (row.getAttribute('data-host') || '') !== wantHost) return false;
    var term = norm(q ? q.value : '');
    if (term && norm(row.getAttribute('data-text')).indexOf(term) === -1) return false;
    return true;
  }

  function apply() {
    var matched = 0;
    rows.forEach(function (row) {
      if (matches(row)) {
        matched += 1;
        row.hidden = matched > limit;
      } else {
        row.hidden = true;
      }
    });
    // 보이는 줄이 없는 달은 제목째 숨긴다.
    Array.prototype.slice.call(list.querySelectorAll('.arc-month')).forEach(function (sec) {
      var any = false;
      Array.prototype.slice.call(sec.querySelectorAll('.arc-row')).forEach(function (row) {
        if (!row.hidden) any = true;
      });
      sec.hidden = !any;
    });
    if (countEl) {
      countEl.innerHTML = '<b>' + Math.min(matched, limit).toLocaleString('ko-KR') +
        '</b>건 표시 중 · 전체 <b>' + matched.toLocaleString('ko-KR') + '건</b>';
    }
    if (emptyEl) emptyEl.hidden = matched !== 0;
    if (moreWrap && moreBtn) {
      if (matched > limit) {
        moreWrap.hidden = false;
        moreBtn.textContent = Math.min(matched, limit).toLocaleString('ko-KR') + ' / 전체 ' +
          matched.toLocaleString('ko-KR') + '건 · 더 보기';
      } else {
        moreWrap.hidden = true;
      }
    }
    if (reset) reset.hidden = !(month || (host && host.value) || (ann && ann.checked) || norm(q ? q.value : ''));
  }

  monthBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      month = btn.getAttribute('data-month') || '';
      monthBtns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
      limit = page;
      apply();
    });
  });
  if (q) q.addEventListener('input', function () { limit = page; apply(); });
  if (host) host.addEventListener('change', function () { limit = page; apply(); });
  if (ann) ann.addEventListener('change', function () { limit = page; apply(); });
  if (moreBtn) moreBtn.addEventListener('click', function () { limit += page; apply(); });
  if (reset) reset.addEventListener('click', function () {
    month = '';
    monthBtns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-month') === '' ? 'true' : 'false'); });
    if (q) q.value = '';
    if (host) host.value = '';
    if (ann) ann.checked = false;
    limit = page;
    apply();
  });
  apply();
})();
