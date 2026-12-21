const $ = (id) => document.getElementById(id);
const shelf = $("shelf"), reader = $("reader"), text = $("text"), stage = $("book"), input = $("input"), hint = $("hint");

let book = null;      // 펼친 책
let chapter = 0;      // 펼친 챕터 번호
let paragraphs = [];  // 펼친 챕터의 문단들. 화면에는 한 챕터만 올린다
let at = 0;           // 지금 치는 문단 번호. paragraphs.length 이면 챕터를 다 친 것

let page = 0;      // 지금 펼친 왼쪽(좁은 창에서는 유일한) 쪽 번호. 0 은 속표지
let flying = null; // 넘어가는 중인 종이의 뒷면을 다시 그리는 함수. 넘기는 동안 친 글자도 보이게 한다

// ---- 이어 읽기: 이 브라우저에만 저장한다 ----
// { chapter, spots: { 챕터번호: { at, typed } }, peek: 책장에 보일 글, done }
const key = (id) => `dogak:${id}`;
let progress = null;
function loadProgress(id) {
  try {
    const p = JSON.parse(localStorage.getItem(key(id)));
    if (p?.spots) return p;
    if (Number.isInteger(p?.at)) return { chapter: 0, spots: { 0: p } }; // 챕터가 생기기 전에 저장한 것
  } catch { /* 저장된 것이 없거나 깨졌거나 저장이 막힌 브라우저 */ }
  return { chapter: 0, spots: {} };
}
function spotOf(n) {
  const { at, typed } = progress.spots[n] ?? {};
  const ok = Number.isInteger(at) && at >= 0 && at <= book.chapters[n].paragraphs.length;
  return ok ? { at, typed: String(typed ?? "") } : { at: 0, typed: "" };
}
function save() {
  progress.chapter = chapter;
  progress.spots[chapter] = { at, typed: input.value };
  progress.peek = (paragraphs[at] ?? "").slice(0, 28);
  progress.done = at === paragraphs.length && chapter === book.chapters.length - 1;
  try { localStorage.setItem(key(book.id), JSON.stringify(progress)); } catch { /* 저장 없이 계속 */ }
}

const el = (tag, cls, content = "") => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = content;
  return e;
};

// ---- 판본: 책 하나에 원문과 번역이 있다 ----
// 원문의 id 는 책 id 그대로, 번역은 "alice.ko" 처럼 언어를 붙인다. 읽던 위치도 이 id 로 따로 저장한다.
const LANGS = { ko: "한국어", en: "영어" };
const otherLang = (lang) => (lang === "ko" ? "en" : "ko");
function edition(b, lang) {
  const original = lang === b.lang;
  return { id: original ? b.id : `${b.id}.${lang}`, work: b, lang, year: b.year, ...b.names[lang], ready: lang in b.names };
}
const editionById = (id) => BOOKS.flatMap((b) => [edition(b, "ko"), edition(b, "en")]).find((e) => e.id === id && e.ready);

let shelfLang = navigator.language?.startsWith("ko") ? "ko" : "en";
try { shelfLang = localStorage.getItem("dogak:lang") ?? shelfLang; } catch { /* 저장이 막힌 브라우저 */ }
function setShelfLang(lang) {
  shelfLang = lang;
  try { localStorage.setItem("dogak:lang", lang); } catch { /* 이번 방문에만 */ }
}

// ---- 책장 ----
// 고른 언어의 번역이 아직 없으면 원문을 대신 꽂아 둔다
function workItem(b) {
  const wanted = edition(b, shelfLang);
  const e = wanted.ready ? wanted : edition(b, b.lang);
  const li = shelfItem(e);
  if (!wanted.ready) li.firstChild.append(el("span", "resume", `${LANGS[b.lang]} 원문만 있습니다`));
  return li;
}

