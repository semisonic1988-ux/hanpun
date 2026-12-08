
/* 발표 확인 · 당첨 인증 — 한푼줍줍 전용 카운터(Google Sheets)에 이벤트별 횟수만 쌓는다. */
(function () {
  var API = 'https://script.google.com/macros/s/AKfycbx1wd2I9elgmdZREEFL_XO1-Yo-TLj_4N114fOQhHSkkIrBt_YkOeffyUwV5M3NBnDd/exec';
  var STORE = 'hanpun_attest_v1';
  var BATCH = 45;          // 카운터 get은 한 번에 100키까지 → 블록 45개(90키)씩
  var MIN_BADGE = 3;       // 이 수 이상일 때만 숫자 배지 표시 (site_attest.ATTEST_MIN과 같아야 함)
  var canFetch = !!(window.fetch && window.Promise);
  if (!API) return;

  function loadMine() {
    try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveMine(map) {
    try { localStorage.setItem(STORE, JSON.stringify(map)); } catch (e) {}
  }
  var mine = loadMine();

  function toNum(value) {
    var n = Number(value);
    return (isFinite(n) && n > 0) ? Math.floor(n) : 0;
  }
  function blocks() {
    if (!document.querySelectorAll) return [];
    return Array.prototype.slice.call(document.querySelectorAll('.attest'));
  }
  function find(parent, cls) {
    if (!parent) return null;
    if (parent.querySelector) return parent.querySelector('.' + cls);
    return null;
  }
  function countEl(block, kind) {
    if (!block.querySelector) return null;
    return block.querySelector('[data-att-n="' + kind + '"]');
  }

  function paintCount(block, kind, value) {
    var n = toNum(value);
    if (block.setAttribute) block.setAttribute(kind === 'ann' ? 'data-ann-count' : 'data-win-count', String(n));
    var el = countEl(block, kind);
    if (!el) return;
    var b = find(el, 'b');
    if (b && b.textContent !== undefined) b.textContent = String(n);
    // 3건 미만은 숫자를 보여 주지 않는다 — 1~2명은 오해만 사고, 눌린 버튼·🏆 도장으로 충분하다.
    if (n >= MIN_BADGE) {
      el.hidden = false;
      if (el.removeAttribute) el.removeAttribute('hidden');
      if (el.style) el.style.display = '';
    } else {
      el.hidden = true;
      if (el.setAttribute) el.setAttribute('hidden', 'hidden');
      if (el.style) el.style.display = 'none';
    }
  }

  // 이 블록이 들어 있는 카드/아카이브 줄 — 내 당첨 필터에 쓰는 클래스를 토글한다.
  function ownerEl(block) {
    var node = block ? block.parentNode : null;
    while (node && node !== document) {
      if (node.getAttribute) {
        if (node.getAttribute('data-id') && node.classList &&
            (node.classList.contains('card') || node.classList.contains('arc-row'))) return node;
        if (node.classList && (node.classList.contains('card') || node.classList.contains('arc-row'))) return node;
      }
      node = node.parentNode;
    }
    return null;
  }

  function stampEl(block) {
    if (!block.querySelector) return null;
    return block.querySelector('[data-win-stamp]');
  }

  function paintMine(block) {
    var id = block.getAttribute ? (block.getAttribute('data-att-id') || '') : '';
    var state = mine[id] || {};
    ['ann', 'win'].forEach(function (kind) {
      var btn = block.querySelector ? block.querySelector('[data-attest-kind="' + kind + '"]') : null;
      if (!btn) return;
      btn.setAttribute('aria-pressed', state[kind] ? 'true' : 'false');
    });
    // 내가 당첨 인증한 이벤트에는 🏆 도장과 '내 당첨' 표시를 단다.
    var stamp = stampEl(block);
    if (stamp) {
      if (state.win) {
        stamp.hidden = false;
        if (stamp.removeAttribute) stamp.removeAttribute('hidden');
      } else {
        stamp.hidden = true;
        if (stamp.setAttribute) stamp.setAttribute('hidden', 'hidden');
      }
    }
    var owner = ownerEl(block);
    if (owner && owner.classList) {
      if (state.win) owner.classList.add('is-mywin');
      else owner.classList.remove('is-mywin');
    }
  }

  // 상단 '🏆 내 당첨 N건' — 내가 당첨 인증한 이벤트 수. 0건이면 숨긴다.
  function myWinCount() {
    var n = 0;
    blocks().forEach(function (b) {
      var id = b.getAttribute ? (b.getAttribute('data-att-id') || '') : '';
      if (id && mine[id] && mine[id].win) n += 1;
    });
    return n;
  }

  function updateMyWin() {
    var el = (document.getElementById ? document.getElementById('mywin-toggle') : null);
    if (!el) return;
    var n = myWinCount();
    el.textContent = n ? '🏆 내 당첨 ' + n + '건' : '';
    el.hidden = n === 0;
  }

  // '🏆 내 당첨 N건'을 누르면 마감·발표확인 탭에서 내 당첨 카드로 데려간다.
  function revealMyWins() {
    var tab = (document.getElementById ? document.getElementById('tab-closed') : null);
    if (tab && tab.getAttribute && tab.getAttribute('aria-selected') !== 'true' && tab.click) tab.click();
    var more = (document.getElementById ? document.getElementById('more') : null);
    var tries = 0;
    function pickVisible() {
      var list = (document.querySelectorAll ? document.querySelectorAll('.card.is-mywin, .arc-row.is-mywin') : []);
      for (var i = 0; i < list.length; i += 1) {
        if (!list[i].classList || !list[i].classList.contains('is-hidden')) return list[i];
      }
      return null;
    }
    function step() {
      var first = pickVisible();
      if (!first && tries < 6 && more && more.click && !more.hidden) {
        tries += 1;
        more.click();
        setTimeout(step, 70);
        return;
      }
      if (!first) return;
      if (first.scrollIntoView) first.scrollIntoView({block: 'center'});
      if (first.classList) {
        first.classList.add('is-focus');
        setTimeout(function () { first.classList.remove('is-focus'); }, 2600);
      }
    }
    setTimeout(step, 80);
  }

  var msgTimers = {};
  function say(block, text) {
    var el = find(block, 'att-msg');
    if (!el || el.textContent === undefined) return;
    el.textContent = text;
    var key = block.getAttribute ? (block.getAttribute('data-att-id') || '') : '';
    if (msgTimers[key]) { try { clearTimeout(msgTimers[key]); } catch (e) {} }
    msgTimers[key] = setTimeout(function () { el.textContent = ''; }, 3200);
  }

  function request(kind, key) {
    var url = API + '?mode=' + kind + '&key=' + encodeURIComponent(key) + '&t=' + new Date().getTime();
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('http ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error('bad payload');
      return data;
    });
  }

  function getCounts(keys) {
    var url = API + '?mode=get&keys=' + encodeURIComponent(keys.join(',')) + '&t=' + new Date().getTime();
    return fetch(url, { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('http ' + res.status);
      return res.json();
    }).then(function (data) {
      if (!data || data.ok !== true) throw new Error('bad payload');
      return data.counts || {};
    });
  }

  function attest(block, btn) {
    var kind = btn.getAttribute('data-attest-kind');
    if (kind !== 'ann' && kind !== 'win') return;
    var id = block.getAttribute('data-att-id') || '';
    if (!id) return;
    var state = mine[id] = mine[id] || {};
    if (state[kind]) {
      say(block, '이 기기에서는 이미 남기셨어요. 고맙습니다!');
      return;
    }
    var key = block.getAttribute(kind === 'ann' ? 'data-ann-key' : 'data-win-key') || '';
    if (!canFetch || !key) {
      say(block, '지금은 저장이 안 돼요. 잠시 뒤 다시 눌러 주세요.');
      return;
    }
    var cur = toNum(block.getAttribute(kind === 'ann' ? 'data-ann-count' : 'data-win-count'));
    var annCur = toNum(block.getAttribute('data-ann-count'));
    var annKey = block.getAttribute('data-ann-key') || '';
    var autoAnn = (kind === 'win' && annKey && !state.ann);
    btn.setAttribute('aria-pressed', 'true');
    paintCount(block, kind, cur + 1);
    if (autoAnn) paintCount(block, 'ann', annCur + 1);
    state[kind] = 1;
    if (autoAnn) state.ann = 1;
    mine[id] = state;
    saveMine(mine);
    paintMine(block);
    updateMyWin();
    say(block, kind === 'win' ? '당첨 인증을 남겼어요. 축하드려요! 🏆 도장을 찍었어요.' : '발표 확인을 남겼어요. 다음 사람에게 도움이 돼요.');
    request('hit', key).then(function (data) {
      if (typeof data.value === 'number') paintCount(block, kind, data.value);
      if (autoAnn) {
        request('hit', annKey).then(function (annData) {
          if (typeof annData.value === 'number') paintCount(block, 'ann', annData.value);
        })['catch'](function () {});
      }
    })['catch'](function () {
      paintCount(block, kind, cur);
      delete state[kind];
      if (autoAnn) {
        paintCount(block, 'ann', annCur);
        delete state.ann;
      }
      mine[id] = state;
      saveMine(mine);
      paintMine(block);
      updateMyWin();
      say(block, '지금은 저장이 안 돼요. 잠시 뒤 다시 눌러 주세요.');
    });
  }

  if (document.addEventListener) {
    document.addEventListener('click', function (ev) {
      var t = ev ? ev.target : null;
      // '🏆 내 당첨 N건' — 누르면 내가 당첨 인증한 이벤트만 모아 본다(다시 누르면 해제).
      var node = t;
      while (node && node !== document) {
        if (node.getAttribute && node.getAttribute('id') === 'mywin-toggle') {
          if (ev && ev.preventDefault) ev.preventDefault();
          revealMyWins();
          return;
        }
        node = node.parentNode;
      }
      var btn = null;
      while (t && t !== document) {
        if (t.getAttribute && t.getAttribute('data-attest-kind')) { btn = t; break; }
        t = t.parentNode;
      }
      if (!btn) return;
      var block = btn.parentNode;
      while (block && block !== document) {
        if (block.getAttribute && block.getAttribute('data-att-id')) break;
        block = block.parentNode;
      }
      if (!block || block === document) return;
      if (ev && ev.preventDefault) ev.preventDefault();
      attest(block, btn);
    });
  }

  // 화면의 현재 값을 한 번 더 읽어 최신으로 맞춘다(빌드 값이 이미 있으니 실패해도 그대로).
  function refresh() {
    if (!canFetch) return;
    var list = blocks();
    if (!list.length) return;
    var at = 0;
    function step() {
      var chunk = list.slice(at, at + BATCH);
      if (!chunk.length) return;
      at += chunk.length;
      var keys = [];
      chunk.forEach(function (b) {
        var a = b.getAttribute ? b.getAttribute('data-ann-key') : '';
        var w = b.getAttribute ? b.getAttribute('data-win-key') : '';
        if (a && keys.indexOf(a) === -1) keys.push(a);
        if (w && keys.indexOf(w) === -1) keys.push(w);
      });
      if (!keys.length) return;
      getCounts(keys).then(function (counts) {
        chunk.forEach(function (b) {
          var a = b.getAttribute ? b.getAttribute('data-ann-key') : '';
          var w = b.getAttribute ? b.getAttribute('data-win-key') : '';
          if (a && typeof counts[a] === 'number') paintCount(b, 'ann', counts[a]);
          if (w && typeof counts[w] === 'number') paintCount(b, 'win', counts[w]);
        });
      })['catch'](function () {}).then(function () {
        setTimeout(step, 140);
      });
    }
    setTimeout(step, 260);
  }

  blocks().forEach(paintMine);
  updateMyWin();
  refresh();
})();
