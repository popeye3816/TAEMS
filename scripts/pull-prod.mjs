// 운영 DB 데이터를 로컬 Supabase로 복사한다. 로컬 데이터는 모두 지워지고 운영과 같아진다.
// 사용법: npm run db:pull-prod             (운영에서 덤프 → 로컬에 넣기. DB 비밀번호를 물을 수 있음)
//         npm run db:pull-prod -- --from backups/prod-sync/<파일>.sql   (이미 받은 덤프로 다시 넣기)
//
// - 계정(auth)도 ID·비밀번호 해시 그대로 복사되므로, 로컬에서도 운영과 같은 비밀번호로 로그인된다.
// - 접속정보·IP는 운영 키로 암호화돼 있으므로 .env.development.local의 ENCRYPTION_KEY를 운영 키로 맞춘다.
// - 로컬 전용 테스트 관리자(test-admin)를 추가한다. 운영에는 만들지 않는다.
// - 덤프 파일에는 고객 정보가 들어 있다. backups/(git 제외)에만 둔다.
// - 가짜 데이터로 돌아가려면 npm run db:reset
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { createClient } from "@supabase/supabase-js";
import { TEST_ACCOUNTS, TEST_PASSWORD, assertLocalSupabase } from "./local-test-accounts.mjs";

const args = process.argv.slice(2);
const fromIdx = args.indexOf("--from");
const fromFile = fromIdx >= 0 ? args[fromIdx + 1] : null;
const yes = args.includes("--yes");

const { url, key } = assertLocalSupabase();
const projectId = /^project_id\s*=\s*"([^"]+)"/m.exec(readFileSync("supabase/config.toml", "utf8"))?.[1];
const container = `supabase_db_${projectId}`;

function sh(cmd, argv, opts = {}) {
  const r = spawnSync(cmd, argv, { shell: process.platform === "win32", encoding: "utf8", ...opts });
  if (r.status !== 0) {
    console.error(`\n실패: ${cmd} ${argv.join(" ")}\n${r.stderr ?? ""}`);
    process.exit(r.status ?? 1);
  }
  return r.stdout ?? "";
}

// 1. 로컬 DB가 켜져 있는지
const running = spawnSync("docker", ["ps", "--filter", `name=^${container}$`, "--format", "{{.Names}}"], { encoding: "utf8" });
if (!running.stdout?.includes(container)) {
  console.error(`로컬 DB(${container})가 꺼져 있습니다. 먼저 npm run db:start`);
  process.exit(1);
}

// 2. 운영 데이터 덤프 (내부 이력 표는 CLI가 알아서 뺀다)
let dumpFile = fromFile;
if (!dumpFile) {
  const stamp = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date()).replace(" ", "-").replace(":", "");
  mkdirSync(join("backups", "prod-sync"), { recursive: true });
  dumpFile = join("backups", "prod-sync", `${stamp}.sql`);
  console.log("운영 DB에서 데이터를 받습니다 (supabase link로 연결된 프로젝트)...");
  sh("npx", ["supabase", "db", "dump", "--linked", "--data-only", "--use-copy", "--schema", "public,auth,storage", "-f", dumpFile], {
    stdio: "inherit",
  });
}
if (!existsSync(dumpFile)) {
  console.error(`덤프 파일이 없습니다: ${dumpFile}`);
  process.exit(1);
}
console.log(`덤프: ${dumpFile}`);

// 3. 확인
if (!yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question("로컬 DB의 데이터를 모두 지우고 이 덤프로 바꿉니다. 계속할까요? (y/N) ");
  rl.close();
  if (answer.trim().toLowerCase() !== "y") {
    console.log("중단했습니다.");
    process.exit(1);
  }
}

// 4. 로컬에 넣기: 트리거·외래키 검사를 끄고(replica) 기존 데이터를 비운 뒤 한 트랜잭션으로 복원
const header = `
set session_replication_role = replica;
do $$
declare r record;
begin
  for r in select schemaname, tablename from pg_tables
            where schemaname in ('public', 'auth', 'storage')
              and tablename not in ('schema_migrations', 'migrations')
  loop
    execute format('truncate table %I.%I cascade', r.schemaname, r.tablename);
  end loop;
end $$;
`;
const restore = spawnSync(
  "docker",
  ["exec", "-i", container, "psql", "-U", "supabase_admin", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-q", "-1"],
  { input: header + readFileSync(dumpFile, "utf8"), encoding: "utf8", maxBuffer: 200 * 1024 * 1024 },
);
if (restore.status !== 0) {
  console.error(`\n복원 실패 (로컬 DB는 바뀌지 않음):\n${restore.stderr}`);
  console.error("운영과 로컬의 Supabase 버전 차이로 auth/storage 열이 다를 수 있습니다. npx supabase update 후 npm run db:start를 다시 해 보세요.");
  process.exit(1);
}

// 5. 운영 데이터를 받았으면 암호화 키를 운영 키로 맞춘다 (값은 화면에 찍지 않음)
if (!fromFile) {
  const prodKey = /^ENCRYPTION_KEY=(.*)$/m.exec(readFileSync(".env.local", "utf8"))?.[1]?.trim();
  const devEnv = readFileSync(".env.development.local", "utf8");
  if (prodKey && !devEnv.includes(`ENCRYPTION_KEY=${prodKey}`)) {
    writeFileSync(".env.development.local", devEnv.replace(/^ENCRYPTION_KEY=.*$/m, `ENCRYPTION_KEY=${prodKey}`));
    console.log(".env.development.local의 ENCRYPTION_KEY를 운영 키로 바꿨습니다 (개발 서버 재시작 필요).");
  }
}

// 6. 로컬 전용 테스트 관리자 추가
const db = createClient(url, key, { auth: { persistSession: false } });
const admin = TEST_ACCOUNTS.find((a) => a.role === "admin");
const { data: existing } = await db.from("profiles").select("id").eq("email", admin.email).maybeSingle();
if (!existing) {
  const { error } = await db.auth.admin.createUser({
    email: admin.email,
    password: TEST_PASSWORD,
    email_confirm: true,
    user_metadata: { name: admin.name },
    app_metadata: { role: admin.role },
  });
  if (error) console.error(`테스트 관리자 생성 실패: ${error.message}`);
}

// 7. 건수
const tables = ["profiles", "staff", "customers", "customer_contacts", "customer_systems", "contracts",
  "engineer_assignments", "inspection_plans", "inspections", "inspection_reports", "issues", "kb_articles"];
const counts = [];
for (const t of tables) {
  const { count } = await db.from(t).select("*", { count: "exact", head: true });
  counts.push(`${t} ${count}`);
}
console.log(`\n완료. 로컬 DB 건수: ${counts.join(", ")}`);
console.log(`로그인: 운영 계정(운영과 같은 비밀번호) 또는 ${admin.email}`);
const files = Number(
  spawnSync("docker", ["exec", container, "psql", "-U", "postgres", "-tAc", "select count(*) from storage.objects"], {
    encoding: "utf8",
  }).stdout?.trim() || 0,
);
if (files) console.log(`참고: 파일 ${files}개는 목록만 복사됐고 실제 파일은 로컬에 없습니다(다운로드하면 오류).`);