function shelfItem(b) {
  const p = loadProgress(b.id);
  const a = el("a");
  a.href = `#${b.id}`;
  const title = el("span", "title", b.title);
  title.lang = b.lang;
  a.append(title, el("span", "meta", [b.author, b.year].filter(Boolean).join(", ")));
  if (p.done) a.append(el("span", "resume", "다 읽음"));
  else if (p.chapter || p.spots[0]?.at || p.spots[0]?.typed) a.append(el("span", "resume", p.peek ? `이어 읽기: ${p.peek}…` : "이어 읽기"));
  const li = el("li");
  li.append(a);
  if (b.id.startsWith("my-")) {
    const remove = el("button", "remove", "지우기");
    remove.ariaLabel = `${b.title} 지우기`;
    remove.onclick = async () => {
      if (!confirm(`'${b.title}'을(를) 책장에서 지울까요? 읽던 위치도 함께 지워집니다.`)) return;
      await myBooks.remove(b.id);
      localStorage.removeItem(key(b.id));
      showMyBooks();
    };
    li.append(remove);
  }
  return li;
}

async function showMyBooks() {
  try {
    $("books-my").replaceChildren(...(await myBooks.all()).map(shelfItem));
  } catch { $("import-note").textContent = "이 브라우저 설정에서는 내 책을 보관할 수 없습니다. 비공개 창이라면 일반 창에서 열어 주세요."; }
}

function showShelf() {
  land();
  book = null;
  reader.hidden = true;
  shelf.hidden = false;
  document.title = "도각";
  scrollTo(0, 0);
  for (const lang of ["ko", "en"]) {
    $(`books-${lang}`).replaceChildren(...BOOKS.filter((b) => b.lang === lang).map(workItem));
    $(`shelf-${lang}`).ariaPressed = String(lang === shelfLang);
  }
  showMyBooks();
}

for (const lang of ["ko", "en"]) $(`shelf-${lang}`).addEventListener("click", () => { setShelfLang(lang); showShelf(); });

$("copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("address").textContent);
    $("copied").textContent = "복사했습니다. 나에게 보내 두고 컴퓨터에서 열어 보세요.";
  } catch { // 카톡·인스타 안의 브라우저는 복사를 막기도 한다
    $("copied").textContent = "복사가 막혀 있습니다. 위 주소를 길게 눌러 복사해 주세요.";
  }
});

$("import").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", async () => {
  const [file] = $("file").files;
  $("file").value = ""; // 같은 파일을 다시 골라도 반응하게
  if (!file) return;
  $("import-note").textContent = "여는 중…";
  try {
    location.hash = (await importFile(file)).id;
    $("import-note").textContent = "";
  } catch (e) {
    console.error(e);
    // 우리가 쓴 안내문은 한글이고, 그 밖의 오류는 브라우저가 낸 것
    $("import-note").textContent = /[가-힣]/.test(e.message) ? e.message : "파일을 읽지 못했습니다. 손상된 파일일 수 있습니다.";
  }
});

// ---- 책장 넘기기 ----
const narrow = matchMedia("(max-width: 800px)");
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const perView = () => (narrow.matches ? 1 : 2);
const pageOf = (e) => {
  const width = stage.getBoundingClientRect().width / perView();
  return Math.floor((e.getBoundingClientRect().left - text.getBoundingClientRect().left) / width + 0.01);
};
const viewOf = (e) => pageOf(e) - (pageOf(e) % perView());

// 본문이 끝나는 쪽. 창 크기에 따라 달라진다
function lastPage() {
  const width = stage.getBoundingClientRect().width / perView();
  const end = [...text.children[paragraphs.length].getClientRects()].at(-1);
  return Math.floor((end.left - text.getBoundingClientRect().left) / width + 0.01);
}
const numberOf = (n) => (n > 0 && n <= lastPage() ? n : "");

