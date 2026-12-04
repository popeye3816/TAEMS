// 지식베이스 글을 마크다운으로 그리기 전에 다듬는 순수 함수 (서버·브라우저·시험 모두에서 쓴다)
//
// 왜 필요한가 (2026-12-04)
//   - 사례의 증상·원인·해결 칸은 원래 평문으로 그렸다. 작업일지에서 가져온 글을 글머리표·소제목으로 나눴으므로
//     이제 마크다운으로 그린다. 그런데 그대로 넘기면 두 가지가 깨진다.
//     1) 가린 값 표시 <IP>, <메일>, <개인키 가림> 과 default_<새이름> 같은 글자를 마크다운이 HTML 태그로 보고 지운다.
//     2) 사람이 평문으로 쓴 글의 줄바꿈이 한 줄로 붙는다 (마크다운은 줄바꿈 하나를 공백으로 본다).
//   - 코드(백틱·``` 블록) 안은 건드리지 않는다. 그 안에서는 글자가 그대로 보이므로 고칠 필요가 없고,
//     고치면 오히려 역슬래시가 보이게 된다.
//
// 시험: node --test scripts/tests/kb-markdown.test.mjs

// 가린 값 표시처럼 보이는 꺾쇠: 대문자 영어나 한글로 시작하고 꺾쇠·줄바꿈 없이 20자 안에 닫힌다.
// HTML 태그(<br>, <div>)는 소문자라 걸리지 않는다 — 다만 그런 태그도 화면에 그려지지는 않는다(react-markdown 기본값).
// 이미 역슬래시가 붙은 것(\<IP>)은 다시 붙이지 않는다 — 두 번 거쳐도 결과가 같게 (fieldMarkdown → Markdown 컴포넌트)
const MASK_TAG = /(?<!\\)<(?=[A-Z가-힣][^<>\n]{0,20}>)/g;

/** 한 줄에서 `코드` 밖의 가린 값 표시 앞에 역슬래시를 붙인다 ("<IP>" → "\<IP>", 화면에는 <IP> 로 보인다). */
function escapeLine(line: string): string {
  // 백틱으로 나눈 조각 중 짝수 번째(0, 2, …)가 코드 밖이다. 짝이 안 맞는 백틱이면 마지막 조각도 코드 밖으로 본다.
  const parts = line.split("`");
  const closed = parts.length % 2 === 1;
  return parts
    .map((p, i) => (i % 2 === 0 || (!closed && i === parts.length - 1) ? p.replace(MASK_TAG, "\\<") : p))
    .join("`");
}

/**
 * 마크다운 글 전체에서 가린 값 표시가 지워지지 않게 한다 (``` 블록 안은 그대로).
 * 인자: md — 마크다운 글 / 돌려주는 값: 고친 글
 */
export function escapeMaskTags(md: string): string {
  let fence = false;
  return md
    .split("\n")
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fence = !fence;
        return line;
      }
      return fence ? line : escapeLine(line);
    })
    .join("\n");
}

/**
 * 사례 칸(증상·원인·해결)을 화면용 마크다운으로 바꾼다.
 *   - 가린 값 표시 보호 (escapeMaskTags)
 *   - 줄바꿈 유지: 코드 블록 밖에서 내용이 있는 줄 다음에 바로 내용 있는 줄이 오면 줄 끝에 공백 2개
 *     (마크다운의 '강제 줄바꿈'). 글머리표 줄끼리는 어차피 나뉘므로 붙여도 모양이 같다.
 * 인자: text — 칸 내용 (평문이든 마크다운이든) / 돌려주는 값: 마크다운
 */
export function fieldMarkdown(text: string): string {
  const lines = escapeMaskTags(text.replace(/\r\n/g, "\n")).split("\n");
  let fence = false;
  return lines
    .map((line, i) => {
      if (/^\s*(```|~~~)/.test(line)) {
        fence = !fence;
        return line;
      }
      const next = lines[i + 1];
      if (fence || !line.trim() || next === undefined || !next.trim() || /^\s*(```|~~~)/.test(next)) return line;
      return `${line.replace(/\s+$/, "")}  `;
    })
    .join("\n");
}

/** 목록 미리보기용: 마크다운 기호를 떼고 한 줄로 (글머리표 "- ", 굵게 "**", 제목 "#", 백틱). */
export function plainPreview(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/^\s*([-*+]|\d+\.)\s+/gm, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\*\*|`/g, "")
    .replace(/\s*\n\s*/g, " · ")
    .trim();
}
