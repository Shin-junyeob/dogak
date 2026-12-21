// 실행: node --test
const test = require("node:test");
const assert = require("node:assert");
const { align } = require("./align.js");
const show = (t, s) => {
  const r = align(t, s);
  return r.marks.map((m) => (m === "ok" ? "o" : "x")).join("") + (r.pending && "?") + (r.done ? "!" : "");
};

test("그대로 치면 끝까지 맞음", () => assert.equal(show("나는 간다.", "나는 간다."), "oooooo!"));
test("조합 중인 글자는 오타가 아님", () => {
  assert.equal(show("각자", "ㄱ"), "?");
  assert.equal(show("각자", "가"), "?");
  assert.equal(show("가자", "갖"), "?"); // 도깨비불: 갖 → 가자
  assert.equal(show("가자", "가자"), "oo!");
});
test("띄어쓰기 뒤 조합도 오타가 아님", () => assert.equal(show("가 나다", "가ㄴ"), "oo?"));
test("오타가 나도 계속 진행", () => assert.equal(show("나는 간다.", "나눈 간다."), "oxoooo!"));
test("띄어쓰기 차이는 봐줌", () => {
  assert.equal(show("할 수 있다", "할수있다"), "oooooo!");
  assert.equal(show("할수있다", "할 수 있다"), "oooo!");
});
test("빠뜨리거나 더 쳐도 뒤로 번지지 않음", () => {
  assert.equal(show("우리 수탉이 막 쫓기었다", "우리 수이 막 쫓기었다"), "oooox" + "ooooooo" + "o!");
  assert.equal(show("우리 수탉이 막", "우리 수수탉이 막"), "oooooooo!");
  assert.equal(show("푸드득푸드득 하고", "푸드 하고"), "ooxxxxxoo!");
});
test("따옴표와 줄표는 자판에 있는 글자로", () => assert.equal(show("“반 — 것”", '"반 - 것"'), "ooooooo!"));
test("마지막 글자가 틀려도 끝낼 수 있음", () => assert.equal(show("간다", "간댜"), "o?!"));
test("자판에 없는 글자는 아무 키나, 악센트는 기본 글자로", () => {
  assert.equal(show("£50", "L50"), "ooo!");
  assert.equal(show("학교(校)다", "학교(ㅎ)다"), "oooooo!");
  assert.equal(show("café — oh", "cafe - oh"), "ooooooooo!");
});
