// 단위 시험: src/lib/kb-fields.ts (지식베이스 화면이 쓰는 순수 함수)
//
// 실행: npm run test:kb        (= node --test scripts/tests/)
// 전제: Node 24 이상 — .ts 파일을 그대로 불러온다(타입 표기를 자동으로 떼어 냄). 추가 설치 없음.
// DB·브라우저 없이 돈다. 화면과 DB를 붙인 시험은 scripts/tests/kb-db.test.sh 와 docs/02_운영가이드.md 9절 참고.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  KB_CATEGORIES,
  KB_CATEGORY_HINT,
  KB_KINDS,
  KB_KIND_LABEL,
  KB_TOPICS,
  extractToc,
  kbDates,
  kstDate,
  workDateOf,
  headingId,
  kbHref,
  oneOf,
  parseLearnOrder,
  parseTags,
  splitInlineCode,
  uniqueId,
} from "../../src/lib/kb-fields.ts";

// ── 값 목록이 DB·가져오기 도구와 같은가 ─────────────────────────────────
// 세 곳(화면·DB·가져오기) 중 하나만 고치면 저장할 때 DB가 거부한다. 그 실수를 여기서 잡는다.

/** 글에서 'a', 'b' 처럼 따옴표로 감싼 값들을 순서대로 꺼낸다. */
const quoted = (s) => [...s.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);

test("분류·주제·종류 목록이 DB 마이그레이션의 check 조건과 같다", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261129000000_kb_taxonomy.sql", import.meta.url), "utf8");
  const inList = (column) => quoted(new RegExp(`check \\(${column} in \\(([^)]*)\\)`).exec(sql)[1]);
  assert.deepEqual(inList("category"), [...KB_CATEGORIES]);
  assert.deepEqual(inList("topic"), [...KB_TOPICS]);
  assert.deepEqual(inList("kind"), [...KB_KINDS]);
});

test("분류·주제 목록이 가져오기 도구(worklog.py)와 같다", () => {
  const py = readFileSync(new URL("../import/worklog.py", import.meta.url), "utf8");
  const tuple = (name) => quoted(new RegExp(`^${name} = \\(([^)]*)\\)`, "m").exec(py)[1]);
  assert.deepEqual(tuple("KB_CATEGORIES"), [...KB_CATEGORIES]);
  assert.deepEqual(tuple("KB_TOPICS"), [...KB_TOPICS]);
});

test("모든 분류에 설명이, 모든 종류에 이름이 있다", () => {
  for (const c of KB_CATEGORIES) assert.ok(KB_CATEGORY_HINT[c], c);
  for (const k of KB_KINDS) assert.ok(KB_KIND_LABEL[k], k);
});

// ── oneOf: 주소창·폼에서 온 값 걸러 내기 ────────────────────────────────

test("oneOf 는 목록에 있는 값만 돌려준다", () => {
  assert.equal(oneOf(KB_CATEGORIES, "Liberty"), "Liberty");
  assert.equal(oneOf(KB_CATEGORIES, "WAS"), undefined); // 개편 전 이름은 이제 없는 값
  assert.equal(oneOf(KB_CATEGORIES, "liberty"), undefined); // 대소문자가 다르면 다른 값
  assert.equal(oneOf(KB_CATEGORIES, ""), undefined);
  assert.equal(oneOf(KB_CATEGORIES, null), undefined);
  assert.equal(oneOf(KB_CATEGORIES, undefined), undefined);
  assert.equal(oneOf(KB_KINDS, "basic'; drop table kb_articles;--"), undefined); // 이상한 값
});

// ── parseTags / parseLearnOrder ─────────────────────────────────────────

test("parseTags 는 쉼표·#·공백으로 나누고 겹치는 것을 뺀다", () => {
  assert.deepEqual(parseTags("OOM, heapdump #힙  OOM"), ["OOM", "heapdump", "힙"]);
  assert.deepEqual(parseTags(""), []);
  assert.deepEqual(parseTags(null), []);
  assert.equal(parseTags(Array.from({ length: 30 }, (_, i) => `t${i}`).join(",")).length, 20); // 최대 20개
});

