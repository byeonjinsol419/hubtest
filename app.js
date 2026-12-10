'use strict';
/* 본초 땡시 – 플래시카드 · 30초 시험 */

const HERBS = window.HERBS;
const CHAPTERS = window.CHAPTERS;
const HERB_BY_ID = Object.fromEntries(HERBS.map((h) => [h.id, h]));
const BUILTIN = window.BUILTIN_PHOTOS || {};

/* ---------------- 유틸 ---------------- */
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const norm = (s) => String(s || '').normalize('NFC').replace(/[\s()（）·,.\-_/]/g, '');
function toast(msg, ms = 1800) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function h(html) { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; }

const hanjaText = (herb) => herb.hanja.join(', ');
const korText = (herb) => herb.kor.join(', ');
const originLabel = (herb) => (herb.originKind === '동물' ? '기원동물' : herb.originKind === '광물' ? '기원' : '기원식물');
const originText = (herb) => herb.origins.map((o) => (o.alts.length ? `${o.name}(${o.alts.join(', ')})` : o.name)).join(', ');

/* ---------------- 저장 (진행 기록) ---------------- */
const STORE_KEY = 'bonchou.v1';
const DEFAULT_STATE = {
  wrong: {},          // herbId -> 추가한 시각
  bookmarks: {},      // scopeKey -> { index, deck, order, at }
  stats: {},          // herbId -> { c, w }
  hidden: {},         // 앱에 포함된 사진 중 사용자가 지운 것: 파일 경로 -> 지운 시각
  settings: { strictTimeout: true, autoWrong: true, timeLimit: 30 },
};
let S = load();
function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!raw) return structuredClone(DEFAULT_STATE);
    return { ...structuredClone(DEFAULT_STATE), ...raw, settings: { ...DEFAULT_STATE.settings, ...(raw.settings || {}) } };
  } catch { return structuredClone(DEFAULT_STATE); }
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(S)); }
function setWrong(id, on) { if (on) S.wrong[id] = Date.now(); else delete S.wrong[id]; save(); }
function addStat(id, ok) { const s = (S.stats[id] ||= { c: 0, w: 0 }); ok ? s.c++ : s.w++; save(); }

/* ---------------- 사진 저장 (IndexedDB) ---------------- */
const DB_NAME = 'bonchou-photos';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('photos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction('photos', mode);
    const st = tx.objectStore('photos');
    const out = fn(st);
    tx.oncomplete = () => res(out && 'result' in out ? out.result : out);
    tx.onerror = () => rej(tx.error);
  });
}
const LOCAL = new Map(); // id -> { id, herbId, kind, label, blob, created, url }
const BUILTIN_UIDS = new Set();
for (const v of Object.values(BUILTIN)) for (const k of ['herb', 'plant']) for (const p of v[k] || []) if (p.uid) BUILTIN_UIDS.add(p.uid);

async function loadLocalPhotos() {
  try {
    const all = await idb('readonly', (st) => st.getAll());
    for (const p of all) { p.url = URL.createObjectURL(p.blob); LOCAL.set(p.id, p); }
  } catch (e) { console.warn('사진 DB를 열 수 없음', e); }
}
async function putLocalPhoto(p) {
  await idb('readwrite', (st) => st.put({ id: p.id, herbId: p.herbId, kind: p.kind, label: p.label || '', blob: p.blob, created: p.created }));
  p.url = URL.createObjectURL(p.blob); LOCAL.set(p.id, p);
}
async function deleteLocalPhoto(id) {
  await idb('readwrite', (st) => st.delete(id));
  const p = LOCAL.get(id); if (p) URL.revokeObjectURL(p.url); LOCAL.delete(id);
}

/* 약재별 사진 목록
   - 약재 사진: 직접 찍은 사진(앱 고정 + 기기 등록) 우선, 없으면 PDF 사진
   - 식물(기원) 사진: 전부 사용
   - 사용자가 지운 앱 사진(S.hidden)은 제외 */
function photosOf(herbId, kind) {
  const hidden = S.hidden || {};
  const b = ((BUILTIN[herbId] && BUILTIN[herbId][kind]) || []).filter((p) => !hidden[p.file]);
  const own = b.filter((p) => p.src !== 'pdf').map((p) => ({ url: p.file, file: p.file, label: p.label || '', src: 'own' }));
  const local = [...LOCAL.values()]
    .filter((p) => p.herbId === herbId && p.kind === kind && !BUILTIN_UIDS.has(p.id))
    .sort((a, b2) => a.created - b2.created)
    .map((p) => ({ url: p.url, label: p.label || '', src: 'local', id: p.id }));
  const mine = own.concat(local);
  const pdf = b.filter((p) => p.src === 'pdf').map((p) => ({ url: p.file, file: p.file, label: p.label || '', src: 'pdf' }));
  if (kind === 'plant') return mine.concat(pdf);
  return mine.length ? mine : pdf;
}
function photoStatus(herbId) {
  const herb = photosOf(herbId, 'herb'); const plant = photosOf(herbId, 'plant');
  return { herb: herb.length, plant: plant.length, pdfOnly: herb.length > 0 && herb.every((p) => p.src === 'pdf') };
}
// 정답 이름이 없는 식물 사진 = 기원 중 아무거나 정답
const plantCaption = (herb, p) => p.label || originText(herb);
const srcTag = (src) => (src === 'pdf' ? '<span class="tag pdf">PDF 사진</span>' : src === 'local' ? '<span class="tag local">기기에 저장</span>' : '');

/* ---------------- 범위(목차) ---------------- */
const CHAPTER_GROUPS = [];
for (const c of CHAPTERS) {
  const key = c.id.slice(0, 2);
  let g = CHAPTER_GROUPS.find((x) => x.key === key);
  if (!g) CHAPTER_GROUPS.push((g = { key, name: c.chapter, sections: [] }));
  g.sections.push(c);
}
// 범위 여러 개는 쉼표로 이어 붙임 (예: 'ch:c1,ch:c2') → 합집합
function herbsInScope(scope) {
  if (scope.includes(',')) {
    // 단원끼리는 합치고(1장+2장), 모양(약용부위)끼리도 합친 뒤, 둘 다 고르면 겹치는 것만 (예: 1장 중 뿌리)
    const all = scope.split(',');
    const parts = all.filter((x) => x.startsWith('part:'));
    const rest = all.filter((x) => !x.startsWith('part:'));
    const ids = (list) => new Set(list.flatMap((s1) => herbsInScope(s1).map((x) => x.id)));
    const A = rest.length ? ids(rest) : null;
    const B = parts.length ? ids(parts) : null;
    return HERBS.filter((x) => (!A || A.has(x.id)) && (!B || B.has(x.id)));
  }
  if (scope === 'all') return HERBS;
  if (scope === 'wrong') return HERBS.filter((x) => S.wrong[x.id]);
  const [t, v] = scope.split(':');
  if (t === 'ch') return HERBS.filter((x) => x.chapter.startsWith(v));
  if (t === 'sec') return HERBS.filter((x) => x.chapter === v);
  if (t === 'type') return HERBS.filter((x) => String(x.nameType) === v);
  if (t === 'part') return HERBS.filter((x) => x.part === v);
  return HERBS;
}
function scopeName(scope) {
  if (scope.includes(',')) {
    const all = scope.split(',');
    const parts = all.filter((x) => x.startsWith('part:')).map(scopeName).join('+');
    const rest = all.filter((x) => !x.startsWith('part:')).map(scopeName).join(' + ');
    return rest && parts ? `${rest} 중 ${parts}` : rest || parts;
  }
  if (scope === 'all') return '전체 약재';
  if (scope === 'wrong') return '오답노트';
  const [t, v] = scope.split(':');
  if (t === 'ch') return CHAPTER_GROUPS.find((g) => g.key === v).name;
  if (t === 'sec') { const c = CHAPTERS.find((x) => x.id === v); return `${c.short} ${c.section}`; }
  if (t === 'type') return window.NAME_TYPES[v];
  if (t === 'part') return (window.PARTS.find((x) => x.key === v) || {}).name || v;
  return scope;
}
function scopePickerHTML(selected) {
  const row = (scope, label, cls = '') => {
    const n = herbsInScope(scope).length;
    return `<button class="row ${cls} ${selected.split(',').includes(scope) ? 'sel' : ''}" data-scope="${scope}"><span class="check">✓</span><span class="grow">${label}</span><span class="meta">${n}개</span></button>`;
  };
  let html = `<div class="list">${row('all', '<b>전체 약재</b>')}${row('wrong', '오답노트')}</div>`;
  html += `<div class="section-title">목차별</div><div class="list">`;
  for (const g of CHAPTER_GROUPS) {
    html += row('ch:' + g.key, `<span class="hanja">${esc(g.name)}</span>`, 'chapter');
    if (g.sections.length > 1) for (const s of g.sections) html += row('sec:' + s.id, `<span class="hanja">${esc(s.section)}</span>`, 'sub');
  }
  html += `</div><div class="section-title">이름 유형별</div><div class="list">`;
  for (const k of [1, 2, 3]) html += row('type:' + k, window.NAME_TYPES[k]);
  html += `</div><div class="section-title">비슷한 약재 구별 · 단원과 같이 고르면 그 단원 안에서만</div><div class="list">`;
  for (const p of window.PARTS) html += row('part:' + p.key, p.name);
  return html + '</div>';
}

