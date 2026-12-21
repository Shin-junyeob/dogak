// 내 책 열기: TXT·EPUB 을 브라우저 안에서만 읽고 IndexedDB 에 넣는다. 어디로도 보내지 않는다.
// 책 = { id, title, author, lang, chapters: [{ title, paragraphs: [글] }] }

// ---- 보관함 ----
const openDb = () => new Promise((ok, no) => {
  const req = indexedDB.open("dogak", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("books", { keyPath: "id" });
  req.onsuccess = () => ok(req.result);
  req.onerror = () => no(req.error);
});
async function withStore(mode, run) {
  const db = await openDb();
  try {
    return await new Promise((ok, no) => {
      const tx = db.transaction("books", mode);
      const req = run(tx.objectStore("books"));
      tx.oncomplete = () => ok(req.result);
      tx.onerror = tx.onabort = () => no(tx.error);
    });
  } finally { db.close(); }
}
// ponytail: 책장을 그릴 때 본문까지 다 읽는다. 책이 수십 권이 되어 느려지면 목록만 따로 저장할 것
const myBooks = {
  all: () => withStore("readonly", (s) => s.getAll()),
  get: (id) => withStore("readonly", (s) => s.get(id)),
  put: (b) => withStore("readwrite", (s) => s.put(b)),
  remove: (id) => withStore("readwrite", (s) => s.delete(id)),
};

// ---- 공통 정리 ----
const squash = (t) => t.normalize("NFC").replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, "").replace(/…+/g, "...").replace(/\s+/g, " ").trim();
const guessLang = (chapters) => {
  const sample = chapters.flatMap((c) => c.paragraphs).slice(0, 200).join("");
  return (sample.match(/[가-힣]/g)?.length ?? 0) > sample.length * 0.1 ? "ko" : "en";
};

// 줄바꿈 없이 붙은 긴 글이나 아주 긴 챕터는 화면이 버거우니 나눈다
const LONG_PARAGRAPH = 1500, LONG_CHAPTER = 50000;
function splitLong(p) {
  const out = [];
  while (p.length > LONG_PARAGRAPH) {
    const head = p.slice(0, LONG_PARAGRAPH);
    const cut = Math.max(...[". ", "? ", "! ", ".” ", '." '].map((e) => head.lastIndexOf(e) + e.length - 1));
    const n = cut > LONG_PARAGRAPH / 3 ? cut : head.lastIndexOf(" ") > 0 ? head.lastIndexOf(" ") : LONG_PARAGRAPH;
    out.push(p.slice(0, n).trim());
    p = p.slice(n).trim();
  }
  return p ? [...out, p] : out;
}
const kind = (t) => t.match(HEADING)?.[0].replace(/\d+|\s+[ivxlc]+$/gi, "").replace(/\s/g, "").toLowerCase() ?? t;
function tidy(chapters) {
  const out = [];
  let carried = []; // 본문 없이 제목만 있는 장("제1부")은 다음 장 제목 앞에 붙인다
  for (const c of chapters) {
    const paragraphs = c.paragraphs.map(squash).filter((p) => /[^\s*·•=_-]/.test(p)).flatMap(splitLong);
    const title = squash(c.title ?? "");
    if (!paragraphs.length) { if (title) carried.push(title); continue; }
    carried = carried.filter((t) => kind(t) !== kind(title)); // 본문 앞 차례에 줄줄이 있는 "Chapter 3" 은 버린다
    const full = [...carried.slice(-1), title].filter(Boolean).join(" · ").slice(0, 120);
    carried = [];
    const parts = [[]];
    let size = 0;
    for (const p of paragraphs) {
      if (size + p.length > LONG_CHAPTER && size) { parts.push([]); size = 0; }
      parts.at(-1).push(p);
      size += p.length;
    }
    const name = full || `${out.length + 1}`;
    parts.forEach((ps, i) => out.push({ title: parts.length > 1 ? `${name} (${i + 1}/${parts.length})` : name, paragraphs: ps }));
  }
  if (!out.length) throw new Error("이 파일에서 글을 찾지 못했습니다.");
  if (out.length === 1 && out[0].title === "1") out[0].title = "";
  return out;
}

// ---- TXT ----
function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { /* 아래로 */ }
  return new TextDecoder("euc-kr").decode(bytes); // 오래된 한글 TXT
}
const HEADING = /^(제\s*\d+\s*[장화부편권]|\d+\s*[장화]|chapter\s+(\d+|[ivxlc]+)|part\s+(\d+|[ivxlc]+)|프롤로그|에필로그|prologue|epilogue)(?=[\s.:,-]|$)/i;
function parseTxt(bytes) {
  const lines = decodeText(bytes).replace(/\r\n?/g, "\n").split("\n");
  const filled = lines.filter((l) => l.trim());
  const blocks = lines.join("\n").split(/\n\s*\n/).filter((b) => b.trim());
  // 영어 고전처럼 한 문단을 70자쯤에서 끊고 빈 줄로 문단을 나눈 파일이면 줄을 다시 잇는다. 아니면 한 줄이 한 문단
  const wrapped = blocks.length > 1 && filled.length / blocks.length > 1.5 && filled.every((l) => l.length <= 100);
  const pieces = wrapped ? blocks.map((b) => (HEADING.test(b.trim()) ? b : b.replace(/\n/g, " "))).flatMap((b) => (HEADING.test(b.trim()) ? b.split("\n") : [b])) : filled;
  const chapters = [{ title: "", paragraphs: [] }];
  for (const piece of pieces) {
    const p = piece.trim();
    if (p.length < 60 && HEADING.test(p)) chapters.push({ title: p, paragraphs: [] });
    else chapters.at(-1).paragraphs.push(p);
  }
  return { chapters };
}