test("parseLearnOrder 는 1~999 의 정수만 받는다", () => {
  assert.equal(parseLearnOrder("1"), 1);
  assert.equal(parseLearnOrder(" 12 "), 12);
  assert.equal(parseLearnOrder("999"), 999);
  for (const bad of ["", null, undefined, "0", "-1", "1000", "1.5", "abc", "1e2", "１"]) {
    assert.equal(parseLearnOrder(bad), null, String(bad));
  }
});

// ── kbHref: 목록 주소 ───────────────────────────────────────────────────

/** 주소의 ? 뒤를 { 이름: 값 } 으로 바꿔 비교하기 쉽게 한다. */
const params = (href) => Object.fromEntries(new URL(href, "http://x").searchParams);

test("kbHref: 조건이 없으면 /kb", () => {
  assert.equal(kbHref({}), "/kb");
  assert.equal(kbHref({ category: "Liberty" }, { category: undefined }), "/kb");
});

test("kbHref: 조건을 더하고 한글·특수문자를 주소용으로 바꾼다", () => {
  const href = kbHref({ category: "Liberty" }, { topic: "설치·구성" });
  assert.ok(href.startsWith("/kb?"));
  assert.deepEqual(params(href), { category: "Liberty", topic: "설치·구성" });
  assert.deepEqual(params(kbHref({}, { q: "OOM & heap=1" })), { q: "OOM & heap=1" });
});

test("kbHref: 분류를 바꾸면 주제는 지워진다", () => {
  const base = { category: "Liberty", topic: "설치·구성", kind: "case" };
  assert.deepEqual(params(kbHref(base, { category: "JENNIFER" })), { category: "JENNIFER", kind: "case" });
  assert.deepEqual(params(kbHref(base, { category: undefined })), { kind: "case" });
  // 분류와 주제를 함께 주면 둘 다 쓴다 (글 읽기 화면의 위치 표시가 이렇게 부른다)
  assert.deepEqual(params(kbHref({}, { category: "IHS", topic: "인증서·보안" })), { category: "IHS", topic: "인증서·보안" });
  // 같은 분류를 다시 눌러도 주제는 남는다
  assert.deepEqual(params(kbHref(base, { category: "Liberty" })), base);
});

test("kbHref: 조건이 바뀌면 1쪽으로, 쪽 번호는 직접 줄 때만 붙는다", () => {
  assert.deepEqual(params(kbHref({ category: "Liberty", page: 3 }, { kind: "guide" })), { category: "Liberty", kind: "guide" });
  assert.deepEqual(params(kbHref({ category: "Liberty" }, { page: 2 })), { category: "Liberty", page: "2" });
  assert.deepEqual(params(kbHref({ category: "Liberty" }, { page: 1 })), { category: "Liberty" }); // 1쪽은 적지 않는다
});

// ── 목차 ────────────────────────────────────────────────────────────────

test("headingId: 한글은 두고 공백·기호는 - 로", () => {
  assert.equal(headingId("2. 설치 (Linux)"), "2-설치-linux");
  assert.equal(headingId("`server.xml` 구조"), "server-xml-구조");
  assert.equal(headingId("!!!"), "section"); // 글자가 하나도 없으면 기본 이름
});

test("uniqueId: 같은 이름은 -2, -3 을 붙인다", () => {
  const seen = new Map();
  assert.deepEqual([uniqueId("a", seen), uniqueId("a", seen), uniqueId("b", seen), uniqueId("a", seen)], ["a", "a-2", "b", "a-3"]);
});

test("extractToc: ## 와 ### 만 뽑고 코드 블록 안의 # 은 건너뛴다", () => {
  const md = [
    "# 문서 제목",
    "## 개요",
    "글",
    "```bash",
    "## 이것은 셸 주석",
    "```",
    "### 세부 **굵게** [링크](http://a)",
    "#### 너무 깊은 제목",
    "## 개요",
    "#해시태그는 제목이 아님",
  ].join("\n");
  assert.deepEqual(extractToc(md), [
    { level: 2, text: "개요", id: "개요" },
    { level: 3, text: "세부 굵게 링크", id: "세부-굵게-링크" },
    { level: 2, text: "개요", id: "개요-2" },
  ]);
});

