// 단위 시험: src/lib/asana.ts (아사나 문의 화면·적재 스크립트가 쓰는 순수 함수)
//
// 실행: npm run test:asana     (= node --test scripts/tests/asana.test.mjs)
// 전제: Node 24 이상(.ts 파일을 그대로 불러온다). DB·브라우저 없이 돈다.
// 실제 정리 문서 시험은 환경변수 ASANA_MD 에 문서 경로가 있을 때만 돈다 (문서는 저장소 밖에 있으므로).
//   예: $env:ASANA_MD="C:\work\doc\claude_code\jennifer\아사나_이슈정리_20261214-20261220.md"; npm run test:asana

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  asanaHref,
  asanaTaskUrl,
  looksLikeVersion,
  maskAsanaText,
  mergeFollowup,
  parseAsanaDoc,
  searchWords,
  sectionFields,
  statusOf,
  withYear,
} from "../../src/lib/asana.ts";

// 시험용 정리 문서: 작업 2건(답변 완료 1, 미결 1), 하위 글머리표, 고객사 "(안 적힘)", 가릴 값(사설 IP·메일)
const DOC = `# 아사나(JENNIFER) 이슈 정리 — 2026-12-14 ~ 2026-12-20

- 만든 날: 2026-12-20
- 대상: 메일 2통

## 한눈에 보기

| # | 메일 받은 날 | 프로젝트 | 제목 | 고객사 | 본사 답변 상태 |
|---|---|---|---|---|---|
| 1 | 12-17 | JENNIFER5 | inst_id 범위 제한 | KB국민카드 | 답변 완료, 종료(Closed) |
| 2 | 12-15 | JENNIFER5 | Tomcat Deadlock | (안 적힘) | 임시 조치 안내. 원인 분석은 미결 |

---

## 1. inst_id 범위 제한
- 작업번호: 1221605171815329
- 올린 사람: 박채정(락플레이스) / 서버 5.6.4.19 / 자바
- 올린 이유: 서버 10.1.2.3 에서 inst_id 범위를 물었다. 담당 hong@example.com
- 본사 답변(Nomin):
  - inst_id 범위 지정은 안 된다.
  - \`inst_id_array = 1001\` 줄 반복을 권장.
- 결과: 고객에게 전달한 뒤 종료됐다.

## 2. Tomcat Shutdown 시 Thread Deadlock
- 작업번호: 1221514403024189
- 올린 사람: 김현철(싸이웰인티그레이션) / 서버 5.7.0.6, 에이전트 5.6.4.45
- 올린 이유: Tomcat 종료 시 deadlock.
- 본사 답변: \`trace_thread = false\` 로 임시 조치.
- 결과: 임시 조치로 운영 중. 원인 분석은 **아직 없다.**

---

## 시험 정리에서 알게 된 점
- 이 절은 작업이 아니다.
`;

test("parseAsanaDoc: 기간·만든 날·작업 수", () => {
  const d = parseAsanaDoc(DOC, "a.md");
  assert.deepEqual(d.errors, []);
  assert.deepEqual(d.period, { from: "2026-12-14", to: "2026-12-20" });
  assert.equal(d.made, "2026-12-20");
  assert.equal(d.source, "a.md");
  assert.equal(d.tasks.length, 2, "'## 시험 정리에서 알게 된 점' 같은 번호 없는 절은 작업이 아니다");
  assert.equal(d.followups.length, 0);
});

test("parseAsanaDoc: 칸 내용 (표 + 절)", () => {
  const [t1, t2] = parseAsanaDoc(DOC, "a.md").tasks;
  assert.equal(t1.task_id, "1221605171815329");
  assert.equal(t1.project, "JENNIFER5");
  assert.equal(t1.customer, "KB국민카드");
  assert.equal(t1.mail_date, "2026-12-17");
  assert.equal(t1.first_seen, "2026-12-20");
  assert.equal(t1.poster, "박채정(락플레이스) / 서버 5.6.4.19 / 자바", "버전 번호는 가리지 않는다");
  assert.match(t1.answer, /^\(Nomin\)/, "답변한 사람(괄호)을 앞에 남긴다");
  assert.match(t1.answer, /\n- inst_id 범위 지정은 안 된다\.\n- `inst_id_array = 1001`/, "하위 글머리표는 들여쓰기를 빼고 남긴다");
  assert.equal(t1.status, "answered");
  assert.equal(t2.customer, null, "(안 적힘)은 고객사 없음");
  assert.equal(t2.status, "pending", "표 상태에 '미결'이 있으면 미결");
  assert.equal(t2.answer, "`trace_thread = false` 로 임시 조치.");
});

