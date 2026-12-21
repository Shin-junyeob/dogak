"""저작권이 만료된 책을 받아 books.js(목록)와 books/<id>.json(본문)을 만든다.  실행: uv run tools/build_books.py

이미 books/ 에 있는 책은 다시 받지 않는다(공개한 뒤 본문이 바뀌면 읽던 자리가 어긋난다). 새로 받으려면 그 파일을 지우고 실행한다.

한국어는 위키문헌, 영어는 구텐베르크 프로젝트. 책을 더하려면 KOREAN 이나 ENGLISH 에 한 줄 넣는다.
구텐베르크 조건에 맞게 머리말·꼬리말(상표와 이용 조건 부분)은 떼고 본문만 쓴다.
"""

import collections
import json
import re
import subprocess
import time
import unicodedata
import urllib.parse
from collections.abc import Callable
from pathlib import Path

ROOT = Path(__file__).parent.parent
KOREAN = [
    # id, 위키문헌 문서명, 표시 제목, 작가, 발표 연도
    ("dongbaek", "동백꽃", "동백꽃", "김유정", 1936),
    ("bombom", "봄봄", "봄·봄", "김유정", 1935),
    ("unsu", "운수 좋은 날", "운수 좋은 날", "현진건", 1924),
    ("memil", "메밀꽃 필 무렵", "메밀꽃 필 무렵", "이효석", 1936),
    ("nalgae", "날개", "날개", "이상", 1936),
]
ENGLISH = [
    # id, 구텐베르크 번호, 제목, 작가, 발표 연도, 챕터 제목을 찾는 정규식(첫 그룹 = 번호, 둘째 = 제목), 챕터 수
    ("oz", 55, "The Wonderful Wizard of Oz", "L. Frank Baum", 1900, r"^Chapter ([IVXL]+)\n(.+)$", 24),
    ("alice", 11, "Alice’s Adventures in Wonderland", "Lewis Carroll", 1865,
     r"^CHAPTER ([IVXL]+)\.\n(.+)$", 12),
    ("sherlock", 1661, "The Adventures of Sherlock Holmes", "Arthur Conan Doyle", 1892,
     r"^([IVXL]+)\. ([A-Z][A-Z’ -]{3,})$", 12),
    ("gatsby", 64317, "The Great Gatsby", "F. Scott Fitzgerald", 1925,
     r"^ {20,}([IVXL]+)()$", 9),
    ("pride", 42671, "Pride and Prejudice", "Jane Austen", 1813,
     r"^ *CHAPTER ([IVXL]+)\.?()$", 61),
]
# 사람이 옮겼고 자유롭게 쓸 수 있는 번역만 싣는다. 출처와 번역자를 속표지에 밝힌다.
TRANSLATIONS = {
    "oz": dict(
        page="번역:오즈의 마법사",
        title="오즈의 마법사",
        author="라이먼 프랭크 바움",
        credit="Woosa7 옮김, 위키문헌, CC BY-SA 4.0",
        source="https://ko.wikisource.org/wiki/번역:오즈의_마법사",
    ),
}
HANJA = r"\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff"


def get(url: str) -> str:
    # urllib 은 uv 파이썬의 인증서 목록에 구텐베르크의 루트가 없어 실패한다. curl 은 맥의 신뢰 목록으로 검사한다.
    done = subprocess.run(
        ["curl", "-sSfL", "-m", "40", "--retry", "3", "-A", "Mozilla/5.0 (text fetch script)", url], capture_output=True, check=True
    )
    return done.stdout.decode("utf-8-sig").replace("\r", "")


def cached(name: str, make: Callable[[], list[dict]]) -> list[dict]:
    path = ROOT / "books" / f"{name}.json"
    if not path.exists():
        chapters = make()
        assert all(len(c["paragraphs"]) > 2 for c in chapters), f"{name}: 빈 챕터가 있다"
        path.write_text(json.dumps(chapters, ensure_ascii=False, indent=0))
    return json.loads(path.read_text())


def korean(page: str) -> list[dict]:
    query = urllib.parse.urlencode(
        {"action": "parse", "page": page, "prop": "wikitext", "format": "json", "formatversion": 2}
    )
    wikitext = json.loads(get(f"https://ko.wikisource.org/w/api.php?{query}"))["parse"]["wikitext"]
    return [{"title": "", "paragraphs": plain(wikitext)}]


def plain(wikitext: str) -> list[str]:
    text = re.split(r"^=+\s*(?:라이선스|바깥 고리)\s*=+", wikitext, flags=re.M)[0]
    text = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->|<center>.*?</center>", "", text, flags=re.S)
    while (out := re.sub(r"\{\{[^{}]*\}\}", "", text)) != text:  # 중첩 틀은 안쪽부터
        text = out
    text = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", text)
    text = re.sub(r"<br\s*/?>", "\n\n", text)
    text = re.sub(r"<[^>]+>|'{2,}", "", text)
    text = re.sub(rf"\s*\([{HANJA}\s,·]+\)", "", text)  # 한글 뒤에 병기된 한자는 칠 수 없다
    return paragraphs(text)


