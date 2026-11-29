// 화면 시험용 테스트 관리자 계정을 로컬(노트북 내부) DB에 만들거나 지운다.
//
// 왜 필요한가
//   노트북 내부 구성에는 운영에서 복사한 실제 계정만 있다. 화면을 시험할 때 실제 계정의 비밀번호로
//   로그인하지 않기 위해(CLAUDE.md 규칙), 시험하는 동안에만 쓰는 계정을 만들고 끝나면 지운다.
//
// 사용법 (저장소 폴더에서)
//   node --env-file=.env.development.local scripts/test-account.mjs add      만들기 (이미 있으면 그대로 둠)
//   node --env-file=.env.development.local scripts/test-account.mjs remove   지우기
//
// 전제: .env.development.local 이 로컬 주소(127.0.0.1, localhost, *.localhost)를 가리켜야 한다.
//       운영 주소면 아무것도 하지 않고 멈춘다 (assertLocalSupabase).
// 계정: scripts/local-test-accounts.mjs 의 관리자(test-admin@…)와 TEST_PASSWORD. 비밀번호는 화면에 찍지 않는다.
// 주의: remove 는 그 계정이 쓴 지식베이스 글·댓글의 작성자 칸을 비운다(글은 남는다). 시험 글은 먼저 화면에서 지운다.

import { createClient } from "@supabase/supabase-js";
import { TEST_ACCOUNTS, TEST_PASSWORD, assertLocalSupabase } from "./local-test-accounts.mjs";

const mode = process.argv[2];
if (!["add", "remove"].includes(mode)) {
  console.error("사용법: node --env-file=.env.development.local scripts/test-account.mjs add|remove");
  process.exit(2);
}

const { url, key } = assertLocalSupabase(); // 로컬이 아니면 여기서 끝난다
const db = createClient(url, key, { auth: { persistSession: false } });
const admin = TEST_ACCOUNTS.find((a) => a.role === "admin");

// 이미 있는지는 프로필 표에서 본다 (계정을 만들면 트리거가 프로필을 함께 만든다)
const { data: existing, error: findError } = await db.from("profiles").select("id").eq("email", admin.email).maybeSingle();
if (findError) {
  console.error(`계정 조회 실패: ${findError.message}\n로컬 DB가 켜져 있는지 확인하세요 (bash deploy/taems.sh ps).`);
  process.exit(1);
}

if (mode === "add") {
  if (existing) {
    console.log(`이미 있습니다: ${admin.email}`);
  } else {
    const { error } = await db.auth.admin.createUser({
      email: admin.email,
      password: TEST_PASSWORD,
      email_confirm: true, // 확인 메일 없이 바로 로그인할 수 있게
      user_metadata: { name: admin.name },
      app_metadata: { role: admin.role },
    });
    if (error) {
      console.error(`만들기 실패: ${error.message}`);
      process.exit(1);
    }
    console.log(`만들었습니다: ${admin.email} (비밀번호는 scripts/local-test-accounts.mjs 의 TEST_PASSWORD)`);
  }
  console.log("시험이 끝나면 remove 로 지워 주세요.");
} else {
  if (!existing) {
    console.log(`없습니다(지울 것 없음): ${admin.email}`);
  } else {
    const { error } = await db.auth.admin.deleteUser(existing.id);
    if (error) {
      console.error(`지우기 실패: ${error.message}`);
      process.exit(1);
    }
    // 다시 읽어 정말 없어졌는지 확인한다
    const { data: still } = await db.from("profiles").select("id").eq("email", admin.email).maybeSingle();
    console.log(still ? `계정은 지웠지만 프로필이 남아 있습니다: ${admin.email} (관리자 화면에서 확인)` : `지웠습니다: ${admin.email}`);
  }
}