test("parseAsanaDoc: 가릴 값은 가리고 경고로 알린다", () => {
  const d = parseAsanaDoc(DOC, "a.md");
  const t1 = d.tasks[0];
  assert.ok(!t1.reason.includes("10.1.2.3") && t1.reason.includes("<IP>"));
  assert.ok(!t1.reason.includes("hong@example.com") && t1.reason.includes("<메일>"));
  assert.ok(d.warnings.some((w) => w.includes("1221605171815329") && w.includes("사설 IP 1개") && w.includes("메일 주소 1개")));
});

test("parseAsanaDoc: 작업번호 없는 절·중복 번호·표 없음·기간 없음은 오류", () => {
  assert.ok(parseAsanaDoc(DOC.replace("- 작업번호: 1221605171815329\n", "")).errors.some((e) => e.includes("1번 절")));
  assert.ok(parseAsanaDoc(DOC.replace("1221514403024189", "1221605171815329")).errors.some((e) => e.includes("두 번")));
  assert.ok(parseAsanaDoc(DOC.replace("## 한눈에 보기", "## 요약")).errors.some((e) => e.includes("한눈에 보기")));
  const noPeriod = parseAsanaDoc(DOC.replace("2026-12-14 ~ 2026-12-20", "이번 주"));
  assert.ok(noPeriod.errors.some((e) => e.includes("정리 기간")));
  assert.ok(parseAsanaDoc("# 제목 2026-12-14 ~ 2026-12-20\n").errors.some((e) => e.includes("하나도")));
});

test("parseAsanaDoc: 줄바꿈 CRLF·BOM 이 있어도 같게 읽는다", () => {
  const d = parseAsanaDoc("\uFEFF" + DOC.replace(/\n/g, "\r\n"));
  assert.deepEqual(d.errors, []);
  assert.equal(d.tasks.length, 2);
  assert.ok(!d.tasks[0].answer.includes("\r"));
});

test("parseAsanaDoc: 표에 없는 절은 경고, 메일 날짜 없음", () => {
  const d = parseAsanaDoc(DOC.replace(/^\| 2 \|.*$/m, ""));
  assert.deepEqual(d.errors, []);
  assert.equal(d.tasks[1].mail_date, null);
  assert.ok(d.warnings.some((w) => w.includes("2번 절")));
});

const FOLLOW = `# 아사나(JENNIFER) 이슈 정리 — 2026-12-21 ~ 2026-12-27
- 만든 날: 2026-12-28
## 한눈에 보기
| # | 메일 받은 날 | 프로젝트 | 제목 | 고객사 | 본사 답변 상태 |
|---|---|---|---|---|---|
## 지난주 미결 다시 확인
### Tomcat Shutdown 시 Thread Deadlock
- 작업번호: 1221514403024189
- 본사 답변(Albert): 원인은 shutdown hook 순서.
- 결과: 답변 완료.
### JDK 9+ ClassCastException
- 작업번호: 1221514783099329
- 본사 답변: 새 답변 없음
- 결과: **미결.** 재현 시험 중.
`;

test("parseAsanaDoc: 지난주 미결 다시 확인 절", () => {
  const d = parseAsanaDoc(FOLLOW, "b.md");
  assert.deepEqual(d.errors, []);
  assert.equal(d.tasks.length, 0);
  assert.equal(d.followups.length, 2);
  const [a, b] = d.followups;
  assert.equal(a.task_id, "1221514403024189");
  assert.equal(a.answer, "(Albert) 원인은 shutdown hook 순서.");
  assert.equal(a.status, "answered");
  assert.equal(a.checked, "2026-12-28");
  assert.equal(b.answer, "", "'새 답변 없음'은 답변이 아니다");
  assert.equal(b.status, "pending");
});