// 치는 자리가 보이면 그 쪽, 다른 데를 넘겨 보는 중이면 펼친 왼쪽 쪽
function showCount() {
  const caret = text.querySelector(".caret");
  let now = caret && viewOf(caret) === page ? pageOf(caret) : page;
  if (!caret) now += perView() - 1; // 다 읽은 책은 펼친 오른쪽 쪽까지 읽은 것
  const total = lastPage();
  $("count").textContent = `${Math.min(Math.max(now, 1), total)}/${total}`;
}

function land() {
  stage.querySelectorAll(".leaf, .cover").forEach((e) => e.remove());
  flying = null;
}

// n 쪽에 보이는 문단만 떼어 낸 사본. 종이를 여러 조각으로 나눠 그리므로 가벼워야 한다.
function sheet(n) {
  const width = stage.getBoundingClientRect().width / perView();
  const origin = text.getBoundingClientRect().left;
  const s = el("div", "text sheet");
  for (const child of text.children) {
    const parts = [...child.getClientRects()].map((r) => [Math.floor((r.left - origin) / width + 0.01), r.height]);
    if (!parts.some(([p]) => p === n)) continue;
    const copy = child.cloneNode(child.tagName !== "P" || !child.firstElementChild);
    if (!copy.firstChild) {
      // 치는 중인 문단은 글자마다 span 이라, 모양이 같은 글자끼리 합친다
      let run = null;
      for (const c of child.children) {
        if (run && run.className === c.className && !c.dataset.c) run.textContent += c.textContent;
        else copy.append((run = c.cloneNode(true)));
      }
    }
    // 앞쪽에서 이어지는 문단이면 이미 지나간 줄만큼 위로 올린다
    if (!s.firstChild) copy.style.marginTop = `${-parts.reduce((h, [p, ph]) => h + (p < n ? ph : 0), 0)}px`;
    s.append(copy);
  }
  return s;
}

function pane(side, n) {
  const p = el("div", `pane ${side}`);
  p.append(sheet(n), el("span", "num", numberOf(n)));
  return p;
}

// ---- 휘어지는 종이 ----
// 책등에서 바깥으로 STRIPS 조각을 이어 붙이고, 조각마다 앞 조각보다 조금씩 더 돌려 곡면을 만든다.
const STRIPS = 16, FRAMES = 30, TURN_MS = 750;
const BEND = 0.4; // 바깥쪽 끝이 책등보다 앞서가는 정도. 0 이면 뻣뻣한 판, 클수록 많이 휜다
const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
// 시각 t(0~1)에 i 번째 조각이 책상과 이루는 각도(0~180)
const angle = (i, t) => (i < 0 ? 0 : 180 * smooth(t * (1 + BEND) - BEND * (1 - i / (STRIPS - 1))));
const times = Array.from({ length: FRAMES + 1 }, (_, k) => k / FRAMES);

function makeLeaf(forward, front, back) {
  const [frontSide, backSide] = forward ? ["right", "left"] : ["left", "right"];
  const leaf = el("div", `leaf ${forward ? "next" : "prev"}`);
  const timing = { duration: TURN_MS, fill: "forwards" };
  const backs = [];
  let parent = leaf;
  for (let i = 0; i < STRIPS; i++) {
    const strip = el("div", "strip");
    for (const [side, paper] of [[frontSide, front], [backSide, back]]) {
      const face = el("div", `face ${paper === back ? "back" : ""}`);
      const page = paper.cloneNode(true);
      page.style.setProperty("--slice", side === "right" ? i : STRIPS - 1 - i);
      face.append(page);
      strip.append(face);
      // 조각의 양 끝 명암을 이웃 조각과 똑같이 맞춰서 줄무늬 없이 이어지게 한다
      for (const [edge, at] of [["spine", i - 0.5], ["outer", i + 0.5]]) {
        const shade = el("div", `shade ${(edge === "spine") === (side === "right") ? "from-left" : "from-right"}`);
        face.append(shade);
        shade.animate(times.map((t) => ({ opacity: 0.2 * Math.sin((angle(at, t) * Math.PI) / 180) })), timing);
      }
      if (paper === back) backs.push(page);
    }
    parent.append(strip);
    strip.animate(times.map((t) => ({
      transform: `rotateY(${(forward ? -1 : 1) * (angle(i, t) - angle(i - 1, t))}deg)`,
    })), timing).onfinish = () => { if (leaf.isConnected) land(); };
    parent = strip;
  }
  return [leaf, (n) => { const s = sheet(n); for (const p of backs) p.firstElementChild.replaceWith(s.cloneNode(true)); }];
}