def english(number: int, heading: str) -> list[dict]:
    raw = get(f"https://www.gutenberg.org/ebooks/{number}.txt.utf-8")
    body = re.search(r"\*\*\* START OF.*?\*\*\*\n(.*)\*\*\* END OF", raw, re.S)[1]
    toc = dict(re.findall(r"^ +([IVXL]+)\. {2,}(.+)$", body, re.M))  # 제목이 대문자뿐일 때 차례의 표기를 쓴다
    marks = list(re.finditer(heading, body, re.M))
    chapters = []
    for order, (mark, following) in enumerate(zip(marks, [*marks[1:], None]), 1):
        text = body[mark.end() : following.start() if following else len(body)]
        text = re.sub(r"\[Illustration.*?\]", "", text, flags=re.S)
        text = re.sub(r"_([^_]+)_", r"\1", text)  # 기울임 표시
        text = text.replace("æ", "ae").replace("œ", "oe").replace("\u200a", "").replace("--", "—")
        text = re.split(r"^ *(?:THE END|END OF .*VOL.*|Transcriber.s note:?) *$", text, flags=re.M | re.I)[0]
        text = re.sub(r"^ *[IVXL]+\. *$", "", text, flags=re.M)  # 챕터 안의 작은 번호
        # 들여 쓴 덩어리는 시나 편지 머리라서 줄을 살린다
        text = re.sub(r"(?:^ {2,}\S.*\n)+", lambda m: "\n" + m[0].replace("\n", "\n\n"), text, flags=re.M)
        number_, title = mark.groups()
        title = toc.get(number_, title) if title else ""
        chapters.append({"title": f"{number_}. {title}" if title else f"Chapter {order}", "paragraphs": paragraphs(text)})
    return chapters


def translated(page: str, count: int) -> list[dict]:
    """위키문헌의 번역본. "<문서>/제1장" 부터 원문과 같은 수의 장이 있어야 한다."""
    chapters = []
    for n in range(1, count + 1):
        wikitext = get(f"https://ko.wikisource.org/w/index.php?action=raw&title={urllib.parse.quote(f'{page}/제{n}장')}")
        time.sleep(0.7)  # 한꺼번에 부르면 거절당한다
        title = re.search(r"^\|부제 = (.+)$", wikitext, re.M)[1]
        body = re.sub(r"<div style=[^>]*>.*?</div>", "", wikitext)  # 본문 위에 되풀이된 장 제목
        chapters.append({"title": re.sub(r"\s+", " ", title), "paragraphs": plain(body)})
    return chapters


def paragraphs(text: str) -> list[str]:
    text = unicodedata.normalize("NFC", re.sub(r"…+", "...", text))
    found = (re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n\s*\n", text))
    return [p for p in found if re.search(r"[^\s*·•=_-]", p)]  # "* * *" 같은 장식은 뺀다


if __name__ == "__main__":
    (ROOT / "books").mkdir(exist_ok=True)
    made = [(id_, t, a, y, "ko", cached(id_, lambda page=page: korean(page)), 1) for id_, page, t, a, y in KOREAN]
    made += [(id_, t, a, y, "en", cached(id_, lambda n=n, h=h: english(n, h)), count) for id_, n, t, a, y, h, count in ENGLISH]
    index = []
    for id_, title, author, year, lang, chapters, count in made:
        assert len(chapters) == count, f"{title}: 챕터 {len(chapters)}개 (예상 {count})"
        names = {lang: dict(title=title, author=author)}
        if info := TRANSLATIONS.get(id_):
            other = "en" if lang == "ko" else "ko"
            cached(f"{id_}.{other}", lambda info=info, count=count: translated(info["page"], count))
            names[other] = {k: v for k, v in info.items() if k != "page"}
        index.append(dict(id=id_, lang=lang, year=year, names=names))
        everything = [p for c in chapters for p in c["paragraphs"]]
        odd = collections.Counter(re.findall(r"[^가-힣ㄱ-ㅣ0-9A-Za-z .,?!\"'()\-“”‘’—~:;]", "".join(everything)))
        sizes = [sum(map(len, c["paragraphs"])) for c in chapters]
        print(title, count, "챕터", len(everything), "문단", sum(sizes), "자, 가장 긴 챕터", max(sizes),
              "최장 문단", max(map(len, everything)), dict(odd))
    (ROOT / "books.js").write_text("const BOOKS = " + json.dumps(index, ensure_ascii=False, indent=1) + ";\n")
