# 도각

**https://shin-junyeob.github.io/dogak/**

책을 한 글자씩 타이핑하며 천천히 읽는 웹앱. 이름은 기계식 키보드에서 나는 도각도각 소리에서 왔습니다.
속도도 점수도 없습니다. 내 키보드 소리를 들으며 읽기만 하면 됩니다.

- 펼친 책 화면. 쪽 끝까지 치면 종이가 휘며 넘어갑니다.
- 오타가 나도 막지 않고, 띄어쓰기 차이는 봐줍니다.
- 읽던 위치는 이 브라우저에만 저장합니다. 로그인도 서버도 없습니다.
- 내 TXT·EPUB 파일을 열 수 있습니다. 파일은 어디로도 보내지 않습니다. 복사 방지(DRM)가 걸린 책은 열 수 없습니다.

## 실행

```sh
python3 -m http.server 8123   # http://localhost:8123
node --test                   # 글자 맞춤 테스트
uv run tools/build_books.py   # 책 본문 다시 받기 (books.js, books/)
```

빌드 과정과 설치할 라이브러리가 없는 정적 페이지입니다.

## 책 출처

원작은 모두 저작권 보호 기간이 끝난 작품입니다.

- 한국어: [위키문헌](https://ko.wikisource.org) - 동백꽃, 봄·봄(김유정), 운수 좋은 날(현진건), 메밀꽃 필 무렵(이효석), 날개(이상)
- 영어: [Project Gutenberg](https://www.gutenberg.org) - The Wonderful Wizard of Oz, Alice’s Adventures in Wonderland, The Adventures of Sherlock Holmes, The Great Gatsby, Pride and Prejudice
- 한국어 번역: [오즈의 마법사](https://ko.wikisource.org/wiki/번역:오즈의_마법사) - Woosa7 옮김, 위키문헌, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.ko). 본문은 고치지 않고 위키 서식만 뺐습니다. `books/oz.ko.json`도 같은 조건으로 배포합니다.

글꼴은 Google Fonts의 [고운바탕](https://fonts.google.com/specimen/Gowun+Batang)입니다.