function turnTo(n, animate = true) {
  const from = page;
  const last = viewOf(text.lastElementChild);
  n = Math.min(Math.max(n, 0), last);
  $("prev").disabled = n === 0;
  $("next").disabled = n === last;
  if (n === from && animate) return;
  land();
  if (animate && perView() === 2 && !calm.matches) {
    const forward = n > from;
    const backPage = forward ? n : n + 1;
    const [leaf, redraw] = forward
      ? makeLeaf(true, pane("right", from + 1), pane("left", backPage))
      : makeLeaf(false, pane("left", from), pane("right", backPage));
    // 넘긴 종이가 내려앉을 때까지 반대쪽은 이전 쪽을 그대로 보여 준다
    const cover = forward ? pane("left", from) : pane("right", from + 1);
    cover.classList.add("cover");
    for (const e of [cover, leaf]) { e.ariaHidden = "true"; e.inert = true; }
    stage.append(cover, leaf);
    flying = () => redraw(backPage);
  }
  page = n;
  text.style.setProperty("--page", n);
  const [left, right] = stage.querySelectorAll(":scope > .pane:not(.cover) > .num");
  left.textContent = numberOf(n);
  right.textContent = numberOf(n + perView() - 1);
}

// ---- 읽기 ----
// 첫 자식은 속표지, 마지막 자식은 끝 표시, 그 사이가 문단
const para = (n) => text.children[n + 1];

function openBook(b) {
  book = b;
  progress = loadProgress(b.id);
  shelf.hidden = true;
  reader.hidden = false;
  document.title = `${b.title} - 도각`;
  $("book-title").textContent = [b.title, b.author].filter(Boolean).join(", ");
  text.lang = b.lang;
  $("chapters").replaceChildren(...b.chapters.map((c, i) => new Option(c.title, i)));
  $("chapters").hidden = b.chapters.length === 1;
  openChapter(Math.min(progress.chapter, b.chapters.length - 1));
}

function openChapter(n, spot = spotOf(n)) {
  land();
  chapter = n;
  paragraphs = book.chapters[n].paragraphs;
  $("chapters").value = n;
  const cover = el("div", "title-page");
  cover.append(el("h2", "", book.title), el("span", "", book.author));
  if (book.credit) {
    const credit = el("a", "translator", book.credit);
    credit.href = book.source;
    credit.target = "_blank";
    credit.rel = "noopener";
    cover.append(credit);
  }
  const other = book.work && edition(book.work, otherLang(book.lang));
  $("switch").hidden = !other?.ready;
  if (other) $("switch").textContent = `${LANGS[other.lang]}로 읽기`;
  if (book.chapters.length > 1) cover.append(el("p", "chapter-title", book.chapters[n].title));
  text.replaceChildren(cover, ...paragraphs.map((p) => el("p", "", p)), el("div", "end"));
  at = spot.at;
  moveTo(spot.at, spot.typed, false);
}
// 읽던 자리에서 다른 언어로. 번역은 문단을 합치거나 나누므로 챕터 안에서 글이 진행된 비율로 자리를 찾는다
function samePlace(from, n, to) {
  const starts = (ps) => { let sum = 0; const s = ps.map((p) => (sum += p.length) - p.length); return s.map((x) => x / sum); };
  if (n === from.length) return to.length;
  const here = starts(from)[n], there = starts(to);
  return there.reduce((best, x, i) => (Math.abs(x - here) < Math.abs(there[best] - here) ? i : best), 0);
}
$("switch").addEventListener("click", async () => {
  const from = book, other = edition(book.work, otherLang(book.lang));
  let chapters;
  try { chapters = await fetchChapters(other.id); } catch (e) { console.error(e); hint.textContent = "번역을 불러오지 못했습니다"; return; }
  if (book !== from) return;
  const p = loadProgress(other.id);
  const place = samePlace(paragraphs, at, chapters[chapter].paragraphs);
  if (p.spots[chapter]?.at !== place) p.spots[chapter] = { at: place, typed: "" };
  p.chapter = chapter;
  try { localStorage.setItem(key(other.id), JSON.stringify(p)); } catch { /* 처음부터 열린다 */ }
  setShelfLang(other.lang);
  location.hash = other.id;
});
// 다 친 챕터를 다시 고르면 처음부터
$("chapters").addEventListener("change", (e) => {
  const n = Number(e.target.value);
  openChapter(n, spotOf(n).at === book.chapters[n].paragraphs.length ? { at: 0, typed: "" } : undefined);
});

