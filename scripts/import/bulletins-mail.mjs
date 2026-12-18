// IBM 알림 메일을 분류해, 새 보안공지 번호를 수집용 번호 파일에 더한다 (2026-12-18)
//
// 흐름 (매일 자동)
//   1. Claude 예약 작업 "【매일】IBM 보안공지 메일 저장" 이 회사 메일함(chlee@unipoint.co.kr)에서
//      replyno@us.ibm.com 이 보낸 메일을 받아 .import/bulletins/mail/inbox/<받은시각>_<id끝12자>.html 로 저장한다.
//      (첫 줄 <!-- {"id","received","subject"} --> + 본문 HTML, 또는 .json — 모양은 parseSavedMail. 메일을 읽는 일만 Claude 가
//       하고, 분류 규칙은 이 스크립트·src/lib/security-mail.ts 에 있다)
//   2. 이 스크립트가 아직 처리하지 않은 메일을 읽어 분류한다.
//        보안공지        → 시스템(DB)·번호 파일에 없으면 .import/bulletins/추가번호.txt 끝에 더한다 → 이어서 도는
//                          bulletins-collect.mjs 가 공지 페이지를 받아 분석·판정한다.
//        iFix·수정 파일  → APAR 로 이미 들어간 공지와 잇는다 (보고만, DB 는 바꾸지 않음 — 공지 페이지를 다시 받으면 APAR 가 갱신된다)
//        그 밖의 안내    → 보고만 (보안공지 아님)
//   3. 처리한 메일 id 를 .import/bulletins/mail/처리기록.txt 에, 분류 결과를 .import/bulletins/mail/분류기록.md 에 남긴다.
//
// 사용법 (저장소 폴더에서)
//   node --env-file=.env.local scripts/import/bulletins-mail.mjs            미리보기 (파일·DB 를 바꾸지 않음)
//   node --env-file=.env.local scripts/import/bulletins-mail.mjs --apply    번호 파일·처리기록·분류기록·수집 기록(DB) 쓰기
//   ... --dir <폴더>     메일 폴더 (기본 .import/bulletins). 시험할 때 임시 폴더를 준다
//   ... --no-db          DB 를 읽지도 쓰지도 않는다 (이미 아는 공지 = 번호 파일뿐, 시험용)
//
// 실행 계정: 이 PC 의 일반 사용자. DB 는 .env 파일의 service_role 키로 읽기(공지 번호·APAR)와 수집 기록 한 줄 쓰기만 한다.
// 종료 코드: 0 정상(새 메일이 없어도), 1 실패, 2 사용법 오류.
// 시험: node --test scripts/tests/security-mail.test.mjs (분류 규칙), scripts/tests/bulletins-mail.test.mjs (이 스크립트)

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { parseDocNoList } from "../../src/lib/security-bulletins.ts";
import { classifyMails, parseSavedMail, reportMarkdown } from "../../src/lib/security-mail.ts";

const HELP = `IBM 알림 메일 분류 → 새 보안공지 번호를 번호 파일에 더함
  node --env-file=<.env 파일> scripts/import/bulletins-mail.mjs [--apply] [--dir <폴더>] [--no-db]
  --apply 가 없으면 미리보기만 합니다.`;

const args = process.argv.slice(2);
const has = (k) => args.includes(k);
const val = (k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
if (has("--help") || has("-h")) {
  console.log(HELP);
  process.exit(0);
}
const known = new Set(["--apply", "--dir", "--no-db"]);
const unknown = args.filter((a, i) => a.startsWith("--") && !known.has(a) && args[i - 1] !== "--dir");
if (unknown.length || (has("--dir") && (!val("--dir") || val("--dir").startsWith("--")))) {
  console.error(`${unknown.length ? `모르는 옵션: ${unknown.join(" ")}` : "--dir 뒤에 폴더를 적어 주세요."}\n${HELP}`);
  process.exit(2);
}
const apply = has("--apply");
const noDb = has("--no-db");
const base = val("--dir") ?? ".import/bulletins";
const inbox = join(base, "mail", "inbox");
const doneFile = join(base, "mail", "처리기록.txt");
const reportFile = join(base, "mail", "분류기록.md");
const listFile = join(base, "추가번호.txt");

/** 한국 날짜 YYYY-MM-DD (기록 제목용) */
const kstDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d);

/** 줄마다 하나씩 적힌 파일을 Set 으로 (없으면 빈 Set). '#' 줄과 빈 줄은 뺀다. */
function readLines(path) {
  if (!existsSync(path)) return new Set();
  return new Set(
    readFileSync(path, "utf8").replace(/^﻿/, "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")),
  );
}

