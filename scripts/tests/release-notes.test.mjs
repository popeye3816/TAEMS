// 단위 시험: src/lib/release-notes.ts (릴리즈 노트 화면·적재 스크립트가 쓰는 순수 함수)
//
// 실행: npm run test:releases     (= node --test scripts/tests/release-notes.test.mjs)
// 전제: Node 24 이상(.ts 파일을 그대로 불러온다). DB·브라우저 없이 돈다.
// 실제 원천 파일 검사 시험은 환경변수 RN_JSON 에 파일 경로가 있을 때만 돈다 (파일은 저장소에 없으므로).
//   예: $env:RN_JSON="C:\...\out\jennifer_releasenotes.json"; npm run test:releases

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  RN_CATEGORIES,
  RN_PRODUCTS,
  RN_TAGS,
  RN_TAG_LABEL,
  compareVersion,
  limitItems,
  orderForDisplay,
  parseVersion,
  pickReleases,
  rnHref,
  searchWords,
  validateReleaseFile,
} from "../../src/lib/release-notes.ts";

// ── 값 목록이 DB 와 같은가 ──────────────────────────────────────────────
test("분류 목록이 DB 마이그레이션의 check 조건과 같다", () => {
  const sql = readFileSync(new URL("../../supabase/migrations/20261130000000_release_notes.sql", import.meta.url), "utf8");
  const inList = /check \(category in \(([^)]*)\)\)/.exec(sql)[1];
  assert.deepEqual([...inList.matchAll(/'([^']+)'/g)].map((m) => m[1]), [...RN_CATEGORIES]);
});

test("모든 자동 태그에 화면 이름이 있다", () => {
  for (const t of RN_TAGS) assert.ok(RN_TAG_LABEL[t], t);
});

// ── 버전 ────────────────────────────────────────────────────────────────
test("parseVersion: 숫자 묶음만 받고 v 접두는 허용", () => {
  assert.deepEqual(parseVersion("5.6.4.48"), [5, 6, 4, 48]);
  assert.deepEqual(parseVersion(" v5.6.4 "), [5, 6, 4]);
  assert.deepEqual(parseVersion("5"), [5]);
  for (const bad of ["", null, undefined, "5.6.4.", ".5.6", "5..6", "5.6.4a", "5.6.4.48;drop", "1.2.3.4.5.6.7", "최신"]) {
    assert.equal(parseVersion(bad), null, String(bad));
  }
});

test("compareVersion: 문자열이 아니라 숫자로 비교한다 (5.6.4.9 < 5.6.4.10)", () => {
  assert.ok(compareVersion([5, 6, 4, 9], [5, 6, 4, 10]) < 0);
  assert.ok(compareVersion([5, 7, 0, 1], [5, 6, 5, 12]) > 0);
  assert.equal(compareVersion([5, 6, 4], [5, 6, 4, 0]), 0);
  assert.ok(compareVersion([5, 6, 4], [5, 6, 4, 1]) < 0);
});

// ── 버전 고르기 ─────────────────────────────────────────────────────────
const R = (product, version) => ({
  id: `${product}-${version}`, product, product_label: product, version, version_line: version.split(".").slice(0, 3).join("."),
  version_sort: version.split(".").map(Number), release_date: null, source_url: null, notices: [], tags: [], vuln_ids: [], item_count: 0,
});
const ALL = [R("server", "5.6.4.9"), R("server", "5.6.4.10"), R("server", "5.6.4.11"), R("server", "5.6.5.1"), R("agent_java", "5.6.4.10")];
const ids = (list) => list.map((r) => r.id);

test("pickReleases: 구간은 from 을 빼고 to 를 넣는다", () => {
  assert.deepEqual(ids(pickReleases(ALL, { product: "server", from: "5.6.4.9", to: "5.6.4.11" })), ["server-5.6.4.10", "server-5.6.4.11"]);
});

test("pickReleases: from 만 있으면 그 뒤 전부, to 만 있으면 to 까지", () => {
  assert.deepEqual(ids(pickReleases(ALL, { product: "server", from: "5.6.4.10" })), ["server-5.6.4.11", "server-5.6.5.1"]);
  assert.deepEqual(ids(pickReleases(ALL, { product: "server", to: "5.6.4.9" })), ["server-5.6.4.9"]);
});

test("pickReleases: 제품·계열로 거르고, 조건이 없으면 전부", () => {
  assert.deepEqual(ids(pickReleases(ALL, { product: "agent_java" })), ["agent_java-5.6.4.10"]);
  assert.deepEqual(ids(pickReleases(ALL, { line: "5.6.5" })), ["server-5.6.5.1"]);
  assert.equal(pickReleases(ALL, {}).length, ALL.length);
  // 거꾸로 된 구간(from > to)은 빈 결과 — 오류가 나지 않는다
  assert.deepEqual(pickReleases(ALL, { product: "server", from: "5.6.5.1", to: "5.6.4.9" }), []);
});

test("orderForDisplay: 날짜 최신 먼저, 같은 날이면 높은 버전 먼저, 날짜 없는 것은 맨 뒤", () => {
  const list = [
    { id: "a", release_date: "2026-01-01", version_sort: [5, 6, 4, 9] },
    { id: "b", release_date: "2026-01-01", version_sort: [5, 6, 4, 10] },
    { id: "c", release_date: null, version_sort: [5, 7, 0, 1] },
    { id: "d", release_date: "2026-03-01", version_sort: [5, 6, 2, 1] },
  ];
  assert.deepEqual(orderForDisplay(list).map((r) => r.id), ["d", "b", "a", "c"]);
  assert.equal(list[0].id, "a"); // 원래 배열은 바꾸지 않는다
});