test("parseAsanaDoc: 제목 끝 괄호의 작업번호, '상태' 칸, '없음. …' 표기 (지시문 바뀌기 전 문서)", () => {
  const old = `# 아사나(JENNIFER) 이슈 정리 — 2026-12-12 ~ 2026-12-20
- 만든 날: 2026-12-20
## 한눈에 보기
| # | 메일 받은 날 | 프로젝트 | 제목 | 고객사 | 본사 답변 상태 |
|---|---|---|---|---|---|
| — | — | — | 이번 주 새 작업 없음 | — | — |
## 지난주 미결 다시 확인
### 1. JDK 9+ 에서 ClassCastException (1221514783099329)
- 담당자: Albert
- 새 답변: **없음.** 그 뒤 본사 댓글이 달리지 않았다.
- 상태: 미결(재현 시험 결과 답 없음).
`;
  const d = parseAsanaDoc(old, "old.md");
  assert.deepEqual(d.errors, []);
  assert.equal(d.tasks.length, 0, "'—' 줄은 작업이 아니다");
  assert.equal(d.followups.length, 1);
  const [f] = d.followups;
  assert.equal(f.task_id, "1221514783099329");
  assert.equal(f.title, "JDK 9+ 에서 ClassCastException", "앞 번호와 끝 괄호 번호는 제목에서 뗀다");
  assert.equal(f.answer, "", "'없음.'으로 시작하면 새 답변이 아니다");
  assert.equal(f.status, "pending");
  assert.match(f.result, /^미결/);
  // 작업번호 줄이 있으면 그것이 먼저
  const both = parseAsanaDoc(DOC.replace("## 1. inst_id 범위 제한", "## 1. inst_id 범위 제한 (1234567)"));
  assert.equal(both.tasks[0].task_id, "1221605171815329");
  assert.equal(both.tasks[0].title, "inst_id 범위 제한");
});

test("mergeFollowup: 답변을 덧붙이고, 같은 것을 두 번 넣어도 한 번만", () => {
  const prev = parseAsanaDoc(DOC, "a.md").tasks[1];
  const f = parseAsanaDoc(FOLLOW, "b.md").followups[0];
  const m1 = mergeFollowup(prev, f, "b.md");
  assert.ok(m1.answer.startsWith(prev.answer), "지난 답변은 지우지 않는다");
  assert.ok(m1.answer.includes("**(2026-12-28 다시 확인)**\n(Albert) 원인은 shutdown hook 순서."));
  assert.equal(m1.status, "answered");
  assert.equal(m1.result, "답변 완료.");
  assert.equal(m1.last_checked, "2026-12-28");
  assert.equal(m1.first_seen, "2026-12-20", "처음 정리한 날은 그대로");
  assert.equal(m1.source_doc, "b.md");
  const m2 = mergeFollowup(m1, f, "b.md");
  assert.equal(m2.answer, m1.answer, "같은 문서를 다시 적재해도 중복으로 붙지 않는다");
});

test("mergeFollowup: 새 답변·결과가 없으면 확인일만 바뀐다", () => {
  const prev = parseAsanaDoc(DOC, "a.md").tasks[1];
  const f = { task_id: prev.task_id, title: "", answer: "", result: "", status: "pending", checked: "2026-12-28" };
  const m = mergeFollowup(prev, f);
  assert.equal(m.answer, prev.answer);
  assert.equal(m.result, prev.result);
  assert.equal(m.status, "pending");
  assert.equal(m.last_checked, "2026-12-28");
});

test("sectionFields: 이어지는 줄·빈 줄·들여쓰지 않은 줄", () => {
  const f = sectionFields(["- 올린 이유: 첫 줄", "  - 하위", "", "  - 하위2", "그냥 글", "  - 이건 붙지 않음", "- 결과: 끝"]);
  assert.equal(f["올린 이유"], "첫 줄\n- 하위\n\n- 하위2");
  assert.equal(f["결과"], "끝");
});

test("statusOf", () => {
  assert.equal(statusOf("답변 완료"), "answered");
  assert.equal(statusOf("**미결.** 재현 중"), "pending");
  assert.equal(statusOf(undefined, null, ""), "answered");
  assert.equal(statusOf("답변 완료", "원인 분석은 미결"), "pending");
});

test("withYear: 월-일에 연도 붙이기, 해 넘김", () => {
  assert.equal(withYear("12-17", "2026-12-20"), "2026-12-17");
  assert.equal(withYear("1-3", "2027-01-07"), "2027-01-03");
  assert.equal(withYear("12-30", "2027-01-05"), "2026-12-30");
  assert.equal(withYear("2026-12-01", null), "2026-12-01");
  assert.equal(withYear("어제", "2026-12-20"), null);
  assert.equal(withYear("12-17", null), null);
});