async function main() {
  // 1. 아직 처리하지 않은 메일
  const done = readLines(doneFile);
  const files = existsSync(inbox) ? readdirSync(inbox).filter((f) => /\.(json|html)$/i.test(f)).sort() : [];
  const mails = [];
  const ids = new Set(); // 같은 메일이 .json·.html 로 두 번 저장돼도 한 번만
  for (const f of files) {
    let m;
    try {
      m = parseSavedMail(f, readFileSync(join(inbox, f), "utf8"));
    } catch (e) {
      // 한 통이 깨져도 나머지는 처리한다. 깨진 파일은 다음에도 다시 알린다(처리기록에 안 넣음)
      console.warn(`경고: 메일 파일을 읽지 못했습니다(${f}): ${e.message}`);
      continue;
    }
    if (!done.has(m.id) && !ids.has(m.id)) mails.push(m);
    ids.add(m.id);
  }
  console.log(`${apply ? "[적용]" : "[미리보기]"} 메일 폴더 ${inbox}: 전체 ${files.length}통, 새로 볼 메일 ${mails.length}통`);

  // 2. 이미 아는 공지 번호와 APAR (DB + 번호 파일)
  const knownNodes = new Set(parseDocNoList(existsSync(listFile) ? readFileSync(listFile, "utf8") : ""));
  const aparToDoc = new Map();
  let db = null;
  if (!noDb) {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
      throw new Error("DB 접속 정보가 없습니다. node --env-file=.env.local … 처럼 환경 파일을 주고 실행해 주세요 (DB 없이 보려면 --no-db).");
    }
    db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
    const { data, error } = await db.from("security_bulletins").select("doc_no, apars");
    // 조회 실패를 "공지가 하나도 없음"으로 잘못 알면 아는 공지를 모두 새 공지로 다시 넣게 되므로 멈춘다
    if (error) throw new Error(`DB 조회 실패: ${error.message}`);
    for (const b of data) {
      knownNodes.add(b.doc_no);
      for (const a of b.apars ?? []) aparToDoc.set(String(a).toUpperCase(), b.doc_no);
    }
  }

  // 3. 분류
  const r = classifyMails(mails, knownNodes, aparToDoc);
  const md = reportMarkdown(r, kstDay(), mails.length);
  console.log(md.trimEnd());
  if (!apply) return console.log("실제로 쓰려면 --apply 를 붙이세요.");

  // 4. 쓰기: 번호 파일 → 처리기록 → 분류기록 → DB 수집 기록 (번호 파일을 먼저 써야, 중간에 멈춰도 메일을 다시 보면서 같은 결과가 나온다)
  mkdirSync(join(base, "mail"), { recursive: true });
  if (r.newBulletins.length) {
    const head = existsSync(listFile) ? "" : "# 메일로만 온 IBM 공지 번호 (CSAF 목록에 없는 것). 한 줄에 번호나 공지 주소 하나, # 뒤는 설명.\n";
    const lines = r.newBulletins.map((b) => `${b.node}  # ${kstDay(new Date(b.received))} 메일 자동: ${b.title.replace(/^Security Bulletin:\s*/i, "").slice(0, 120)}`);
    // 기존 파일이 줄바꿈 없이 끝났으면 한 줄 띄워서 붙인다
    const prev = existsSync(listFile) ? readFileSync(listFile, "utf8") : "";
    appendFileSync(listFile, head + (prev && !prev.endsWith("\n") ? "\n" : "") + lines.join("\n") + "\n", "utf8");
  }
  if (mails.length) appendFileSync(doneFile, mails.map((m) => `${m.id}\n`).join(""), "utf8");
  if (mails.length) appendFileSync(reportFile, md + "\n", "utf8");
  if (db && mails.length) {
    const summary = `메일 ${mails.length}통: 새 보안공지 ${r.newBulletins.length}건, 이미 있는 공지 ${r.knownBulletins.length}건, iFix ${r.ifixes.length}건, 그 밖 ${r.info.length}건`;
    const { error } = await db.from("security_collect_runs").insert({ source: "mail", ok: true, new_count: r.newBulletins.length, summary });
    // 기록 한 줄이 실패해도 분류 결과(번호 파일)는 이미 남았으므로 경고만 한다
    if (error) console.warn(`경고: 수집 기록을 DB 에 남기지 못했습니다: ${error.message}`);
  }
  console.log(`적용 끝: 번호 파일에 ${r.newBulletins.length}건 더함, 처리한 메일 ${mails.length}통`);
}

try {
  await main();
} catch (e) {
  console.error(`실패: ${e.message}`);
  process.exitCode = 1;
}
