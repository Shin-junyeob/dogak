// 친 글자(typed)를 본문(target)에 맞춘다. 오타가 나도 막지 않고, 빠뜨리거나 더 친 글자·띄어쓰기 차이는
// 뒤 글자를 보고 다시 맞춰서 그 뒤가 전부 오타로 번지지 않게 한다.
const SAME = { "“": '"', "”": '"', "‘": "'", "’": "'", "—": "-", "–": "-" };
const norm = (c) => SAME[c] ?? c.normalize("NFD").replace(/^([A-Za-z])[\u0300-\u036f]+$/, "$1"); // é → e
// 한글·영문 자판으로 못 치는 글자(한자, £, ½ …)는 아무 키나 받는다
const ANY = Symbol("any");
const typeable = (c) => /[ -~ㄱ-ㅣ가-힣]/.test(c);
const nfc = (c) => c.normalize("NFC"); // NFD 로 풀린 한글을 되돌린다
const isHangul = (c) => /[ㄱ-ㅣ가-힣]/.test(c);

// marks[i]: "ok" | "miss" (지나온 글자), pos: 다음에 칠 자리, pending: 아직 조합 중일 수 있는 마지막 글자
function align(target, typed) {
  const t = Array.from(target, (c) => { const n = nfc(norm(c)); return typeable(n) ? n : ANY; });
  const s = Array.from(typed, (c) => nfc(norm(c)));
  const marks = [];
  let i = 0;
  let pending = "";
  const skipTo = (n) => { while (i < n) marks[i++] = "miss"; };

  for (let j = 0; j < s.length && i < t.length; j++) {
    const c = s[j], next = s[j + 1], next2 = s[j + 2];
    if (c === t[i] || (t[i] === ANY && c !== " ")) { marks[i++] = "ok"; continue; }

    if (c === " ") {
      // 본문보다 띄어 쓴 경우는 무시, 단어를 덜 치고 띄운 경우는 다음 단어로
      const gap = t.indexOf(" ", i);
      if (next !== undefined && next !== t[i] && gap > 0 && next === t[gap + 1]) skipTo(gap + 1);
      continue;
    }
    // 마지막 한글은 조합 중일 수 있으니(ㄱ→가→각) 다음 글자가 올 때까지 판정하지 않는다.
    // IME 이벤트 순서는 브라우저마다 달라서 일부러 쓰지 않는다.
    const last = j === s.length - 1;
    if (t[i] === " ") {
      if (c === t[i + 1]) { marks[i] = "ok"; marks[i + 1] = "ok"; i += 2; }      // 붙여 쓴 경우
      else if (last && isHangul(c)) { marks[i++] = "ok"; pending = c; }
      continue;                                                                  // 더 친 글자
    }
    if (last && isHangul(c)) { pending = c; continue; }
    if (next !== undefined && next === t[i] && next2 === t[i + 1]) continue;     // 한 글자 더 침
    if (c === t[i + 1] && next !== undefined && next === t[i + 2]) {             // 한 글자 빠뜨림
      marks[i] = "miss"; marks[i + 1] = "ok"; i += 2; continue;
    }
    marks[i++] = "miss";
  }
  return { marks, pos: i, pending, done: i >= t.length || (pending !== "" && i === t.length - 1) };
}

if (typeof module !== "undefined") module.exports = { align };
