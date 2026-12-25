// 사용자 시험: scripts/import/bulletins-mail.mjs 를 사람이(또는 예약 작업이) 치는 그대로 별도 프로세스로 돌린다.
//
// 실행: npm run test:securitymail
// 임시 폴더에 메일 3통(실제 메일 자료)과 번호 파일을 두고 --no-db 로 돌린다 → DB·인터넷 없이 돈다.
// DB 와 붙인 시험(이미 아는 공지·APAR 연결·수집 기록 한 줄)은 운영가이드 16절의 통합 시험 참고.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const fixtures = fileURLToPath(new URL("./fixtures/ibm-mail/", import.meta.url));

/** 스크립트를 실행한다. 돌려주는 값: { code, out } (표준 출력 + 오류 출력) */
function run(...args) {
  const r = spawnSync(process.execPath, ["scripts/import/bulletins-mail.mjs", ...args], { cwd: repo, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** 메일 3통이 든 임시 폴더를 만들어 fn 에 넘기고 끝나면 지운다. */
function withMailDir(fn, { list } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sbmail-"));
  try {
    mkdirSync(join(dir, "mail", "inbox"), { recursive: true });
    for (const f of ["flash-20261215.json", "digest-20261216.json", "info-20261217.json"]) cpSync(join(fixtures, f), join(dir, "mail", "inbox", f));
    if (list !== undefined) writeFileSync(join(dir, "추가번호.txt"), list, "utf8");
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("미리보기: 분류 결과만 보여 주고 파일은 하나도 만들지 않는다", () =>
  withMailDir((dir) => {
    const r = run("--dir", dir, "--no-db");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /\[미리보기\].*새로 볼 메일 3통/);
    assert.match(r.out, /새 보안공지 1건/);
    assert.match(r.out, /실제로 쓰려면 --apply/);
    assert.equal(existsSync(join(dir, "추가번호.txt")), false);
    assert.equal(existsSync(join(dir, "mail", "처리기록.txt")), false);
  }));

test("적용: 새 공지 번호를 번호 파일에 더하고, 다시 돌리면 아무것도 더하지 않는다", () =>
  withMailDir((dir) => {
    const r = run("--dir", dir, "--no-db", "--apply");
    assert.equal(r.code, 0, r.out);
    const list = readFileSync(join(dir, "추가번호.txt"), "utf8");
    assert.match(list, /^# 메일로만 온 IBM 공지 번호/); // 파일이 없으면 설명 줄부터
    assert.match(list, /^7300800 {2}# 2026-12-16 메일 자동: IBM WebSphere/m); // 받은 날은 한국 날짜 (UTC 21시 → 다음 날)
    assert.equal(list.match(/^7300800/gm).length, 1);
    assert.equal(readFileSync(join(dir, "mail", "처리기록.txt"), "utf8").trim().split("\n").length, 3);
    assert.match(readFileSync(join(dir, "mail", "분류기록.md"), "utf8"), /메일 분류 \(IBM 알림 3통\)/);

    const again = run("--dir", dir, "--no-db", "--apply");
    assert.equal(again.code, 0, again.out);
    assert.match(again.out, /새로 볼 메일 0통/);
    assert.equal(readFileSync(join(dir, "추가번호.txt"), "utf8"), list); // 번호 파일 그대로
  }));

test("번호 파일에 이미 있는 공지는 새 공지로 더하지 않는다 (주소 모양으로 적혀 있어도)", () =>
  withMailDir(
    (dir) => {
      const r = run("--dir", dir, "--no-db", "--apply");
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /새 보안공지 0건/);
      assert.match(r.out, /이미 있는 보안공지 1건/);
      assert.equal(readFileSync(join(dir, "추가번호.txt"), "utf8"), "https://www.ibm.com/support/pages/node/7300800  # 사람이 적음"); // 줄바꿈 없이 끝난 파일도 그대로
    },
    { list: "https://www.ibm.com/support/pages/node/7300800  # 사람이 적음" },
  ));

test("깨진 메일 파일은 경고하고 나머지는 처리한다", () =>
  withMailDir((dir) => {
    writeFileSync(join(dir, "mail", "inbox", "broken.json"), "{ 깨짐", "utf8");
    writeFileSync(join(dir, "mail", "inbox", "wrong.json"), JSON.stringify({ subject: "형식 다름" }), "utf8");
    const r = run("--dir", dir, "--no-db", "--apply");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /경고: 메일 파일을 읽지 못했습니다\(broken\.json\)/);
    assert.match(r.out, /경고: 메일 파일을 읽지 못했습니다\(wrong\.json\): id·received·html 이 필요합니다/);
    assert.match(r.out, /새로 볼 메일 3통/);
  }));

test("메일 폴더가 없으면 0통으로 정상 종료", () => {
  const dir = mkdtempSync(join(tmpdir(), "sbmail-empty-"));
  try {
    const r = run("--dir", dir, "--no-db");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /전체 0통, 새로 볼 메일 0통/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("잘못 친 옵션·DB 정보 없음은 사용법과 함께 멈춘다", () => {
  const bad = run("--aply");
  assert.equal(bad.code, 2);
  assert.match(bad.out, /모르는 옵션: --aply/);
  const noDir = run("--dir");
  assert.equal(noDir.code, 2);
  assert.match(noDir.out, /--dir 뒤에 폴더를 적어 주세요/);
  const noEnv = spawnSync(process.execPath, ["scripts/import/bulletins-mail.mjs", "--dir", tmpdir()], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "", SUPABASE_SECRET_KEY: "" },
  });
  assert.equal(noEnv.status, 1);
  assert.match(noEnv.stderr, /DB 접속 정보가 없습니다.*--no-db/);
});

test(".html 모양(첫 줄 정보 + 본문 그대로)도 읽고, 같은 메일이 .json 과 .html 로 두 번 있어도 한 번만 센다", () =>
  withMailDir((dir) => {
    const m = JSON.parse(readFileSync(join(fixtures, "flash-20261215.json"), "utf8"));
    const head = `<!-- ${JSON.stringify({ id: m.id, received: m.received, subject: m.subject })} -->\n`;
    writeFileSync(join(dir, "mail", "inbox", "20261215-210148_same.html"), head + m.html, "utf8");
    const r = run("--dir", dir, "--no-db");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /전체 4통, 새로 볼 메일 3통/);
    assert.match(r.out, /새 보안공지 1건/);
  }));

// ── 한글 정리 파일 (2026-12-25) ─────────────────────────────────────────

const todo = (...args) => {
  const r = spawnSync(process.execPath, ["scripts/import/bulletins-brief-todo.mjs", ...args], { cwd: repo, encoding: "utf8" });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};

test("한글 정리: 정리 파일을 쓰면 '없는 문서'가 줄고, 깨진 파일은 경고만 하고 분류는 계속한다", () =>
  withMailDir((dir) => {
    assert.match(run("--dir", dir, "--no-db").out, /한글 정리: 있는 문서 0건, 없는 문서 11건/);
    assert.match(todo("--dir", dir, "--list").out, /한글 정리가 없는 문서 11건/);

    mkdirSync(join(dir, "mail", "brief"));
    writeFileSync(join(dir, "mail", "brief", "a.json"), JSON.stringify([
      { urls: ["https://www.ibm.com/support/pages/node/7300800"], what: "내용", why: "이유" },
      { urls: ["https://www.ibm.com/support/pages/node/7275155"], what: "이유가 없음" },
    ]), "utf8");
    writeFileSync(join(dir, "mail", "brief", "b.json"), "[ 깨짐", "utf8");
    const r = run("--dir", dir, "--no-db");
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /있는 문서 1건, 없는 문서 10건/);
    assert.match(r.out, /경고: 한글 정리를 건너뜁니다\(a\.json\) 2번째: what·why/);
    assert.match(r.out, /경고: 한글 정리 파일을 읽지 못했습니다\(b\.json\)/);
    assert.match(r.out, /새 보안공지 1건/);

    const t = todo("--dir", dir, "--list");
    assert.equal(t.code, 0, t.out);
    assert.match(t.out, /한글 정리가 없는 문서 10건 \(정리 있는 주소 1개\)/);
    assert.doesNotMatch(t.out, /node\/7300800/);
    assert.match(t.out, /node\/7275155/);
  }));

test("정리할 문서 보기: 메일 폴더가 없으면 0건, 잘못 친 옵션은 사용법과 함께 멈춘다", () => {
  const none = todo("--dir", join(tmpdir(), "sbmail-없는폴더"), "--list");
  assert.equal(none.code, 0, none.out);
  assert.match(none.out, /한글 정리가 없는 문서 0건/);
  for (const bad of [["--lst"], ["--dir"], ["--max", "많이"]]) {
    const r = todo(...bad);
    assert.equal(r.code, 2, bad.join(" "));
    assert.match(r.out, /옵션을 확인해 주세요/);
  }
});
