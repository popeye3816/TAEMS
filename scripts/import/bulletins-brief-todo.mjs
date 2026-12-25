// 한글 정리를 아직 쓰지 않은 IBM 알림 문서를 뽑아, 정리에 필요한 IBM 원문 글자와 함께 보여 준다 (2026-12-25)
//
// 왜 필요한가
//   보안공지 화면의 알림을 누르면 "어떤 내용인지·왜 올렸는지"를 한글로 먼저 보여 준다. 그 글은 메일 저장 예약 작업(Claude)이
//   IBM 문서를 읽고 .import/bulletins/mail/brief/<이름>.json 에 쓴다. 이 스크립트는 그 작업이 읽을 자료를 모아 준다.
//   읽기만 한다 — 파일도 DB 도 바꾸지 않는다.
//
// 사용법 (저장소 폴더에서)
//   node scripts/import/bulletins-brief-todo.mjs               정리 없는 문서 목록 + 원문 글자
//   node scripts/import/bulletins-brief-todo.mjs --list        목록만 (인터넷을 쓰지 않음)
//   ... --dir <폴더>     메일 폴더 (기본 .import/bulletins)
//   ... --max <글자 수>  문서 하나에서 보여 줄 글자 수 (기본 6000)
//
// 원문을 읽을 수 있는 곳과 없는 곳
//   지원 문서(support/pages/node)  → 로그인 없이 읽힌다. 다만 일부는 "Log in to view more" 로 본문이 가려진다.
//   알려진 문제(mysupport/s/defect) → 화면이 스크립트로 그려져 여기서는 못 읽는다. 브라우저로 열어 읽는다.
//   Fix Central                    → 로그인이 필요하다. 메일 글자만으로 정리하고 basis 를 "mail" 로 적는다.
//
// 실행 계정: 이 PC 의 일반 사용자. ibm.com 에 나갈 수 있어야 한다(--list 는 필요 없음).
// 종료 코드: 0 정상(정리할 것이 없어도), 1 실패, 2 사용법 오류.
// 시험: node --test scripts/tests/bulletins-mail.test.mjs

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { htmlToText } from "../../src/lib/security-bulletins.ts";
import { ibmDocBody, parseBriefFile, parseNotificationMail, parseSavedMail } from "../../src/lib/security-mail.ts";

const HELP = `한글 정리를 아직 쓰지 않은 IBM 알림 문서 보기 (읽기만 함)
  node scripts/import/bulletins-brief-todo.mjs [--list] [--dir <폴더>] [--max <글자 수>]`;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TAEMS-bulletin-collector"; // 수집 스크립트와 같은 이름. 개인 정보는 넣지 않는다

const args = process.argv.slice(2);
const opt = { list: false, dir: ".import/bulletins", max: 6000 };
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--help" || args[i] === "-h") {
    console.log(HELP);
    process.exit(0);
  } else if (args[i] === "--list") opt.list = true;
  else if (args[i] === "--dir" && args[i + 1] && !args[i + 1].startsWith("--")) opt.dir = args[++i];
  else if (args[i] === "--max" && /^\d+$/.test(args[i + 1] ?? "")) opt.max = Number(args[++i]);
  else {
    console.error(`옵션을 확인해 주세요: ${args[i]}\n${HELP}`);
    process.exit(2);
  }
}

/** 폴더 안의 파일을 이름 순으로 [이름, 내용] 목록으로. 폴더가 없으면 빈 목록 */
function readAll(dir, pattern) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => pattern.test(f)).sort().map((f) => [f, readFileSync(join(dir, f), "utf8")]);
}

/** 문서 하나의 원문 글자. 읽을 수 없으면 왜 못 읽는지를 돌려준다 (한 건이 실패해도 나머지는 계속) */
async function bodyOf(url) {
  if (!/\/support\/pages\/node\//.test(url)) {
    return url.includes("/defect/") ? "(브라우저로 열어 읽어 주세요 — 화면이 스크립트로 그려집니다)" : "(로그인이 필요해 읽을 수 없습니다 — 메일 글자만으로 정리하고 basis 는 mail)";
  }
  try {
    const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) return `(원문을 받지 못했습니다: HTTP ${res.status})`;
    const body = ibmDocBody(htmlToText(await res.text()));
    return body.length > opt.max ? `${body.slice(0, opt.max)}\n…(${body.length - opt.max}자 더 있음, --max 로 늘리기)` : body;
  } catch (e) {
    return `(원문을 받지 못했습니다: ${e.message})`;
  }
}

try {
  const done = new Set();
  for (const [f, text] of readAll(join(opt.dir, "mail", "brief"), /\.json$/i)) {
    try {
      for (const [url] of parseBriefFile(text).items) done.add(url);
    } catch (e) {
      console.warn(`경고: 정리 파일을 읽지 못했습니다(${f}): ${e.message}`);
    }
  }
  const todo = new Map(); // 주소 → 문서 (같은 문서가 여러 메일에 있으면 한 번)
  for (const [f, text] of readAll(join(opt.dir, "mail", "inbox"), /\.(json|html)$/i)) {
    try {
      const mail = parseSavedMail(f, text);
      for (const it of parseNotificationMail(mail.html)) if (!done.has(it.url) && !todo.has(it.url)) todo.set(it.url, { ...it, file: f });
    } catch (e) {
      console.warn(`경고: 메일 파일을 읽지 못했습니다(${f}): ${e.message}`);
    }
  }
  console.log(`한글 정리가 없는 문서 ${todo.size}건 (정리 있는 주소 ${done.size}개)`);
  const items = [...todo.values()];
  const bodies = opt.list ? [] : await Promise.all(items.map((it) => bodyOf(it.url)));
  items.forEach((it, i) => {
    console.log(`\n=== ${i + 1}. ${it.label}\n주소: ${it.url}\n메일 파일: ${it.file}\n메일 설명: ${it.abstract || "(없음)"}`);
    if (!opt.list) console.log(`--- 원문\n${bodies[i]}`);
  });
} catch (e) {
  console.error(`실패: ${e.message}`);
  process.exitCode = 1;
}