// ---- EPUB (= XHTML 을 담은 ZIP) ----
async function unzip(buffer) {
  const v = new DataView(buffer), files = new Map();
  let end = buffer.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("EPUB 파일이 아니거나 손상된 파일입니다.");
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true);
    const [nameLen, extraLen, noteLen] = [28, 30, 32].map((o) => v.getUint16(at + o, true));
    const local = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLen));
    files.set(name, { method, size, local });
    at += 46 + nameLen + extraLen + noteLen;
  }
  const read = async (name) => {
    const f = files.get(name);
    if (!f) return null;
    const start = f.local + 30 + v.getUint16(f.local + 26, true) + v.getUint16(f.local + 28, true);
    const raw = new Uint8Array(buffer, start, f.size);
    if (f.method === 0) return decodeText(raw);
    if (f.method !== 8) throw new Error("지원하지 않는 방식으로 압축된 파일입니다.");
    const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return decodeText(new Uint8Array(await new Response(stream).arrayBuffer()));
  };
  return { files, read };
}

const xml = (t) => new DOMParser().parseFromString(t, "application/xml");
const tags = (node, name) => [...node.getElementsByTagNameNS("*", name)];
// 책 속 HTML 은 믿을 수 없으니 화면에 붙이지 않고 글자만 꺼낸다 (DOMParser 문서에서는 스크립트가 돌지 않는다)
function readPage(source) {
  let doc = new DOMParser().parseFromString(source, "application/xhtml+xml");
  if (doc.getElementsByTagName("parsererror").length) doc = new DOMParser().parseFromString(source, "text/html");
  const body = doc.querySelector("body");
  if (!body) return [];
  body.querySelectorAll("script, style, nav, rt, rp, svg, sup").forEach((e) => e.remove());
  body.querySelectorAll("br").forEach((e) => e.replaceWith("\u2028")); // 소스의 줄바꿈과 구별되는 진짜 줄바꿈
  const BLOCK = "p, div, section, article, blockquote, li, ul, ol, dl, dt, dd, table, tr, td, h1, h2, h3, h4, h5, h6, pre, figure, figcaption, header, footer, aside, main, hr";
  const out = [];
  let loose = ""; // 블록 태그로 감싸지 않은 글
  const flush = () => { for (const t of loose.split("\u2028")) if (t.trim()) out.push({ text: t }); loose = ""; };
  (function walk(node) {
    for (const child of node.childNodes) {
      if (child.nodeType === 3 || child.nodeType === 4) loose += child.data.replace(/[ \t\r\n]+/g, " ");
      else if (child.nodeType !== 1) continue;
      else if (child.matches(BLOCK)) {
        flush();
        if (/^h[1-3]$/i.test(child.localName)) { if (child.textContent.trim()) out.push({ heading: child.textContent }); }
        else { walk(child); flush(); }
      } else walk(child);
    }
  })(body);
  flush();
  return out;
}

async function parseEpub(buffer) {
  const { files, read } = await unzip(buffer);
  const container = await read("META-INF/container.xml");
  if (!container) throw new Error("EPUB 파일이 아니거나 손상된 파일입니다.");
  const locks = await read("META-INF/encryption.xml");
  // 글꼴만 섞어 둔 것은 괜찮고, 그 밖의 암호화는 복사 방지(DRM)다
  const locked = locks && tags(xml(locks), "EncryptedData").some((d) => !/obfuscation|embedding|enc#RC/i.test(tags(d, "EncryptionMethod")[0]?.getAttribute("Algorithm") ?? ""));
  if (locked || files.has("META-INF/sinf.xml")) throw new Error("복사 방지(DRM)가 걸린 책이라 열 수 없습니다. DRM 없는 EPUB이나 TXT를 열어 주세요.");

  const opfPath = tags(xml(container), "rootfile")[0]?.getAttribute("full-path");
  const opf = xml((await read(opfPath)) ?? "");
  const resolve = (href) => decodeURIComponent(new URL(href, `http://x/${opfPath}`).pathname.slice(1));
  const items = new Map(tags(opf, "item").map((i) => [i.getAttribute("id"), i]));
  const chapters = [{ title: "", paragraphs: [] }];
  for (const ref of tags(opf, "itemref")) {
    const item = items.get(ref.getAttribute("idref"));
    if (!item || /\bnav\b/.test(item.getAttribute("properties") ?? "")) continue;
    const source = await read(resolve(item.getAttribute("href")));
    if (!source) continue;
    chapters.push({ title: "", paragraphs: [] });
    for (const { heading, text } of readPage(source)) {
      if (!heading) chapters.at(-1).paragraphs.push(text);
      else if (chapters.at(-1).paragraphs.length || chapters.at(-1).title) chapters.push({ title: heading, paragraphs: [] });
      else chapters.at(-1).title = heading;
    }
  }
  const meta = (name) => squash(tags(opf, name)[0]?.textContent ?? "");
  return { title: meta("title"), author: meta("creator"), chapters };
}

async function importFile(file) {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip && !/\.txt$/i.test(file.name)) throw new Error("TXT나 EPUB 파일만 열 수 있습니다.");
  const parsed = isZip ? await parseEpub(buffer) : parseTxt(bytes);
  const chapters = tidy(parsed.chapters);
  const book = {
    id: `my-${Date.now()}`, // 책장에 연 순서대로 놓인다
    title: parsed.title || file.name.normalize("NFC").replace(/\.\w+$/, ""),
    author: parsed.author ?? "",
    lang: guessLang(chapters),
    chapters,
  };
  await myBooks.put(book);
  navigator.storage?.persist?.(); // 브라우저가 공간이 모자랄 때 지우지 않도록 부탁한다
  return book;
}