test("limitItems: 화면 순서의 앞 버전 항목부터 남기고, 잘렸는지 알려 준다", () => {
  const ordered = [{ id: "new" }, { id: "old" }];
  const items = [
    { release_id: "old", seq: 1 }, { release_id: "new", seq: 2 }, { release_id: "new", seq: 1 }, { release_id: "old", seq: 2 },
  ];
  const r = limitItems(ordered, items, 3);
  assert.deepEqual(r.shown.map((i) => `${i.release_id}${i.seq}`), ["new1", "new2", "old1"]);
  assert.equal(r.truncated, true);
  assert.equal(limitItems(ordered, items, 4).truncated, false);
  assert.deepEqual(limitItems(ordered, [], 3), { shown: [], truncated: false });
});

// ── 검색어 ──────────────────────────────────────────────────────────────
test("searchWords: 소문자, 2글자 이상, % _ \\ 제거, 최대 5개", () => {
  assert.deepEqual(searchWords("OOM 비동기"), ["oom", "비동기"]);
  assert.deepEqual(searchWords("KVE-2026-1016"), ["kve-2026-1016"]);
  assert.deepEqual(searchWords("%"), []); // 전부 걸리는 패턴 주입을 막는다
  assert.deepEqual(searchWords("a_b"), []); // _ 를 지우면 한 글자씩 남아 빠진다
  assert.deepEqual(searchWords("x 가"), []);
  assert.equal(searchWords("aa bb cc dd ee ff gg").length, 5);
  assert.deepEqual(searchWords(undefined), []);
});

// ── 주소 ────────────────────────────────────────────────────────────────
const params = (href) => Object.fromEntries(new URL(href, "http://x").searchParams);

test("rnHref: 조건이 없으면 /kb/releases, 값은 주소용으로 바꾼다", () => {
  assert.equal(rnHref({}), "/kb/releases");
  assert.deepEqual(params(rnHref({}, { q: "KVE-2026-1016 & x" })), { q: "KVE-2026-1016 & x" });
});

test("rnHref: 제품을 바꾸면 계열·구간은 지우고 태그·검색은 남긴다", () => {
  const base = { product: "server", line: "5.6.4", from: "5.6.4.1", to: "5.6.4.9", tag: "security", q: "oom" };
  assert.deepEqual(params(rnHref(base, { product: "agent_java" })), { product: "agent_java", tag: "security", q: "oom" });
  // 같은 제품이면 그대로
  assert.deepEqual(params(rnHref(base, { product: "server" })), base);
  // 태그만 바꾸면 나머지는 그대로
  assert.deepEqual(params(rnHref(base, { tag: undefined })), { product: "server", line: "5.6.4", from: "5.6.4.1", to: "5.6.4.9", q: "oom" });
});

// ── 원천 파일 검사 ──────────────────────────────────────────────────────
const good = () => ({
  schema_version: "1.0",
  releases: [
    {
      product: "server", product_label: "Server", version: "5.6.5.10", version_line: "5.6.5", version_sort: [5, 6, 5, 10],
      release_date: "2026-06-08", sections: [{ category: "security", items: [{ text: "KVE-2026-1016 조치", children: [] }] }],
    },
  ],
});

test("validateReleaseFile: 올바른 파일은 통과하고 건수를 센다", () => {
  assert.deepEqual(validateReleaseFile(good()), { ok: true, errors: [], releases: 1, items: 1 });
});

test("validateReleaseFile: 틀린 곳마다 이유를 문장으로 알려 준다", () => {
  const cases = [
    [(d) => (d.schema_version = "2.0"), /schema_version/],
    [(d) => (d.releases = []), /비어/],
    [(d) => (d.releases[0].product = "agent_php"), /product/],
    [(d) => (d.releases[0].version = "5.6.x"), /version 모양/],
    [(d) => (d.releases[0].version_sort = [5, 6, 5, 9]), /version_sort/],
    [(d) => (d.releases[0].version_line = "5.6.4"), /version_line/],
    [(d) => (d.releases[0].release_date = "2026-6-8"), /release_date/],
    [(d) => (d.releases[0].sections[0].category = "fix"), /분류/],
    [(d) => (d.releases[0].sections[0].items[0].text = "  "), /본문/],
    [(d) => d.releases.push(structuredClone(d.releases[0])), /두 번/],
    [(d) => delete d.releases[0].sections, /sections/],
  ];
  for (const [mutate, pattern] of cases) {
    const d = good();
    mutate(d);
    const r = validateReleaseFile(d);
    assert.equal(r.ok, false, String(pattern));
    assert.match(r.errors.join("\n"), pattern);
  }
  assert.equal(validateReleaseFile(null).ok, false);
  assert.equal(validateReleaseFile("문자열").ok, false);
});

test("validateReleaseFile: 오류는 최대 20개까지만 모은다 (화면이 넘치지 않게)", () => {
  const d = good();
  d.releases = Array.from({ length: 50 }, (_, i) => ({ ...good().releases[0], product: "x", version: `5.6.5.${i + 1}`, version_sort: [5, 6, 5, i + 1] }));
  assert.equal(validateReleaseFile(d).errors.length, 20);
});

// ── 실제 원천 파일 (있을 때만) ──────────────────────────────────────────
const real = process.env.RN_JSON;
test("실제 원천 파일이 검사를 통과하고 README 의 건수(174개·690건)와 같다", { skip: !real || !existsSync(real) ? "RN_JSON 이 없어 건너뜀" : false }, () => {
  const d = JSON.parse(readFileSync(real, "utf8").replace(/^\uFEFF/, ""));
  const r = validateReleaseFile(d);
  assert.deepEqual(r.errors, []);
  assert.equal(r.releases, 174);
  assert.equal(r.items, 690);
  assert.ok(d.releases.every((x) => RN_PRODUCTS.includes(x.product)));
});