function moveTo(n, typed = "", animate = true) {
  if (at < paragraphs.length) para(at).textContent = paragraphs[at];
  paragraphs.forEach((_, i) => para(i).classList.toggle("read", i < n));
  at = n;
  input.value = typed;
  const end = text.lastElementChild;
  end.replaceChildren();
  if (at === paragraphs.length) {
    const following = book.chapters[chapter + 1];
    const go = el("button", "", following ? "다음 챕터 읽기 ↵" : "처음부터 다시 읽기");
    go.onclick = () => (following ? openChapter(chapter + 1) : openChapter(0, { at: 0, typed: "" }));
    end.append(el("p", "read", following ? following.title : "끝"), go);
    hint.textContent = "";
    save();
    turnTo(viewOf(end), animate);
    showCount();
    if (following) go.focus({ preventScroll: true }); // 엔터로 바로 다음 챕터
    else input.blur();
    return;
  }
  render(animate);
  input.focus({ preventScroll: true });
}

// ponytail: 글자를 span 으로 나누면 소수점 폭 차이로 아주 드물게(표본 560문단 중 1) 줄바꿈이 한 줄 달라진다. 거슬리면 모든 문단을 미리 나눠 둘 것
function render(animate = true) {
  const { marks, pos, pending, done } = align(paragraphs[at], input.value);
  const spans = Array.from(paragraphs[at], (c, i) => el("span", marks[i], c));
  let caret = spans[pos];
  if (pending) { caret.dataset.c = pending; caret.classList.add("now"); }
  if (done) {
    const enter = el("span", "enter", "↵");
    spans.push(enter);
    caret ??= enter;
  }
  para(at).replaceChildren(...spans);
  // 쪽의 마지막 글자까지 쳤으면 띄어쓰기를 기다리지 않고 다음 쪽 첫 글자로 간다
  if (caret.textContent === " " && !pending && spans[pos + 1] && viewOf(spans[pos + 1]) > viewOf(caret)) caret = spans[pos + 1];
  caret.classList.add("caret");
  const turning = flying;
  turnTo(viewOf(caret), animate);
  if (flying && flying === turning) flying();
  showCount();

  const box = caret.getBoundingClientRect();
  input.style.left = `${box.left}px`;
  input.style.top = `${box.top}px`;

  const tail = input.value.slice(-3), target = paragraphs[at];
  if (/^[a-z]{3}$/i.test(tail) && !/[a-z]/i.test(target)) hint.textContent = "한/영 키를 눌러 한글로 바꿔 주세요";
  else if (/[ㄱ-ㅣ가-힣]$/.test(tail) && !/[ㄱ-ㅣ가-힣]/.test(target)) hint.textContent = "한/영 키를 눌러 영어로 바꿔 주세요";
  else hint.textContent = "";
  save();
  return { done, clean: done && !pending && marks.at(-1) === "ok" };
}

