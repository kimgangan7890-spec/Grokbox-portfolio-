'use strict';
// 공통 헬퍼. 사용자 입력은 항상 textContent로만 출력한다.
async function api(path, options) {
  const opts = Object.assign({ headers: {} }, options || {});
  if (opts.body !== undefined && typeof opts.body !== 'string') {
    opts.body = JSON.stringify(opts.body);
    opts.headers['Content-Type'] = 'application/json';
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch (e) {
    throw new Error('서버에 연결할 수 없습니다.');
  }
  let data = null;
  try { data = await res.json(); } catch (e) { /* 본문 없음 */ }
  if (!res.ok) {
    throw new Error((data && data.error) || '요청 처리 중 오류가 발생했습니다. (' + res.status + ')');
  }
  return data;
}

function showError(msg) {
  const box = document.getElementById('error');
  if (!box) return;
  box.textContent = msg;
  box.classList.remove('hidden');
}

function clearError() {
  const box = document.getElementById('error');
  if (!box) return;
  box.textContent = '';
  box.classList.add('hidden');
}

// /e/:id 또는 /e/:id/results 에서 id 추출
function getEventId() {
  const m = location.pathname.match(/^\/e\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

// 요소 생성 (텍스트는 textContent로만 설정)
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return s;
  const days = ['일', '월', '화', '수', '목', '금', '토'];
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return s + ' (' + days[d.getDay()] + ')';
}