/* ---------------- 라우터 ---------------- */
let cleanup = null; // 화면을 떠날 때 정리할 함수 (타이머 등)
const routes = {};
function go(path) { if (location.hash !== '#' + path) location.hash = path; else render(); }
function render() {
  if (cleanup) { try { cleanup(); } catch {} cleanup = null; }
  closeModal();
  const path = location.hash.replace(/^#/, '') || '/';
  const [base, ...rest] = path.split('/').filter(Boolean);
  const fn = routes[base || ''] || routes[''];
  window.scrollTo(0, 0);
  fn(rest.map(decodeURIComponent));
}
window.addEventListener('hashchange', render);

function topbar(title, { back = '/', right = '', sub = '' } = {}) {
  return `<div class="topbar">${back !== null ? `<button class="iconbtn" data-go="${back}" aria-label="뒤로">‹</button>` : ''}<h1>${title}${sub ? ` <span class="sub">${sub}</span>` : ''}</h1>${right}</div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (b) { e.preventDefault(); go(b.dataset.go); }
});

/* ---------------- 모달 ---------------- */
function openModal(html, onMount) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `<div class="modal-bg"><div class="modal">${html}</div></div>`;
  const bg = root.firstElementChild;
  bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(); });
  onMount && onMount(bg.firstElementChild);
}
function closeModal() { document.getElementById('modal-root').innerHTML = ''; }
function confirmBox(msg, okText = '확인') {
  return new Promise((res) => {
    openModal(`<h2>${msg}</h2><div class="actions"><button class="btn" data-a="n">취소</button><button class="btn primary" data-a="y">${okText}</button></div>`, (m) => {
      m.querySelector('[data-a=n]').onclick = () => { closeModal(); res(false); };
      m.querySelector('[data-a=y]').onclick = () => { closeModal(); res(true); };
    });
  });
}

/* ================= 홈 ================= */
routes[''] = () => {
  const withPhoto = HERBS.filter((x) => photosOf(x.id, 'herb').length).length;
  $app.innerHTML = `
  <div class="page">
    <div class="home-head"><div class="logo">本草</div><h1>본초 땡시</h1><p>약재 사진을 보고 30초 안에</p></div>
    <div class="menu-grid">
      <button class="menu-btn primary" data-go="/flash"><span class="t">플래시카드</span><span class="d">사진 → 약재명 · 기원식물<br>목차별 · 순서/랜덤 · 북마크</span></button>
      <button class="menu-btn primary" data-go="/test"><span class="t">시험</span><span class="d">30초 제한<br>약재명(한글/한자) · 기원식물명</span></button>
      <button class="menu-btn" data-go="/practice"><span class="t">한자 연습</span><span class="d">한글 이름을 보고 한자 쓰기<br>시간 제한 없음</span></button>
      <button class="menu-btn" data-go="/photos"><span class="t">사진 등록</span><span class="d">약재 사진 있음 ${withPhoto} / ${HERBS.length}</span></button>
    </div>
    <div class="actions"><button class="btn" data-go="/settings">설정 · 백업</button></div>
  </div>`;
};

/* ================= 플래시카드: 범위 선택 ================= */
let flashScope = 'all';
let flashMode = 'herb';  // 'herb' 약재 사진 | 'plant' 기원식물 사진 | 'both' 같이
const flashOrder = 'seq'; // 시작은 항상 순서대로, 카드 화면의 '랜덤' 버튼으로 섞기
const FLASH_MODES = { herb: '약재', plant: '기원식물', both: '같이 보기' };
const bmKey = (scope, mode) => (mode === 'herb' ? scope : `${scope}|${mode}`);
// 카드 = 약재 모드/같이 모드: 약재 id, 기원식물 모드: "약재id\t사진id" (식물 사진 1장 = 카드 1장)
const plantPhotoKey = (p) => p.file || p.id;
// 식물 사진이 없는 약재는 약재 사진으로 대신 (sub: true)
function plantOrSub(herbId) {
  const pp = photosOf(herbId, 'plant');
  return pp.length ? pp : photosOf(herbId, 'herb').map((p) => ({ ...p, label: '', sub: true }));
}
function flashCards(scope, mode) {
  const list = herbsInScope(scope);
  if (mode !== 'plant') return list.map((x) => x.id);
  const out = [];
  for (const h of list) for (const g of plantGroups(h.id)) out.push(`${h.id}\t${g.label}`);
  return out;
}
const cardHerbId = (card) => card.split('\t')[0];
// 같은 기원(이름표가 같은 사진)끼리 한 묶음 → 카드 1장/문제 1개
function plantGroups(herbId) {
  const m = new Map();
  const single = HERB_BY_ID[herbId].origins.length === 1; // 기원이 하나뿐이면 전부 한 묶음
  for (const p of plantOrSub(herbId)) {
    const k = single ? '' : p.label || '';
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(p);
  }
  return [...m].map(([label, photos]) => ({ label, photos }));
}
routes.flash = (args) => {
  if (args[0] === 'run') return flashRun();
  const bm = S.bookmarks[bmKey(flashScope, flashMode)];
  const n = flashCards(flashScope, flashMode).length;
  $app.innerHTML = `${topbar('플래시카드')}
  <div class="page">
    <div class="section-title">볼 사진</div>
    <div class="seg" id="mode">${Object.entries(FLASH_MODES).map(([k, v]) => `<button data-m="${k}" class="${flashMode === k ? 'on' : ''}">${v}</button>`).join('')}</div>
    <p class="hint">${flashMode === 'herb' ? '약재 사진을 보고 약재명·기원식물 맞히기' : flashMode === 'plant' ? '식물 사진을 보고 기원식물 이름 맞히기 (같은 기원 사진은 한 카드에 묶음, 식물 사진이 없으면 약재 사진)' : '약재 사진과 식물 사진을 함께 보기'}</p>
    <div class="section-title">범위 · 여러 개 선택 가능</div>
    <div id="picker">${scopePickerHTML(flashScope)}</div>
    <div style="position:sticky;bottom:0;padding:14px 0 calc(6px + var(--safe-b));background:linear-gradient(transparent,var(--bg) 30%)">
      ${bm ? `<button class="btn big" id="resume" style="margin-bottom:10px">북마크에서 이어하기 · ${bm.index + 1}/${bm.deck.length} (${bm.order === 'rand' ? '랜덤' : '순서'})</button>` : ''}
      <button class="btn primary big" id="start" ${n ? '' : 'disabled'}>${n ? `시작하기 · ${esc(scopeName(flashScope))} · ${n}장` : '이 범위에 카드가 없어요'}</button>
    </div>
  </div>`;
  $app.querySelector('#mode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { flashMode = b.dataset.m; routes.flash([]); } };
  $app.querySelector('#picker').onclick = (e) => { const r = e.target.closest('[data-scope]'); if (r) { const y = window.scrollY; flashScope = toggleScope(flashScope, r.dataset.scope); routes.flash([]); window.scrollTo(0, y); } };
  $app.querySelector('#start').onclick = () => {
    const deck = flashCards(flashScope, flashMode);
    if (!deck.length) return toast('이 범위에 카드가 없어요');
    FC = { scope: flashScope, mode: flashMode, order: flashOrder, deck, index: 0 };
    go('/flash/run');
  };
  const r = $app.querySelector('#resume');
  if (r) r.onclick = () => {
    const all = new Set(flashCards(flashScope, flashMode));
    const valid = bm.deck.filter((c) => all.has(c));
    if (!valid.length) return toast('북마크한 카드가 없어졌어요');
    FC = { scope: flashScope, mode: flashMode, order: bm.order, deck: valid, index: Math.min(bm.index, valid.length - 1) };
    go('/flash/run');
  };
};

/* ================= 플래시카드: 실행 ================= */
let FC = null;
function flashRun() {
  if (!FC || !FC.deck.length) return go('/flash');
  const mode = FC.mode || 'herb';
  const key = bmKey(FC.scope, mode);
  let flipped = false;
  let herbIdx = 0;
  let plantIdx = 0;

  const stage = (list, idx, which, cap) => {
    const ph = list[idx];
    return `<div class="photo-stage">
      ${ph ? `<img src="${esc(ph.url)}" alt="">` : `<div class="nophoto">${cap ? esc(cap) + ' ' : ''}사진이 아직 없어요</div>`}
      ${cap ? `<span class="stage-cap">${esc(cap)}</span>` : ''}
      ${ph && ph.src === 'pdf' ? `<span class="src">${srcTag(ph.src)}</span>` : ''}
      ${list.length > 1 ? `<button class="nav l" data-p="-1" data-w="${which}">‹</button><button class="nav r" data-p="1" data-w="${which}">›</button><span class="count">${idx + 1}/${list.length}</span>` : ''}
    </div>`;
  };

  const draw = () => {
    const card = FC.deck[FC.index];
    const id = cardHerbId(card);
    const herb = HERB_BY_ID[id];
    const photos = photosOf(id, 'herb');
    const plants = photosOf(id, 'plant');
    herbIdx = Math.min(herbIdx, Math.max(0, photos.length - 1));
    plantIdx = Math.min(plantIdx, Math.max(0, plants.length - 1));
    const group = mode === 'plant' ? (plantGroups(id).find((g) => g.label === (card.split('\t')[1] || '')) || { label: '', photos: [] }) : null;
    if (group) plantIdx = Math.min(plantIdx, Math.max(0, group.photos.length - 1));
    const thePlant = group ? group.photos[plantIdx] : null;
    const bm = S.bookmarks[key];
    const isBm = bm && bm.index === FC.index && bm.deck.join() === FC.deck.join();

    let front;
    if (mode === 'plant') front = stage(group.photos, plantIdx, 'p', thePlant && thePlant.sub ? '식물 사진 없음 · 약재 사진' : '');
    else if (mode === 'both') front = `<div class="photo-pair">${stage(photos, herbIdx, 'h', '약재')}${stage(plants, plantIdx, 'p', herb.originKind === '식물' ? '식물' : '기원')}</div>`;
    else front = stage(photos, herbIdx, 'h', '');

    const back = mode === 'plant' ? `
          <div class="fc-back">
            ${thePlant ? `<img class="back-thumb" src="${esc(thePlant.url)}" alt="">` : ''}
            <div class="answer-origin"><div class="lbl">${originLabel(herb)}</div><div class="val big">${esc(thePlant ? plantCaption(herb, thePlant) : originText(herb))}</div></div>
            <div class="answer-sub"><span class="hanja">${esc(hanjaText(herb))}</span> ${esc(korText(herb))}</div>
            ${thePlant && thePlant.label && herb.origins.length > 1 ? `<div class="answer-note">이 약재의 기원 전체: ${esc(originText(herb))}</div>` : ''}
            ${herb.note ? `<div class="answer-note">${esc(herb.note)}</div>` : ''}
            <div class="fc-tap">카드를 누르면 사진으로 돌아가요</div>
          </div>` : `
          <div class="fc-back">
            <div class="answer-hanja">${herb.hanja.map(esc).join('<br>')}</div>
            <div class="answer-kor">${esc(korText(herb))}</div>
            <div class="answer-origin"><div class="lbl">${originLabel(herb)}</div><div class="val">${esc(originText(herb))}</div></div>
            ${herb.note ? `<div class="answer-note">${esc(herb.note)}</div>` : ''}
            ${plants.length ? `<div class="plant-grid">${plants.map((p) => `<figure><img src="${esc(p.url)}" alt=""><figcaption>${esc(plantCaption(herb, p))} ${srcTag(p.src)}</figcaption></figure>`).join('')}</div>` : ''}
            <div class="fc-tap">카드를 누르면 사진으로 돌아가요</div>
          </div>`;

    $app.innerHTML = `${topbar(esc(scopeName(FC.scope)) + (mode === 'herb' ? '' : ` · ${FLASH_MODES[mode]}`), {
      back: '/flash',
      sub: `${FC.index + 1} / ${FC.deck.length}`,
      right: `<button class="iconbtn ${FC.order === 'rand' ? 'on' : ''}" id="rand" title="누를 때마다 새로 섞기">랜덤</button>
              <button class="iconbtn ${FC.order === 'seq' ? 'on' : ''}" id="seq">순서</button>
              <button class="iconbtn ${isBm ? 'on' : ''}" id="bm">북마크</button>`,
    })}
    <div class="page fc-wrap">
      <div class="fc-progress"><div style="width:${((FC.index + 1) / FC.deck.length) * 100}%"></div></div>
      <div class="fc-card" id="card">
        ${!flipped ? `<div class="fc-front">${front}<div class="fc-tap">카드를 누르면 정답이 보여요</div></div>` : back}
      </div>
      <div class="fc-controls">
        <button class="btn" id="prev" ${FC.index === 0 ? 'disabled' : ''}>‹ 이전</button>
        <button class="btn star ${S.wrong[id] ? 'on' : ''}" id="wrong">${S.wrong[id] ? '오답노트 빼기' : '오답노트 넣기'}</button>
        <button class="btn primary" id="next">${FC.index === FC.deck.length - 1 ? '처음으로' : '다음 ›'}</button>
      </div>
    </div>`;

    const cardEl = $app.querySelector('#card');
    cardEl.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-p]');
      if (nav) {
        e.stopPropagation();
        const d = Number(nav.dataset.p);
        const pl = group ? group.photos : plants;
        if (nav.dataset.w === 'p') plantIdx = (plantIdx + d + pl.length) % pl.length;
        else herbIdx = (herbIdx + d + photos.length) % photos.length;
        draw(); return;
      }
      flipped = !flipped; draw();
    });
    swipe(cardEl, (dir) => move(dir));
    $app.querySelector('#prev').onclick = () => move(-1);
    $app.querySelector('#next').onclick = () => move(1);
    $app.querySelector('#wrong').onclick = () => { setWrong(id, !S.wrong[id]); toast(S.wrong[id] ? '오답노트에 넣었어요' : '오답노트에서 뺐어요'); draw(); };
    $app.querySelector('#bm').onclick = () => {
      if (isBm) { delete S.bookmarks[key]; save(); toast('북마크를 해제했어요'); }
      else { S.bookmarks[key] = { index: FC.index, deck: FC.deck.slice(), order: FC.order, at: Date.now() }; save(); toast(`북마크 저장 · ${FC.index + 1}번째 카드`); }
      draw();
    };
    $app.querySelector('#rand').onclick = () => {
      FC.deck = shuffle(FC.deck.slice()); FC.order = 'rand'; FC.index = 0; flipped = false; herbIdx = 0; plantIdx = 0;
      toast('새로 섞었어요'); draw();
    };
    $app.querySelector('#seq').onclick = () => {
      const cur = FC.deck[FC.index];
      const have = new Set(FC.deck);
      FC.deck = flashCards(FC.scope, mode).filter((c) => have.has(c));
      FC.order = 'seq'; FC.index = Math.max(0, FC.deck.indexOf(cur)); draw();
    };
  };
  const move = (d) => {
    if (d > 0 && FC.index === FC.deck.length - 1) FC.index = 0;
    else FC.index = Math.max(0, Math.min(FC.deck.length - 1, FC.index + d));
    flipped = false; herbIdx = 0; plantIdx = 0; draw();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') move(1);
    else if (e.key === 'ArrowLeft') move(-1);
    else if (e.key === ' ') { e.preventDefault(); flipped = !flipped; draw(); }
  };
  document.addEventListener('keydown', onKey);
  cleanup = () => document.removeEventListener('keydown', onKey);
  draw();
}
function swipe(el, cb) {
  let x0 = null, y0 = null;
  el.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) { e.preventDefault(); cb(dx < 0 ? 1 : -1); }
    x0 = null;
  });
}

/* ================= 시험: 설정 ================= */
const TEST_TYPES = {
  kor: { name: '약재명 · 한글', desc: '약재 사진을 보고 약재 이름을 타이핑' },
  hanja: { name: '약재명 · 한자', desc: '약재 사진을 보고 펜으로 한자를 쓰고 직접 채점' },
  origin: { name: '기원식물명 · 한글', desc: '식물 사진을 보고 기원식물 이름을 타이핑 (식물 사진이 없으면 약재 사진)' },
};
let testType = 'kor';
let testScope = 'all';   // 여러 개 선택 가능 (쉼표로 연결)
let testCount = 20;      // 문제 수: 10, 20, 25, 30, 0(전체)
const TEST_COUNTS = [10, 20, 25, 30, 0];
const testOrder = 'rand'; // 시험 문제는 항상 랜덤
function toggleScope(cur, scope) {
  if (scope === 'all') return 'all';
  let list = cur.split(',').filter((x) => x && x !== 'all');
  list = list.includes(scope) ? list.filter((x) => x !== scope) : list.concat(scope);
  return list.length ? list.join(',') : 'all';
}
routes.test = (args) => {
  if (args[0] === 'run') return testRun();
  if (args[0] === 'result') return testResult();
  const qs = buildQuestions(testType, herbsInScope(testScope), 'seq');
  const n = testCount ? Math.min(testCount, qs.length) : qs.length;
  const skipped = herbsInScope(testScope).length - new Set(qs.map((q) => q.herbId)).size;
  $app.innerHTML = `${topbar('시험')}
  <div class="page">
    <div class="section-title">시험 종류</div>
    <div class="list" id="types">${Object.entries(TEST_TYPES).map(([k, t]) => `
      <button class="row ${k === testType ? 'sel' : ''}" data-t="${k}"><span class="check">✓</span><span class="grow"><b>${t.name}</b><br><span class="meta">${t.desc}</span></span></button>`).join('')}
    </div>
    <div class="section-title">문제 수 (선택한 범위에서 랜덤)</div>
    <div class="seg" id="count">${TEST_COUNTS.map((c) => `<button data-c="${c}" class="${testCount === c ? 'on' : ''}">${c ? c + '개' : '전체'}</button>`).join('')}</div>
    <div class="section-title">범위 · 여러 개 선택 가능</div>
    <div id="picker">${scopePickerHTML(testScope)}</div>
    <div style="position:sticky;bottom:0;padding:14px 0 calc(6px + var(--safe-b));background:linear-gradient(transparent,var(--bg) 30%)">
      <p class="hint" style="text-align:center">${esc(scopeName(testScope))} · 출제 가능 ${qs.length}문제${skipped > 0 ? ` · 사진 없는 약재 ${skipped}개 제외` : ''}</p>
      <button class="btn primary big" id="start" ${qs.length ? '' : 'disabled'}>${qs.length ? `${n}문제 시작 · ${S.settings.timeLimit}초 제한` : '출제할 수 있는 문제가 없어요 (사진 필요)'}</button>
    </div>
  </div>`;
  $app.querySelector('#types').onclick = (e) => { const r = e.target.closest('[data-t]'); if (r) { testType = r.dataset.t; routes.test([]); } };
  $app.querySelector('#picker').onclick = (e) => { const r = e.target.closest('[data-scope]'); if (r) { const y = window.scrollY; testScope = toggleScope(testScope, r.dataset.scope); routes.test([]); window.scrollTo(0, y); } };
  $app.querySelector('#count').onclick = (e) => { const b = e.target.closest('[data-c]'); if (b) { const y = window.scrollY; testCount = Number(b.dataset.c); routes.test([]); window.scrollTo(0, y); } };
  $app.querySelector('#start').onclick = () => startTest(testType, testScope, pickQuestions(testType, testScope, testCount), testCount);
};

/* 문제 만들기
   - 약재명: 약재 사진이 있는 약재마다 1문제 (약재 사진만 보여줌)
   - 기원식물: 식물 사진 1장마다 1문제 (식물 사진만 보여줌 → 그 식물 이름이 정답)
               식물 사진이 없는 약재는 약재 사진으로 대신 (기원 중 아무거나 맞으면 정답) */
function buildQuestions(type, herbs, order) {
  const qs = [];
  for (const herb of herbs) {
    if (type === 'practice') { qs.push({ herbId: herb.id }); continue; }
    const hp = photosOf(herb.id, 'herb');
    if (type === 'origin') {
      const pp = photosOf(herb.id, 'plant');
      // 같은 기원 사진 묶음마다 1문제 (사진은 묶음 중 랜덤 1장)
      if (pp.length) for (const g of plantGroups(herb.id)) qs.push({ herbId: herb.id, herbPhoto: null, plantPhoto: pick(g.photos).url, label: g.label });
      else if (hp.length) qs.push({ herbId: herb.id, herbPhoto: pick(hp).url, plantPhoto: null, label: null });
    } else if (hp.length) {
      qs.push({ herbId: herb.id, herbPhoto: pick(hp).url });
    }
  }
  return order === 'rand' ? shuffle(qs) : qs;
}
function acceptedAnswers(type, q) {
  const herb = HERB_BY_ID[q.herbId];
  if (type === 'kor') return herb.kor.slice();
  if (type === 'origin') {
    if (q.label) {
      const sp = herb.origins.find((o) => norm(o.name) === norm(q.label) || o.alts.some((a) => norm(a) === norm(q.label)));
      return sp ? [sp.name, ...sp.alts, `${sp.name}(${sp.alts.join(',')})`] : [q.label];
    }
    return herb.origins.flatMap((o) => [o.name, ...o.alts, `${o.name}(${o.alts.join(',')})`]);
  }
  return herb.hanja.slice();
}
function correctText(type, q) {
  const herb = HERB_BY_ID[q.herbId];
  if (type === 'origin') return q.label ? q.label : originText(herb);
  if (type === 'kor') return korText(herb);
  return hanjaText(herb);
}

/* ================= 시험: 실행 ================= */
let T = null;
const isHanjaType = (t) => t === 'hanja' || t === 'practice';
const typeName = (t) => (t === 'practice' ? '한자 연습' : TEST_TYPES[t].name);
function pickQuestions(type, scope, count) {
  const qs = buildQuestions(type, herbsInScope(scope), 'rand');
  return count ? qs.slice(0, count) : qs;
}
function startTest(type, scope, questions, count = 0) {
  if (!questions.length) return toast('문제가 없어요');
  T = { type, scope, questions, count, i: 0, results: [] };
  go('/test/run');
}
function testRun() {
  if (!T) return go('/test');
  const q = T.questions[T.i];
  const herb = HERB_BY_ID[q.herbId];
  const practice = T.type === 'practice';
  const limit = S.settings.timeLimit;
  let left = limit * 1000;
  let timer = null;
  let done = false;
  let pad = null;

  const photos = [];
  if (q.herbPhoto) photos.push({ url: q.herbPhoto, cap: '약재' });
  if (T.type === 'origin' && q.plantPhoto) photos.push({ url: q.plantPhoto, cap: originLabel(herb).replace('기원', '') || '기원' });
  const prompt = T.type === 'origin'
    ? (q.plantPhoto ? '이 사진의 기원(식물/동물)명은?' : '이 약재의 기원(식물/동물)명은?')
    : T.type === 'kor' ? '이 약재의 이름은? (한글)' : practice ? '한자로 쓰세요' : '이 약재의 이름을 한자로 쓰세요';

  $app.innerHTML = `${topbar(typeName(T.type), {
    back: null,
    sub: `${T.i + 1} / ${T.questions.length}`,
    right: `${practice ? '' : `<span class="timer-num" id="tnum">${limit}</span>`}<button class="iconbtn" id="quit">그만</button>`,
  })}
  <div class="page exam ${practice ? 'practice' : ''}">
    ${practice ? '' : '<div class="timer" id="tbar"><div style="width:100%"></div></div>'}
    <div class="q-photos ${photos.length > 1 ? 'two' : ''}">
      ${practice ? `<div class="practice-prompt">${esc(korText(herb))}</div>` : photos.map((p) => `<div class="ph"><img src="${esc(p.url)}" alt=""><span class="cap tag">${esc(p.cap)}</span></div>`).join('')}
    </div>
    <div id="answer-area"></div>
  </div>`;
  const area = $app.querySelector('#answer-area');
  const tbar = $app.querySelector('#tbar');
  const tnum = $app.querySelector('#tnum');
  $app.querySelector('#quit').onclick = async () => {
    if (await confirmBox(practice ? '연습을 그만둘까요?' : '시험을 그만둘까요?', '그만두기')) { stop(); T.results.length ? go('/test/result') : go(practice ? '/practice' : '/test'); }
  };

  if (isHanjaType(T.type)) {
    area.innerHTML = `
      <div class="q-prompt">${prompt}</div>
      <div class="canvas-wrap"><div class="guide"></div><canvas id="pad"></canvas></div>
      <div class="actions">
        <div class="canvas-tools"><button class="btn" id="undo">되돌리기</button><button class="btn" id="clear">지우기</button></div>
        <button class="btn primary" id="submit">다 썼어요</button>
      </div>`;
    pad = makePad(area.querySelector('#pad'));
    area.querySelector('#undo').onclick = () => pad.undo();
    area.querySelector('#clear').onclick = () => pad.clear();
    area.querySelector('#submit').onclick = () => finishHanja(false);
  } else {
    area.innerHTML = `
      <div class="q-prompt">${prompt}</div>
      <form id="f" autocomplete="off">
        <input class="answer-input" id="ans" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="여기에 입력">
        <div class="actions"><button class="btn primary big" type="submit">확인</button></div>
      </form>`;
    const input = area.querySelector('#ans');
    setTimeout(() => input.focus(), 50);
    area.querySelector('#f').onsubmit = (e) => { e.preventDefault(); finishTyped(false); };
  }

  const t0 = performance.now();
  if (!practice) timer = setInterval(() => {
    left = limit * 1000 - (performance.now() - t0);
    const sec = Math.max(0, Math.ceil(left / 1000));
    tnum.textContent = sec;
    tbar.firstElementChild.style.width = Math.max(0, (left / (limit * 1000)) * 100) + '%';
    const low = left <= 5000;
    tbar.classList.toggle('low', low); tnum.classList.toggle('low', low);
    if (left <= 0) isHanjaType(T.type) ? finishHanja(true) : finishTyped(true);
  }, 100);
  const stop = () => { clearInterval(timer); timer = null; };
  document.body.classList.add('exam-mode'); window.scrollTo(0, 0);
  cleanup = () => { stop(); document.body.classList.remove('exam-mode'); };

  function finishTyped(timeout) {
    if (done) return; done = true; stop();
    const input = area.querySelector('#ans');
    const typed = input.value.trim();
    input.blur();
    let ok;
    if (timeout && (S.settings.strictTimeout || !typed)) ok = false;
    else ok = acceptedAnswers(T.type, q).some((a) => norm(a) === norm(typed));
    showResult({ ok, timeout, typed });
  }
  function finishHanja(timeout) {
    if (done) return; done = true; stop();
    const img = pad.isEmpty() ? null : pad.toDataURL();
    pad.lock();
    if (timeout && (S.settings.strictTimeout || !img)) return showResult({ ok: false, timeout, img });
    // 자가 채점
    area.innerHTML = `
      <div class="result" style="background:var(--card);border:1px solid var(--line)">
        <div class="verdict" style="color:var(--ink)">직접 비교하고 채점하세요</div>
        <div class="compare">
          <div class="cell"><span class="lbl">내가 쓴 것</span>${img ? `<img src="${img}" alt="">` : '<span class="hint">(비어 있음)</span>'}</div>
          <div class="cell"><span class="lbl">정답</span><div class="ans">${herb.hanja.map(esc).join('<br>')}</div><div>${esc(korText(herb))}</div></div>
        </div>
        <div class="ox"><button class="btn o" id="o">O 맞음</button><button class="btn x" id="x">X 틀림</button></div>
      </div>`;
    area.querySelector('#o').onclick = () => record(true, { img, selfGraded: true });
    area.querySelector('#x').onclick = () => record(false, { img, selfGraded: true });
  }
  function showResult(r) {
    const accepted = correctText(T.type, q);
    const mine = isHanjaType(T.type)
      ? (r.img ? `<div class="compare"><div class="cell"><span class="lbl">내가 쓴 것</span><img src="${r.img}" alt=""></div><div class="cell"><span class="lbl">정답</span><div class="ans">${herb.hanja.map(esc).join('<br>')}</div></div></div>` : '')
      : `<div>내 답: <b>${r.typed ? esc(r.typed) : '(없음)'}</b></div>`;
    area.innerHTML = `
      <div class="result ${r.ok ? 'ok' : 'bad'}">
        <div class="verdict">${r.ok ? '정답' : r.timeout ? '시간 초과' : '오답'}</div>
        ${mine}
        <div>정답: <b class="${isHanjaType(T.type) ? 'hanja' : ''}" style="font-size:20px">${esc(accepted)}</b></div>
        <div class="hint" style="margin:0"><span class="hanja">${esc(hanjaText(herb))}</span> (${esc(korText(herb))}) · ${originLabel(herb)}: ${esc(originText(herb))}</div>
        <div class="actions">
          ${!r.ok && !isHanjaType(T.type) && r.typed ? '<button class="btn" id="override">맞은 걸로 처리</button>' : ''}
          <button class="btn primary" id="next">${T.i === T.questions.length - 1 ? '결과 보기' : '다음 문제 ›'}</button>
        </div>
      </div>`;
    const nextBtn = area.querySelector('#next');
    nextBtn.onclick = () => record(r.ok, r);
    const ov = area.querySelector('#override');
    if (ov) ov.onclick = () => record(true, { ...r, overridden: true });
    setTimeout(() => nextBtn.focus(), 30);
  }
  function record(ok, r) {
    T.results.push({ q, ok, typed: r.typed, img: r.img, timeout: r.timeout });
    addStat(q.herbId, ok);
    if (!ok && S.settings.autoWrong) setWrong(q.herbId, true);
    T.i++;
    if (T.i >= T.questions.length) go('/test/result');
    else testRun();
  }
}

/* 손글씨 패드
   - 애플펜슬을 한 번 쓰면 그 뒤로는 손가락/손바닥 터치 무시
   - 굵기 일정 (필압 무시)
   - 흔들림 보정: 입력 좌표를 부드럽게 따라가게(지수 평활) + 곡선으로 이어 그리기 */
let penSeen = false;
const PEN_WIDTH = 5;      // 선 굵기 (px)
const PEN_SMOOTH = 0.25;  // 0~1, 작을수록 더 부드럽고 살짝 늦게 따라옴
const PEN_MIN_DIST = 1.2; // 이보다 가까운 점은 버림 (떨림 제거)
function makePad(canvas) {
  const ctx = canvas.getContext('2d');
  let strokes = [];
  let cur = null;
  let last = null;   // 평활된 마지막 좌표
  let locked = false;
  let raf = 0;
  const dpr = window.devicePixelRatio || 1;
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    redraw();
  };
  function drawStroke(c, s, scale) {
    c.beginPath();
    if (s.length === 1) {
      c.arc(s[0][0] * scale, s[0][1] * scale, (PEN_WIDTH * scale) / 2, 0, Math.PI * 2);
      c.fill();
      return;
    }
    c.moveTo(s[0][0] * scale, s[0][1] * scale);
    for (let i = 1; i < s.length - 1; i++) {
      const mx = (s[i][0] + s[i + 1][0]) / 2, my = (s[i][1] + s[i + 1][1]) / 2;
      c.quadraticCurveTo(s[i][0] * scale, s[i][1] * scale, mx * scale, my * scale);
    }
    const e = s[s.length - 1];
    c.lineTo(e[0] * scale, e[1] * scale);
    c.stroke();
  }
  function style(c, scale) {
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = '#111'; c.fillStyle = '#111';
    c.lineWidth = PEN_WIDTH * scale;
  }
  function redraw() {
    raf = 0;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    style(ctx, dpr);
    for (const s of strokes) drawStroke(ctx, s, dpr);
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(redraw); };
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const accept = (e) => {
    if (e.pointerType === 'pen') penSeen = true;
    return !(penSeen && e.pointerType === 'touch');
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (locked || !accept(e)) return;
    e.preventDefault(); canvas.setPointerCapture(e.pointerId);
    last = pos(e);
    cur = [last.slice()]; strokes.push(cur); schedule();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!cur || locked || !accept(e)) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of evs) {
      const p = pos(ev);
      last = [last[0] + (p[0] - last[0]) * PEN_SMOOTH, last[1] + (p[1] - last[1]) * PEN_SMOOTH];
      const prev = cur[cur.length - 1];
      if (Math.hypot(last[0] - prev[0], last[1] - prev[1]) >= PEN_MIN_DIST) cur.push(last.slice());
    }
    schedule();
  });
  const end = (e) => {
    if (!cur) return;
    // 펜을 뗀 위치까지 선을 이어 줌 (평활 때문에 끝이 짧아지는 것 방지)
    if (e && e.type === 'pointerup') {
      const p = pos(e), prev = cur[cur.length - 1];
      if (Math.hypot(p[0] - prev[0], p[1] - prev[1]) >= PEN_MIN_DIST) cur.push(p);
    }
    cur = null; schedule();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  resize();
  window.addEventListener('resize', resize);
  return {
    undo() { strokes.pop(); schedule(); },
    clear() { strokes = []; schedule(); },
    isEmpty: () => strokes.length === 0,
    lock() { locked = true; window.removeEventListener('resize', resize); },
    toDataURL() {
      // 쓴 부분만 잘라서 흰 배경 이미지로
      const pts = strokes.flat();
      const m = 16 + PEN_WIDTH;
      const x0 = Math.min(...pts.map((p) => p[0])) - m, y0 = Math.min(...pts.map((p) => p[1])) - m;
      const x1 = Math.max(...pts.map((p) => p[0])) + m, y1 = Math.max(...pts.map((p) => p[1])) + m;
      const c = document.createElement('canvas');
      c.width = Math.round((x1 - x0) * dpr); c.height = Math.round((y1 - y0) * dpr);
      const cx = c.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, c.width, c.height);
      cx.translate(-x0 * dpr, -y0 * dpr);
      style(cx, dpr);
      for (const s of strokes) drawStroke(cx, s, dpr);
      return c.toDataURL('image/png');
    },
  };
}

/* ================= 시험: 결과 ================= */
function testResult() {
  if (!T) return go('/test');
  const n = T.results.length, ok = T.results.filter((r) => r.ok).length;
  const wrongs = T.results.filter((r) => !r.ok);
  $app.innerHTML = `${topbar(T.type === 'practice' ? '연습 결과' : '시험 결과', { back: T.type === 'practice' ? '/practice' : '/test' })}
  <div class="page">
    <div class="score"><div class="big">${ok} / ${n}</div><div class="hint">${typeName(T.type)} · ${esc(scopeName(T.scope))}${n < T.questions.length ? ` · ${T.questions.length}문제 중 ${n}문제 풂` : ''}</div></div>
    ${wrongs.length ? `<div class="section-title">틀린 문제 ${wrongs.length}개${S.settings.autoWrong ? ' · 오답노트에 자동 추가됨' : ''}</div>
    <div class="list">${wrongs.map((r) => {
      const herb = HERB_BY_ID[r.q.herbId];
      return `<div class="row"><span class="grow"><b class="hanja" style="font-size:20px">${esc(hanjaText(herb))}</b> ${esc(korText(herb))}<br><span class="meta">${T.type === 'origin' ? '정답: ' + esc(correctText('origin', r.q)) + ' · ' : ''}${r.timeout ? '시간 초과' : isHanjaType(T.type) ? '직접 채점 오답' : '내 답: ' + esc(r.typed || '(없음)')}</span></span></div>`;
    }).join('')}</div>` : '<p class="hint" style="text-align:center">모두 맞았어요!</p>'}
    <div class="actions">
      ${wrongs.length ? '<button class="btn primary" id="retry">틀린 문제만 다시</button>' : ''}
      <button class="btn" id="again">같은 범위 다시</button>
      <button class="btn" data-go="/">홈</button>
    </div>
  </div>`;
  const rt = $app.querySelector('#retry');
  if (rt) rt.onclick = () => startTest(T.type, T.scope, shuffle(wrongs.map((r) => r.q)));
  $app.querySelector('#again').onclick = () => startTest(T.type, T.scope, pickQuestions(T.type, T.scope, T.count), T.count);
}

/* ================= 한자 연습 (시간 제한 없음) ================= */
let practiceScope = 'all';
routes.practice = () => {
  const n = herbsInScope(practiceScope).length;
  $app.innerHTML = `${topbar('한자 연습')}
  <div class="page">
    <p class="hint">한글 약재 이름을 보고 한자를 펜으로 쓴 다음, 정답과 비교해 직접 채점해요. 시간 제한은 없어요.</p>
    <div class="section-title">범위</div>
    <div id="picker">${scopePickerHTML(practiceScope)}</div>
    <div style="position:sticky;bottom:0;padding:14px 0 calc(6px + var(--safe-b));background:linear-gradient(transparent,var(--bg) 30%)">
      <button class="btn primary big" id="start" ${n ? '' : 'disabled'}>${n ? `${n}문제 시작` : '이 범위에 약재가 없어요'}</button>
    </div>
  </div>`;
  $app.querySelector('#picker').onclick = (e) => { const r = e.target.closest('[data-scope]'); if (r) { practiceScope = r.dataset.scope; routes.practice(); } };
  $app.querySelector('#start').onclick = () => startTest('practice', practiceScope, buildQuestions('practice', herbsInScope(practiceScope), 'rand'));
};

/* ================= 오답노트 ================= */
routes.wrong = () => {
  const list = HERBS.filter((x) => S.wrong[x.id]);
  $app.innerHTML = `${topbar('오답노트', { sub: `${list.length}개` })}
  <div class="page">
    ${list.length ? `
    <div class="actions" style="margin-top:0">
      <button class="btn primary" id="study">플래시카드로 공부</button>
      <button class="btn primary" id="test">시험 보기</button>
    </div>
    <div class="section-title">약재 목록 · 외웠으면 빼기를 누르세요</div>
    <div class="list">${list.map((x) => {
      const st = S.stats[x.id];
      return `<div class="row"><span class="grow"><b class="hanja" style="font-size:20px">${esc(hanjaText(x))}</b> ${esc(korText(x))}<br><span class="meta">${originLabel(x)}: ${esc(originText(x))}${st ? ` · 시험 ${st.c}회 맞음 ${st.w}회 틀림` : ''}</span></span><button class="iconbtn" data-rm="${esc(x.id)}">빼기</button></div>`;
    }).join('')}</div>
    <div class="actions"><button class="btn danger" id="clearall">오답노트 비우기</button></div>` : '<p class="hint" style="text-align:center;margin-top:40px">오답노트가 비어 있어요.<br>플래시카드에서 [오답노트 넣기]를 누르거나, 시험에서 틀리면 여기에 모여요.</p>'}
  </div>`;
  $app.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = () => { setWrong(b.dataset.rm, false); routes.wrong(); }));
  const s = $app.querySelector('#study'); if (s) s.onclick = () => { flashScope = 'wrong'; go('/flash'); };
  const t = $app.querySelector('#test'); if (t) t.onclick = () => { testScope = 'wrong'; go('/test'); };
  const c = $app.querySelector('#clearall'); if (c) c.onclick = async () => { if (await confirmBox('오답노트를 모두 비울까요?', '비우기')) { S.wrong = {}; save(); routes.wrong(); } };
};

/* ================= 사진 등록 ================= */
let photoFilter = '';
routes.photos = (args) => {
  if (args[0]) return photoHerb(args[0]);
  const draw = () => {
    const q = norm(photoFilter);
    let html = '';
    for (const c of CHAPTERS) {
      const list = HERBS.filter((x) => x.chapter === c.id && (!q || norm(x.kor.join() + x.hanja.join() + originText(x)).includes(q)));
      if (!list.length) continue;
      html += `<div class="section-title hanja">${esc(c.short)} ${esc(c.section)}</div><div class="list">`;
      for (const x of list) {
        const st = photoStatus(x.id);
        html += `<button class="row" data-go="/photos/${encodeURIComponent(x.id)}"><span class="dot ${st.herb ? (st.pdfOnly ? 'pdf' : 'has') : ''}"></span><span class="grow"><b class="hanja">${esc(hanjaText(x))}</b> ${esc(korText(x))}</span><span class="meta">약재 ${st.herb} · ${x.originKind === '식물' ? '식물' : '기원'} ${st.plant}</span><span class="meta">›</span></button>`;
      }
      html += '</div>';
    }
    $app.querySelector('#plist').innerHTML = html || '<p class="hint">검색 결과가 없어요</p>';
  };
  const total = HERBS.length;
  const done = HERBS.filter((x) => { const s = photoStatus(x.id); return s.herb && !s.pdfOnly; }).length;
  $app.innerHTML = `${topbar('사진 등록', { sub: `${done} / ${total}` })}
  <div class="page">
    <p class="hint">약재를 골라 사진을 추가하세요. <span class="dot has"></span> 직접 찍은 사진 있음 · <span class="dot pdf"></span> PDF 사진만 있음 · <span class="dot"></span> 사진 없음<br>
    다 등록했으면 <b>설정 · 백업 → 백업 내보내기</b> 파일을 보내주시면 앱에 고정으로 넣어 드려요.</p>
    <input class="search" id="q" type="search" placeholder="약재명·한자·기원식물 검색" value="${esc(photoFilter)}">
    <div id="plist"></div>
  </div>`;
  const qi = $app.querySelector('#q');
  qi.oninput = () => { photoFilter = qi.value; draw(); };
  draw();
};

function photoHerb(id) {
  const herb = HERB_BY_ID[id];
  if (!herb) return go('/photos');
  const idx = HERBS.indexOf(herb);
  const prev = HERBS[idx - 1], next = HERBS[idx + 1];
  const thumbs = (kind) => {
    const ps = photosOf(id, kind);
    if (!ps.length) return '<p class="hint">아직 없어요</p>';
    return `<div class="thumbs">${ps.map((p) => `
      <div class="thumb"><img src="${esc(p.url)}" alt=""><div class="info">
        ${kind === 'plant' ? `<span class="lbl">${esc(p.label || '이름 미지정')}</span>${p.label ? '' : `<span class="hint" style="margin:0">정답: ${esc(originText(herb))} 중 아무거나</span>`}` : ''}
        <span>${srcTag(p.src) || '<span class="tag">직접 찍은 사진</span>'}</span>
        ${p.src === 'local' ? `<button class="del" data-del="${p.id}">삭제</button>` : `<button class="del" data-hide="${esc(p.file)}">삭제</button>`}
      </div></div>`).join('')}</div>`;
  };
  $app.innerHTML = `${topbar(`<span class="hanja">${esc(hanjaText(herb))}</span> ${esc(korText(herb))}`, { back: '/photos' })}
  <div class="page">
    <div class="kv box" style="padding:14px 16px"><div class="k">${originLabel(herb)}</div><div><b>${esc(originText(herb))}</b></div>${herb.note ? `<div class="k">비고</div><div>${esc(herb.note)}</div>` : ''}</div>
    <div class="section-title">약재 사진 (플래시카드 앞면 · 모든 시험)</div>
    ${thumbs('herb')}
    <div class="actions"><label class="btn primary" style="text-align:center">+ 약재 사진 추가<input type="file" accept="image/*" multiple hidden id="addHerb"></label></div>
    <div class="section-title">${originLabel(herb)} 사진 (기원식물 시험 · 사진마다 정답 이름)</div>
    ${thumbs('plant')}
    <div class="actions"><button class="btn primary" id="addPlant">+ ${originLabel(herb)} 사진 추가</button></div>
    <div class="actions" style="margin-top:28px">
      ${prev ? `<button class="btn" data-go="/photos/${encodeURIComponent(prev.id)}">‹ ${esc(prev.kor[0])}</button>` : ''}
      ${next ? `<button class="btn" data-go="/photos/${encodeURIComponent(next.id)}">${esc(next.kor[0])} ›</button>` : ''}
    </div>
  </div>`;
  $app.querySelector('#addHerb').onchange = async (e) => {
    const files = [...e.target.files]; if (!files.length) return;
    await addPhotos(files, id, 'herb', ''); photoHerb(id);
  };
  $app.querySelector('#addPlant').onclick = () => {
    let label = herb.origins.length === 1 ? herb.origins[0].name : '';
    openModal(`
      <h2>이 사진의 정답 이름</h2>
      <p class="hint" style="margin:0">기원식물 시험에서 이 사진이 나오면 이 이름이 정답이 돼요.</p>
      <div class="chips" id="chips">${herb.origins.map((o) => `<button class="chip ${o.name === label ? 'on' : ''}" data-l="${esc(o.name)}">${esc(o.name)}</button>`).join('')}</div>
      <input class="search" id="custom" placeholder="직접 입력 (목록에 없을 때)">
      <div class="actions">
        <button class="btn" id="cancel">취소</button>
        <label class="btn primary" style="text-align:center" id="pickLbl">사진 고르기<input type="file" accept="image/*" multiple hidden id="addPlantFile"></label>
      </div>`, (m) => {
      const chips = m.querySelector('#chips'), custom = m.querySelector('#custom');
      chips.onclick = (e) => { const c = e.target.closest('[data-l]'); if (!c) return; label = c.dataset.l; custom.value = ''; chips.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x === c)); };
      custom.oninput = () => { label = custom.value.trim(); chips.querySelectorAll('.chip').forEach((x) => x.classList.remove('on')); };
      m.querySelector('#cancel').onclick = closeModal;
      m.querySelector('#pickLbl').onclick = (e) => { if (!label) { e.preventDefault(); toast('정답 이름을 먼저 골라 주세요'); } };
      m.querySelector('#addPlantFile').onchange = async (e) => {
        const files = [...e.target.files]; if (!files.length) return;
        closeModal(); await addPhotos(files, id, 'plant', label); photoHerb(id);
      };
    });
  };
  $app.querySelectorAll('[data-hide]').forEach((b) => (b.onclick = async () => {
    if (await confirmBox('이 사진을 삭제할까요? (설정에서 되살릴 수 있어요)', '삭제')) { (S.hidden ||= {})[b.dataset.hide] = Date.now(); save(); photoHerb(id); }
  }));
  $app.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    if (await confirmBox('이 사진을 삭제할까요?', '삭제')) { await deleteLocalPhoto(b.dataset.del); photoHerb(id); }
  }));
}

async function addPhotos(files, herbId, kind, label) {
  toast(`사진 ${files.length}장 저장 중…`, 10000);
  let n = 0;
  for (const f of files) {
    try {
      const blob = await shrink(f, 1600, 0.85);
      await putLocalPhoto({ id: uid(), herbId, kind, label, blob, created: Date.now() + n });
      n++;
    } catch (e) { console.error(e); toast('사진을 읽지 못했어요: ' + f.name); }
  }
  toast(`사진 ${n}장 저장했어요`);
}
function shrink(file, max, quality) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob((b) => (b ? res(b) : rej(new Error('변환 실패'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('이미지 읽기 실패')); };
    img.src = url;
  });
}

/* ================= 설정 · 백업 ================= */
routes.settings = () => {
  const localN = [...LOCAL.values()].filter((p) => !BUILTIN_UIDS.has(p.id)).length;
  const st = S.settings;
  $app.innerHTML = `${topbar('설정 · 백업')}
  <div class="page">
    <div class="section-title">시험 설정</div>
    <div class="list">
      <label class="toggle-row"><span class="grow">시간 초과 = 무조건 오답<div class="d">끄면 30초가 됐을 때 그때까지 쓴 답으로 채점해요 (실제 시험처럼 걷어가는 방식)</div></span><input type="checkbox" class="switch" id="strict" ${st.strictTimeout ? 'checked' : ''}></label>
      <label class="toggle-row"><span class="grow">틀린 문제 자동으로 오답노트에 넣기</span><input type="checkbox" class="switch" id="autoWrong" ${st.autoWrong ? 'checked' : ''}></label>
      <div class="toggle-row"><span class="grow">제한 시간</span><div class="seg" id="limit">${[20, 30, 45, 60].map((s) => `<button data-s="${s}" class="${st.timeLimit === s ? 'on' : ''}">${s}초</button>`).join('')}</div></div>
    </div>
    <div class="section-title">백업 (기기에 저장된 사진 ${localN}장 · 오답노트 · 북마크 · 기록)</div>
    <div class="box" style="padding:16px">
      <p class="hint" style="margin-top:0">기기에서 등록한 사진은 이 아이패드에만 저장돼요. <b>백업 내보내기</b>로 파일을 만들어 <b>파일 앱 → iCloud Drive</b>에 저장해 두세요. 이 파일을 보내주시면 사진을 앱에 고정으로 넣어 드려요.</p>
      <div class="actions">
        <button class="btn primary" id="export">백업 내보내기</button>
        <label class="btn" style="text-align:center">백업 불러오기<input type="file" accept=".zip,application/zip" hidden id="import"></label>
      </div>
    </div>
    <div class="section-title">기타</div>
    <div class="list">
      <button class="row" data-go="/wrong"><span class="grow">오답노트 관리 (${Object.keys(S.wrong).length}개)</span><span class="meta">›</span></button>
      <button class="row" id="unhide"><span class="grow">삭제한 앱 사진 되살리기 (${Object.keys(S.hidden || {}).length}장)</span></button>
      <button class="row" id="resetStats"><span class="grow">시험 기록 초기화</span></button>
      <button class="row" id="resetBm"><span class="grow">북마크 모두 지우기</span></button>
    </div>
    <p class="hint" style="text-align:center;margin-top:24px">약재 ${HERBS.length}개 · 버전 ${APP_VERSION}</p>
  </div>`;
  $app.querySelector('#strict').onchange = (e) => { st.strictTimeout = e.target.checked; save(); };
  $app.querySelector('#autoWrong').onchange = (e) => { st.autoWrong = e.target.checked; save(); };
  $app.querySelector('#limit').onclick = (e) => { const b = e.target.closest('[data-s]'); if (b) { st.timeLimit = Number(b.dataset.s); save(); routes.settings(); } };
  $app.querySelector('#export').onclick = exportBackup;
  $app.querySelector('#import').onchange = (e) => e.target.files[0] && importBackup(e.target.files[0]);
  $app.querySelector('#unhide').onclick = async () => { if (await confirmBox('삭제한 앱 사진을 모두 되살릴까요?', '되살리기')) { S.hidden = {}; save(); toast('되살렸어요'); routes.settings(); } };
  $app.querySelector('#resetStats').onclick = async () => { if (await confirmBox('시험 기록을 초기화할까요?', '초기화')) { S.stats = {}; save(); toast('초기화했어요'); } };
  $app.querySelector('#resetBm').onclick = async () => { if (await confirmBox('북마크를 모두 지울까요?', '지우기')) { S.bookmarks = {}; save(); toast('지웠어요'); } };
};

async function exportBackup() {
  toast('백업 파일 만드는 중…', 10000);
  const photos = [...LOCAL.values()];
  const files = [];
  const meta = [];
  for (const p of photos) {
    const name = `photos/${p.id}.jpg`;
    files.push({ name, data: new Uint8Array(await p.blob.arrayBuffer()) });
    const herb = HERB_BY_ID[p.herbId];
    meta.push({ id: p.id, herbId: p.herbId, hanja: herb ? herb.hanja.join('|') : '', kind: p.kind, label: p.label, created: p.created, file: name });
  }
  const json = { app: 'bonchou', version: 1, exportedAt: new Date().toISOString(), progress: { wrong: S.wrong, bookmarks: S.bookmarks, stats: S.stats, settings: S.settings, hidden: S.hidden || {} }, photos: meta };
  files.unshift({ name: 'backup.json', data: new TextEncoder().encode(JSON.stringify(json, null, 1)) });
  const blob = zipStore(files);
  const d = new Date();
  const fname = `bonchou-backup-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.zip`;
  const file = new File([blob], fname, { type: 'application/zip' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: '본초 땡시 백업' });
      toast('백업 완료');
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return toast('취소했어요'); }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fname; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  toast(`백업 파일 저장: 사진 ${photos.length}장`);
}

async function importBackup(file) {
  try {
    const entries = await unzip(new Uint8Array(await file.arrayBuffer()));
    const js = entries.get('backup.json');
    if (!js) throw new Error('backup.json 없음');
    const data = JSON.parse(new TextDecoder().decode(js));
    let added = 0;
    for (const m of data.photos || []) {
      if (LOCAL.has(m.id) || BUILTIN_UIDS.has(m.id) || !HERB_BY_ID[m.herbId]) continue;
      const bytes = entries.get(m.file); if (!bytes) continue;
      await putLocalPhoto({ id: m.id, herbId: m.herbId, kind: m.kind, label: m.label || '', blob: new Blob([bytes], { type: 'image/jpeg' }), created: m.created || Date.now() });
      added++;
    }
    let restored = false;
    if (data.progress && (await confirmBox(`사진 ${added}장을 추가했어요. 오답노트·북마크·기록도 백업 내용으로 바꿀까요?`, '바꾸기'))) {
      S = { ...structuredClone(DEFAULT_STATE), ...data.progress, settings: { ...DEFAULT_STATE.settings, ...(data.progress.settings || {}) } };
      save(); restored = true;
    }
    toast(`불러오기 완료 · 사진 ${added}장${restored ? ' · 기록 복원' : ''}`);
    routes.settings();
  } catch (e) {
    console.error(e); toast('백업 파일을 읽지 못했어요');
  }
}

/* ---------------- ZIP (무압축 저장 / 읽기) ---------------- */
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zipStore(files) {
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name);
    const crc = crc32(f.data); const size = f.data.length;
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
    parts.push(lh, name, f.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
    central.push(ch, name);
    offset += 30 + name.length + size;
  }
  const cdSize = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: 'application/zip' });
}
async function unzip(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = u8.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('zip 아님');
  const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
  const out = new Map();
  for (let i = 0; i < count; i++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lo = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    const dataStart = lo + 30 + dv.getUint16(lo + 26, true) + dv.getUint16(lo + 28, true);
    let data = u8.subarray(dataStart, dataStart + csize);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    if (!name.endsWith('/')) out.set(name, data);
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

/* 화면에 실제로 보이는 높이 (아이패드 키보드가 올라와도 시험 화면이 스크롤 없이 맞도록) */
function setViewportHeight() {
  const h = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  document.documentElement.style.setProperty('--vvh', h + 'px');
  if (document.body.classList.contains('exam-mode')) window.scrollTo(0, 0);
}
if (window.visualViewport) window.visualViewport.addEventListener('resize', setViewportHeight);
window.addEventListener('resize', setViewportHeight);
setViewportHeight();

/* ---------------- 시작 ---------------- */
const APP_VERSION = '1.7.2';
(async function init() {
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  await loadLocalPhotos();
  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
