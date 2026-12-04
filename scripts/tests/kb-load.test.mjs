// 단위 시험: scripts/import/kb-load-lib.mjs (지식베이스 적재의 "무엇을 넣을지" 판단과 등록 기록 파일)
//
// 실행: node --test scripts/tests/kb-load.test.mjs     (npm run test:kbload)
// DB 없이 돈다. DB와 붙인 시험은 scripts/tests/worklog-auto.test.ps1 (노트북 내부 구성 DB 사용).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appendLedger, createLedger, parseArgs, pickFresh, planRefresh, readLedger } from "../import/kb-load-lib.mjs";

const item = (n) => ({ source_note: `작업일지 2026-12-0${n} 제목${n}`, title: `제목${n}` });

// 임시 폴더를 만들어 주고 시험이 끝나면 지운다
function withTmp(fn) {
  const dir = mkdtempSync(join(tmpdir(), "kbload-"));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// ── 인자 ────────────────────────────────────────────────────────────────

test("parseArgs: 예전 사용법(파일 없이, --apply 만)은 그대로 동작한다", () => {
  assert.deepEqual(parseArgs([]), { apply: false, file: ".import/kb.json", ledger: null, refresh: false });
  assert.deepEqual(parseArgs(["--apply"]), { apply: true, file: ".import/kb.json", ledger: null, refresh: false });
  assert.deepEqual(parseArgs([".import/worklog-kb.json", "--apply"]), { apply: true, file: ".import/worklog-kb.json", ledger: null, refresh: false });
});

test("parseArgs: --ledger 는 순서와 상관없이 읽고, 적재 파일과 섞이지 않는다", () => {
  assert.deepEqual(parseArgs(["--ledger", "a/기록.txt", "x.json", "--apply"]), { apply: true, file: "x.json", ledger: "a/기록.txt", refresh: false });
  assert.deepEqual(parseArgs(["x.json", "--ledger", "a/기록.txt"]), { apply: false, file: "x.json", ledger: "a/기록.txt", refresh: false });
});

test("parseArgs: --ledger 뒤에 파일이 없으면 사용법을 알려 주는 오류", () => {
  assert.throws(() => parseArgs(["x.json", "--ledger"]), /--ledger 뒤에 등록 기록 파일 경로/);
  assert.throws(() => parseArgs(["--ledger", "--apply"]), /예: --ledger/);
});

// ── 고르기 ──────────────────────────────────────────────────────────────

test("pickFresh: DB에 있는 글은 빼고 없는 글만 넣는다", () => {
  const r = pickFresh([item(1), item(2), item(3)], new Set([item(1).source_note]), null);
  assert.deepEqual(r.fresh.map((i) => i.title), ["제목2", "제목3"]);
  assert.equal(r.inDbCount, 1);
  assert.equal(r.deletedCount, 0);
});

test("pickFresh: 사람이 지운 글(기록에는 있고 DB에는 없음)은 다시 넣지 않는다", () => {
  const ledger = new Set([item(1).source_note, item(2).source_note]);
  const r = pickFresh([item(1), item(2), item(3)], new Set([item(1).source_note]), ledger);
  assert.deepEqual(r.fresh.map((i) => i.title), ["제목3"]);
  assert.equal(r.inDbCount, 1);
  assert.equal(r.deletedCount, 1);
});

test("pickFresh: 같은 파일 안의 같은 출처는 한 번만, 빈 입력은 0건", () => {
  assert.deepEqual(pickFresh([item(1), item(1)], new Set(), null).fresh.length, 1);
  assert.deepEqual(pickFresh([], new Set(), new Set()), { fresh: [], inDbCount: 0, deletedCount: 0 });
});

// ── 등록 기록 파일 ──────────────────────────────────────────────────────

test("등록 기록: 없으면 null, 만들면 설명 줄은 빼고 읽힌다, 덧붙이면 늘어난다", () =>
  withTmp((dir) => {
    const path = join(dir, "등록기록.txt");
    assert.equal(readLedger(path), null);
    createLedger(path, new Set(["작업일지 2026-11-29 가", "작업일지 2026-11-29 나"]));
    assert.deepEqual([...readLedger(path)].sort(), ["작업일지 2026-11-29 가", "작업일지 2026-11-29 나"]);
    appendLedger(path, ["작업일지 2026-12-03 다"]);
    appendLedger(path, []); // 0건이면 파일을 건드리지 않는다
    assert.equal(readLedger(path).size, 3);
    assert.match(readFileSync(path, "utf8"), /^# /); // 맨 위 설명 줄
  }));

test("등록 기록: 이미 있으면 덮어쓰지 않는다 (지운 글의 기록이 사라지면 안 됨)", () =>
  withTmp((dir) => {
    const path = join(dir, "등록기록.txt");
    createLedger(path, new Set(["a"]));
    assert.throws(() => createLedger(path, new Set(["b"])), /이미 있습니다/);
    assert.deepEqual([...readLedger(path)], ["a"]);
  }));

test("등록 기록: 메모장으로 고쳐 BOM·CRLF·빈 줄이 생겨도 같은 값으로 읽힌다", () =>
  withTmp((dir) => {
    const path = join(dir, "등록기록.txt");
    writeFileSync(path, "﻿작업일지 2026-12-01 가\r\n\r\n  # 설명\r\n작업일지 2026-12-02 나  \r\n", "utf8");
    assert.deepEqual([...readLedger(path)], ["작업일지 2026-12-01 가", "작업일지 2026-12-02 나"]);
  }));

// ── 이미 들어간 초안 다시 바꾸기 (--refresh-drafts, 2026-12-04) ──────────

test("parseArgs: --refresh-drafts", () => {
  assert.equal(parseArgs(["x.json", "--refresh-drafts"]).refresh, true);
  assert.equal(parseArgs(["x.json", "--refresh-drafts", "--apply"]).apply, true);
});

const row = (n, extra = {}) => ({
  id: `id${n}`, source_note: `작업일지 2026-12-0${n} 제목${n}`, status: "draft", updated_by: null,
  symptom: "옛 증상", cause: null, solution: "옛 해결 한 덩어리", content: "원본: …", ...extra,
});
const fresh = (n) => ({
  source_note: `작업일지 2026-12-0${n} 제목${n}`, title: `제목${n}`,
  symptom: "옛 증상", cause: "원인 문장", solution: "- 조치 1\n- 조치 2", content: "### 원본\n\n- …",
});

test("planRefresh: 사람이 손대지 않은 초안만, 바뀐 칸만 바꾼다", () => {
  const p = planRefresh([fresh(1)], [row(1)]);
  assert.equal(p.updates.length, 1);
  assert.deepEqual(Object.keys(p.updates[0].fields).sort(), ["cause", "content", "solution"]); // 증상은 같아서 빠짐
  assert.equal(p.updates[0].id, "id1");
});

test("planRefresh: 사람이 고친 글·게시된 글·없는 글·이미 같은 글은 건드리지 않는다", () => {
  const items = [fresh(1), fresh(2), fresh(3), fresh(4)];
  const rows = [
    row(1, { updated_by: "사람" }), // 고쳤거나 게시·초안 전환을 눌렀던 글
    row(2, { status: "published" }),
    { ...row(4), ...fresh(4), id: "id4" }, // 이미 새 모양
  ];
  const p = planRefresh(items, rows);
  assert.deepEqual(
    { n: p.updates.length, edited: p.edited, published: p.published, same: p.same, missing: p.missing },
    { n: 0, edited: 1, published: 1, same: 1, missing: 1 },
  );
});

test("planRefresh: 빈 칸(null)과 없는 칸(undefined)은 같은 것으로 본다", () => {
  const item = { ...fresh(1), cause: undefined };
  const p = planRefresh([item], [{ ...row(1), ...fresh(1), cause: null, id: "id1" }]);
  assert.equal(p.same, 1);
});
