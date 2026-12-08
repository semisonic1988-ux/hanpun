
/* 방문자 수: 무료 카운터(Abacus)로 오늘·전체 방문을 집계한다. 실패하면 배지 그림으로 대신 보여 준다. */
(function () {
  var todayEl = document.getElementById('visit-today');
  var totalEl = document.getElementById('visit-total');
  var wrap = document.getElementById('visit-box');
  if (!todayEl || !totalEl || !wrap || !window.fetch || !window.Promise) return;
  var API = 'https://abacus.jasoncameron.dev';
  var NS = 'hanpun.xyz';
  var SESSION_KEY = 'hanpun-visit-counted';

  function dayKey() {
    try {
      return new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'})
        .format(new Date()).replace(/-/g, '');
    } catch (e) {
      var d = new Date(Date.now() + 9 * 3600 * 1000);
      return d.getUTCFullYear() + ('0' + (d.getUTCMonth() + 1)).slice(-2) + ('0' + d.getUTCDate()).slice(-2);
    }
  }

  function call(mode, key) {
    return fetch(API + '/' + mode + '/' + NS + '/' + key, {cache: 'no-store'})
      .then(function (res) {
        if (!res.ok) throw new Error('counter ' + res.status);
        return res.json();
      })
      .then(function (data) {
        if (!data || typeof data.value !== 'number') throw new Error('counter value');
        return data.value;
      });
  }

  function num(value) {
    try { return Number(value).toLocaleString('ko-KR'); } catch (e) { return String(value); }
  }

  function fallback() {
    wrap.innerHTML = '';
    var img = document.createElement('img');
    img.src = API + '/get/' + NS + '/visits/shield?style=flat&text=' + encodeURIComponent('방문') + '&bgcolor=4f46e5';
    img.alt = '전체 방문자 수';
    img.loading = 'lazy';
    img.onerror = function () { wrap.className = 'visit-box is-failed'; };
    wrap.appendChild(img);
  }

  var day = dayKey();
  var counted = false;
  try { counted = window.sessionStorage.getItem(SESSION_KEY) === day; } catch (e) {}
  var mode = counted ? 'get' : 'hit';

  Promise.all([
    call(mode, 'visits').catch(function () { return call('hit', 'visits'); }),
    call(mode, 'daily-' + day).catch(function () { return call('hit', 'daily-' + day); })
  ]).then(function (values) {
    todayEl.textContent = num(values[1]);
    totalEl.textContent = num(values[0]);
    try { window.sessionStorage.setItem(SESSION_KEY, day); } catch (e) {}
  }).catch(fallback);
})();
