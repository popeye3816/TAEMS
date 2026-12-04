// 단위 시험: src/lib/kb-markdown.ts (지식베이스 칸을 마크다운으로 그리기 전 다듬기)
//
// 실행: npm run test:kbmd   (= node --test scripts/tests/kb-markdown.test.mjs)
// 전제: Node 24 이상 (.ts 를 그대로 불러온다). DB·브라우저 없이 돈다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { escapeMaskTags, fieldMarkdown, plainPreview } from "../../src/lib/kb-markdown.ts";

const BS = String.fromCharCode(92); // 역슬래시 한 글자 (셸·편집기에서 역슬래시가 바뀌는 일을 피하려고 글자 번호로 만든다)

test("escapeMaskTags: 가린 값 표시 앞에 역슬래시를 붙여 화면에 글자 그대로 보이게 한다", () => {
  assert.equal(escapeMaskTags("접속 <IP>:5000, 담당 <메일>"), `접속 ${BS}<IP>:5000, 담당 ${BS}<메일>`);
  assert.equal(escapeMaskTags("키 <개인키 가림> 와 default_<새이름>"), `키 ${BS}<개인키 가림> 와 default_${BS}<새이름>`);
});

test("escapeMaskTags: HTML 태그·부등호·코드 안은 그대로", () => {
  assert.equal(escapeMaskTags("줄<br>바꿈"), "줄<br>바꿈");
  assert.equal(escapeMaskTags("a < b 이고 c > d"), "a < b 이고 c > d");
  assert.equal(escapeMaskTags("명령 `curl <IP>` 실행"), "명령 `curl <IP>` 실행");
  assert.equal(escapeMaskTags("```\nssh <IP>\n```\n밖 <IP>"), `\`\`\`\nssh <IP>\n\`\`\`\n밖 ${BS}<IP>`);
});

test("escapeMaskTags: 두 번 거쳐도 결과가 같다 (fieldMarkdown 뒤 Markdown 컴포넌트에서 한 번 더)", () => {
  const once = escapeMaskTags("접속 <IP> 확인");
  assert.equal(escapeMaskTags(once), once);
});

test("escapeMaskTags: 짝 없는 백틱 뒤도 코드 밖으로 본다", () => {
  assert.equal(escapeMaskTags("백틱 ` 하나 <IP>"), `백틱 \` 하나 ${BS}<IP>`);
});

test("fieldMarkdown: 평문의 줄바꿈은 강제 줄바꿈(공백 2개)으로 유지한다", () => {
  assert.equal(fieldMarkdown("첫 줄\n둘째 줄\n\n새 문단"), "첫 줄  \n둘째 줄\n\n새 문단");
  assert.equal(fieldMarkdown("윈도우\r\n줄바꿈"), "윈도우  \n줄바꿈");
});

test("fieldMarkdown: 글머리표와 코드 블록은 모양을 해치지 않는다", () => {
  assert.equal(fieldMarkdown("- 가\n- 나"), "- 가  \n- 나");
  assert.equal(fieldMarkdown("설명\n```\nls -l\ncd /\n```"), "설명\n```\nls -l\ncd /\n```");
});

test("fieldMarkdown: 빈 글", () => {
  assert.equal(fieldMarkdown(""), "");
});

test("plainPreview: 마크다운 기호를 떼고 한 줄로", () => {
  assert.equal(plainPreview("- **추가**: 덤프 확인\n- `ls` 실행"), "추가: 덤프 확인 · ls 실행");
  assert.equal(plainPreview("## 제목\n\n본문 1. 이 아니라"), "제목 · 본문 1. 이 아니라");
  assert.equal(plainPreview("1. 설치\n2. 확인"), "설치 · 확인");
  assert.equal(plainPreview(null), "");
});
