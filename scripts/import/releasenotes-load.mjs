// 제품 릴리즈 노트(JSON)를 지식베이스의 릴리즈 노트 표에 넣는다.
//
// 사용법 (저장소 폴더에서)
//   node --env-file=.env.local scripts/import/releasenotes-load.mjs <JSON 파일>            미리보기 (DB를 읽기만)
//   node --env-file=.env.local scripts/import/releasenotes-load.mjs <JSON 파일> --apply    적재
//   (노트북 내부 구성에 넣을 때는 --env-file=.env.development.local)
//
// JSON 파일: 클라우드 플랫폼부가 만든 jennifer-releasenotes 묶음의 out/jennifer_releasenotes.json (schema_version 1.0).
//   형식 설명은 그 묶음의 README_ClaudeCode_인계.md 3절.
// 실행 계정: 이 PC 의 일반 사용자. DB 접속은 .env 파일의 SUPABASE_SECRET_KEY(service_role) 로 한다 — 비밀값은 화면에 찍지 않는다.
//
// 하는 일
//   1. 파일을 읽어 형식을 검사한다 (src/lib/release-notes.ts 의 validateReleaseFile). 틀리면 이유를 보여 주고 멈춘다.
//   2. DB 에 이미 있는 버전과 비교해 "새로 넣을 것 / 바뀔 것"을 보여 준다 (미리보기).
//   3. --apply 면 DB 함수 load_release_notes 를 한 번 부른다. 함수 하나가 한 트랜잭션이라 실패하면 아무것도 바뀌지 않는다.
//   4. 다시 읽어 버전 수·항목 수가 파일과 같은지 확인한다.
// 같은 파일을 여러 번 넣어도 중복되지 않는다 (제조사·제품·버전이 같으면 덮어쓴다).

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { validateReleaseFile } from "../../src/lib/release-notes.ts";

const VENDOR = "JENNIFER";
const args = process.argv.slice(2);
const apply = args.includes("--apply");
const file = args.find((a) => a.endsWith(".json"));

if (!file) {
  console.error("사용법: node --env-file=.env.local scripts/import/releasenotes-load.mjs <JSON 파일> [--apply]");
  console.error("  예: ... releasenotes-load.mjs C:/work/jennifer-releasenotes/out/jennifer_releasenotes.json");
  process.exit(2);
}
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
  console.error("DB 접속 정보가 없습니다. --env-file=.env.local (운영) 또는 .env.development.local (노트북) 을 붙여 실행하세요.");
  process.exit(2);
}

// 1. 파일 읽기·검사
let data;
try {
  data = JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")); // 파일 맨 앞의 BOM 이 있어도 읽히게
} catch (e) {
  console.error(`파일을 읽지 못했습니다: ${file}\n  ${e.message}`);
  process.exit(1);
}
const check = validateReleaseFile(data);
console.log(`파일: ${file}`);
console.log(`  버전 ${check.releases}개, 변경 항목 ${check.items}건`);
if (!check.ok) {
  console.error("형식 오류로 멈춥니다 (DB 는 건드리지 않았습니다):");
  for (const e of check.errors) console.error(`  - ${e}`);
  process.exit(1);
}

// 2~4 단계. DB 에 접속한 뒤에는 process.exit() 로 바로 끝내지 않고 결과 코드를 돌려준다.
// (Windows 의 Node 24 는 네트워크 연결이 닫히는 도중에 강제 종료하면 "Assertion failed … async.c" 로 비정상 종료한다.
//  process.exitCode 에 넣어 두면 Node 가 연결을 정리한 뒤 그 코드로 끝난다.)
async function main() {
  // 2. 미리보기: DB 에 이미 있는 버전과 비교
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host;
  console.log(`대상 DB: ${host}`);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const { data: existing, error: readError } = await db.from("release_notes").select("product, version").eq("vendor", VENDOR);
  if (readError) {
    console.error(`DB 조회 실패: ${readError.message}`);
    console.error("릴리즈 노트 표가 없다면 마이그레이션(20261130000000_release_notes.sql)을 먼저 적용하세요.");
    return 1;
  }
  const have = new Set(existing.map((r) => `${r.product}-${r.version}`));
  const fresh = data.releases.filter((r) => !have.has(`${r.product}-${r.version}`));
  console.log(`  새로 넣을 버전 ${fresh.length}개, 덮어쓸 버전 ${data.releases.length - fresh.length}개`);
  for (const r of fresh.slice(0, 10)) console.log(`    + ${r.product_label} ${r.version} (${r.release_date})`);
  if (fresh.length > 10) console.log(`    … 외 ${fresh.length - 10}개`);

  if (!apply) {
    console.log("미리보기만 했습니다. 실제로 넣으려면 끝에 --apply 를 붙이세요.");
    return 0;
  }

  // 3. 적재 (한 번의 함수 호출 = 한 트랜잭션)
  const { data: result, error } = await db.rpc("load_release_notes", { p_vendor: VENDOR, p_releases: data.releases });
  if (error) {
    console.error(`적재 실패 (DB 는 바뀌지 않았습니다): ${error.message}`);
    return 1;
  }
  const r = result[0];
  console.log(`적재 완료: 새 버전 ${r.inserted}개, 덮어쓴 버전 ${r.updated}개, 항목 ${r.items}건`);

  // 4. 다시 읽어 확인
  const { count: releaseCount } = await db.from("release_notes").select("id", { count: "exact", head: true }).eq("vendor", VENDOR);
  const { count: itemCount } = await db.from("release_note_items").select("id, release:release_notes!inner(vendor)", { count: "exact", head: true }).eq("release.vendor", VENDOR);
  const okCounts = releaseCount >= check.releases && r.items === check.items;
  console.log(`확인: DB 의 ${VENDOR} 버전 ${releaseCount}개, 항목 ${itemCount}건 → ${okCounts ? "파일과 맞습니다" : "파일과 다릅니다. 확인이 필요합니다"}`);
  return okCounts ? 0 : 1;
}

process.exitCode = await main();