test("extractToc: 빈 글·제목 없는 글은 빈 목차", () => {
  assert.deepEqual(extractToc(null), []);
  assert.deepEqual(extractToc(""), []);
  assert.deepEqual(extractToc("그냥 글\n- 목록"), []);
});

// ── 평문 속 코드 ────────────────────────────────────────────────────────

test("splitInlineCode: 백틱으로 감싼 부분만 코드로 나눈다", () => {
  assert.deepEqual(splitInlineCode("설정 `mmap.mode=AUTO` 확인 후 `재기동`"), [
    { code: false, text: "설정 " },
    { code: true, text: "mmap.mode=AUTO" },
    { code: false, text: " 확인 후 " },
    { code: true, text: "재기동" },
  ]);
});

test("splitInlineCode: 가린 값 표시(<IP>)와 짝 없는 백틱은 그대로 둔다", () => {
  assert.deepEqual(splitInlineCode("접속 <IP> 에서 확인"), [{ code: false, text: "접속 <IP> 에서 확인" }]);
  assert.deepEqual(splitInlineCode("백틱 ` 하나"), [{ code: false, text: "백틱 ` 하나" }]);
  assert.deepEqual(splitInlineCode("줄을 `넘는\n백틱` 은 코드 아님"), [{ code: false, text: "줄을 `넘는\n백틱` 은 코드 아님" }]);
  assert.deepEqual(splitInlineCode(""), []);
  // 나눈 조각을 다시 이으면 원래 글이 된다 (글자를 잃지 않는다)
  const src = "a `b` c `d` e";
  assert.equal(splitInlineCode(src).map((p) => (p.code ? `\`${p.text}\`` : p.text)).join(""), src);
});

// ── 날짜 표시 (2026-12-03 추가: 목록·글 화면에 작업일·등록일) ──────────────

test("kstDate: UTC 시각을 한국 날짜로 바꾼다 (오전 9시 전 글이 하루 앞당겨지지 않음)", () => {
  assert.equal(kstDate("2026-11-29T15:30:00Z"), "2026-11-30"); // 한국 11-30 00:30
  assert.equal(kstDate("2026-11-29T14:59:59Z"), "2026-11-29"); // 한국 11-29 23:59
  assert.equal(kstDate("2026-12-31T16:00:00+00:00"), "2027-01-01"); // 해가 바뀌는 경계
  assert.equal(kstDate(null), "");
  assert.equal(kstDate(""), "");
});

test("workDateOf: 작업일지 출처에서만 날짜를 꺼낸다", () => {
  assert.equal(workDateOf("작업일지 2026-11-05 뷰서버 기동 실패 분석"), "2026-11-05");
  assert.equal(workDateOf("작업일지 2026-11-05"), "2026-11-05");
  assert.equal(workDateOf("기존 엑셀 2026-11-05 시트"), null); // 다른 출처
  assert.equal(workDateOf("작업일지 2026-11-0 제목"), null); // 날짜 모양이 아님
  assert.equal(workDateOf("작업일지 2026-11-051 제목"), null);
  assert.equal(workDateOf(null), null);
  assert.equal(workDateOf(undefined), null);
});

test("kbDates: 수정일은 등록일과 다른 날일 때만, 작업일은 작업일지 글일 때만", () => {
  assert.deepEqual(
    kbDates({ created_at: "2026-11-29T06:15:00Z", updated_at: "2026-11-29T08:00:00Z", source_note: "작업일지 2026-11-05 가" }),
    { registered: "2026-11-29", updated: null, worked: "2026-11-05" },
  );
  assert.deepEqual(
    kbDates({ created_at: "2026-11-29T06:15:00Z", updated_at: "2026-12-03T01:00:00Z", source_note: null }),
    { registered: "2026-11-29", updated: "2026-12-03", worked: null },
  );
  // UTC 로는 같은 날이지만 한국 날짜로는 다른 날 → 수정일을 보인다
  assert.equal(kbDates({ created_at: "2026-11-29T10:00:00Z", updated_at: "2026-11-29T16:00:00Z" }).updated, "2026-11-30");
});