// 치지 않고 앞뒤만 넘겨 본다. 다시 치면 render 가 치던 쪽으로 돌아온다.
function browse(step) {
  turnTo(page + step * perView());
  showCount();
  if (at === paragraphs.length) return;
  const away = viewOf(text.querySelector(".caret")) !== page;
  hint.textContent = away ? "타이핑하면 치던 곳으로 돌아갑니다" : "";
}
for (const [id, step] of [["prev", -1], ["next", 1]]) {
  $(id).addEventListener("mousedown", (e) => e.preventDefault()); // 입력칸의 포커스를 뺏지 않게
  $(id).addEventListener("click", () => browse(step));
}

input.addEventListener("input", () => {
  if (!book || at === paragraphs.length) return;
  // 엔터는 keydown 이 아니라 들어온 줄바꿈으로 안다. 조합 중에 누른 엔터도 글자가 확정된 뒤에 온다.
  const enter = input.value.includes("\n");
  if (enter) input.value = input.value.replaceAll("\n", "");
  const { done, clean } = render();
  // 문단 끝이 곧 펼친 쪽의 끝이면 엔터 없이 넘어간다. 한글로 끝나면 아직 조합 중일 수 있고,
  // 그때 입력칸을 비우면 글자가 다음 문단으로 새므로 엔터를 기다린다.
  const pageDone = clean && !isHangul(input.value.at(-1)) && viewOf(text.children[at + 2]) > page;
  if (done && (enter || pageDone)) moveTo(at + 1);
});
const TURN = { ArrowLeft: -1, PageUp: -1, ArrowRight: 1, PageDown: 1 };
document.addEventListener("keydown", (e) => {
  if (!book || e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === "SELECT") return;
  if (TURN[e.key]) { e.preventDefault(); browse(TURN[e.key]); return; }
  // 입력칸이 안 보이므로 커서가 중간으로 가면 헷갈린다. 고칠 때는 지우기만.
  if (["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) { e.preventDefault(); return; }
  if (at === paragraphs.length) return;
  if (e.target === document.body && e.key !== "Tab") input.focus({ preventScroll: true });
  const { selectionStart: s, selectionEnd: t, value } = input;
  if (e.target === input && !e.isComposing && s === t && s < value.length) input.setSelectionRange(value.length, value.length);
});
for (const type of ["paste", "drop"]) input.addEventListener(type, (e) => e.preventDefault());
input.addEventListener("focus", () => {
  reader.classList.remove("away");
  input.setSelectionRange(input.value.length, input.value.length);
});
input.addEventListener("blur", () => reader.classList.add("away"));

// 다른 문단을 누르면 거기서부터, 그 밖의 곳을 누르면 치던 자리로
text.addEventListener("click", (e) => {
  if (e.target.closest("button")) return;
  const n = [...text.children].indexOf(e.target.closest(".text > p")) - 1;
  if (n >= 0 && n !== at) moveTo(n);
  else input.focus({ preventScroll: true });
});
// 창 크기나 글꼴이 바뀌면 쪽이 다시 나뉜다
function relayout() {
  if (!book) return;
  if (at < paragraphs.length) render(false);
  else { turnTo(viewOf(text.lastElementChild), false); showCount(); }
}
addEventListener("resize", relayout);
document.fonts?.addEventListener("loadingdone", relayout);

async function fetchChapters(id) {
  const res = await fetch(`books/${id}.json`);
  if (!res.ok) throw new Error(res.status);
  return res.json();
}
async function route() {
  const id = location.hash.slice(1);
  const listed = editionById(id);
  let found = null;
  try {
    if (listed) {
      found = { ...listed, chapters: await fetchChapters(id) };
    } else if (id.startsWith("my-")) found = await myBooks.get(id);
  } catch (e) {
    console.error(e);
    $("import-note").textContent = "책을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.";
  }
  if (location.hash.slice(1) !== id) return; // 불러오는 사이에 다른 책을 골랐다
  if (found) openBook(found); else showShelf();
}
addEventListener("hashchange", route);
route();