test("maskAsanaText: 버전은 두고 IP·연락처·비밀값은 가린다", () => {
  const r = maskAsanaText(
    "서버 5.6.4.19, 5.5.3.16→5.7.0.7, Liberty 26.0.0.11, 접속 203.0.113.7, 사설 192.168.0.x, 127.0.0.1, " +
      "010-1234-5678, 02-123-4567, password=abc, `token: xyz`, Bearer abcdefghij123, a@b.co",
  );
  for (const keep of ["5.6.4.19", "5.5.3.16→5.7.0.7", "26.0.0.11", "127.0.0.1"]) assert.ok(r.text.includes(keep), keep);
  for (const gone of ["203.0.113.7", "192.168.0.x", "010-1234-5678", "02-123-4567", "abc,", "xyz", "abcdefghij123", "a@b.co"])
    assert.ok(!r.text.includes(gone), gone);
  assert.ok(r.text.includes("password=****") && r.text.includes("`token: ****`"), "이름은 남기고 값만, 백틱은 지킨다");
  assert.deepEqual(maskAsanaText("아무것도 없음").masked, []);
  // 이름에 token 이 들어간 설정의 숫자·참거짓 값은 설정값이라 가리지 않는다
  const cfg = maskAsanaText("`llm_proxy_model_private_openai_maxtoken_in_k=32`, `first_token_timeout_seconds=600`, use_token=true, api_token=ab12cd34ef");
  assert.ok(cfg.text.includes("maxtoken_in_k=32") && cfg.text.includes("timeout_seconds=600") && cfg.text.includes("use_token=true"));
  assert.ok(cfg.text.includes("api_token=****") && !cfg.text.includes("ab12cd34ef"), "문자·숫자 섞인 값은 가린다");
  assert.equal(maskAsanaText(null).text, "");
});

test("looksLikeVersion", () => {
  assert.equal(looksLikeVersion([5, 6, 4, 19], ""), true);
  assert.equal(looksLikeVersion([26, 0, 0, 11], ""), true);
  assert.equal(looksLikeVersion([9, 0, 5, 300], ""), true);
  assert.equal(looksLikeVersion([12, 34, 5, 6], "에이전트 "), true);
  assert.equal(looksLikeVersion([203, 0, 113, 7], "접속 "), false);
});

test("asanaHref·asanaTaskUrl·searchWords", () => {
  assert.equal(asanaHref({}), "/kb/asana");
  assert.equal(asanaHref({ q: "mfa", status: "pending", page: 3 }, { project: "JENNIFER5" }), "/kb/asana?q=mfa&status=pending&project=JENNIFER5");
  assert.equal(asanaHref({ status: "pending" }, { page: 2 }), "/kb/asana?status=pending&page=2");
  assert.equal(asanaHref({ status: "pending" }, { status: undefined }), "/kb/asana");
  assert.equal(asanaTaskUrl("1221605171815329"), "https://app.asana.com/1/1209821659890361/task/1221605171815329");
  assert.equal(asanaTaskUrl("javascript:alert(1)"), null);
  assert.deepEqual(searchWords("  Tomcat  deadlock tomcat a "), ["tomcat", "deadlock"]);
  assert.deepEqual(searchWords(undefined), []);
});

// ── 실제 정리 문서 (있을 때만) ───────────────────────────────────────────
const REAL = process.env.ASANA_MD;
test("실제 정리 문서: 오류 없이 8건, 미결 2건", { skip: !REAL || !existsSync(REAL) ? "ASANA_MD 없음" : false }, () => {
  const d = parseAsanaDoc(readFileSync(REAL, "utf8"), "real.md");
  assert.deepEqual(d.errors, []);
  assert.equal(d.tasks.length, 8);
  const pending = d.tasks.filter((t) => t.status === "pending").map((t) => t.task_id).sort();
  // 미결목록.txt 의 두 작업과 같아야 한다
  assert.deepEqual(pending, ["1221514403024189", "1221514783099329"]);
  for (const t of d.tasks) {
    assert.ok(t.title && t.reason && t.answer && t.result, `${t.task_id} 칸이 비어 있음`);
    assert.match(t.mail_date ?? "", /^2026-12-1[4-7]$/);
  }
});
