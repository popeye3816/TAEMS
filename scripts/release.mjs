// 운영 반영: 로컬에서 확인이 끝난 main을 운영에 올린다.
// 순서: 브랜치·작업 트리 확인 → typecheck·lint·build → 운영 DB 마이그레이션(미리보기 후 확인) → git push(Vercel 자동 배포)
// 사용법: npm run release            (단계마다 확인을 묻는다)
//         npm run release -- --yes   (묻지 않고 진행)
// DB를 먼저 바꾸고 코드를 올리므로, 마이그레이션은 이전 코드에서도 동작하게(컬럼 추가 위주로) 쓴다.
import { execSync, spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const yes = process.argv.includes("--yes");

function run(cmd, { capture = false } = {}) {
  console.log(`\n$ ${cmd}`);
  const r = spawnSync(cmd, { shell: true, stdio: capture ? ["inherit", "pipe", "pipe"] : "inherit", encoding: "utf8" });
  if (capture) process.stdout.write((r.stdout ?? "") + (r.stderr ?? ""));
  if (r.status !== 0) {
    console.error(`\n실패: ${cmd}`);
    process.exit(r.status ?? 1);
  }
  return capture ? (r.stdout ?? "") + (r.stderr ?? "") : "";
}

async function confirm(question) {
  if (yes) return true;
  if (!process.stdin.isTTY) {
    console.error("확인이 필요한 단계입니다. 터미널에서 직접 실행하거나 --yes를 붙이세요.");
    process.exit(1);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`${question} (y/N) `);
  rl.close();
  return answer.trim().toLowerCase() === "y";
}

const git = (args) => execSync(`git ${args}`, { encoding: "utf8" }).trim();

// 1. main, 커밋 안 된 변경 없음, origin보다 뒤처지지 않음
const branch = git("rev-parse --abbrev-ref HEAD");
if (branch !== "main") {
  console.error(`main 브랜치에서만 운영 반영합니다(지금: ${branch}).`);
  process.exit(1);
}
const dirty = git("status --porcelain --untracked-files=no");
if (dirty) {
  console.error(`커밋하지 않은 변경이 있습니다:\n${dirty}`);
  process.exit(1);
}
run("git fetch origin main");
const behind = git("rev-list --count HEAD..origin/main");
if (behind !== "0") {
  console.error(`origin/main보다 ${behind}개 커밋 뒤처져 있습니다. git pull 후 다시 실행하세요.`);
  process.exit(1);
}
const ahead = git("rev-list --count origin/main..HEAD");
console.log(`\n올릴 커밋 ${ahead}개:`);
if (ahead !== "0") console.log(git("log --oneline origin/main..HEAD"));

// 2. 코드 검사
run("npm run typecheck");
run("npm run lint");
run("npm run build");

// 3. 운영 DB 마이그레이션 (supabase link로 연결된 운영 프로젝트)
const preview = run("npx supabase db push --dry-run", { capture: true });
if (/up to date/i.test(preview)) {
  console.log("\n운영 DB: 반영할 마이그레이션 없음");
} else if (await confirm("\n위 마이그레이션을 운영 DB에 반영할까요?")) {
  run("npx supabase db push");
} else {
  console.log("중단했습니다. 아무것도 바뀌지 않았습니다.");
  process.exit(1);
}

// 4. 코드 push → Vercel 운영 배포
if (ahead === "0") {
  console.log("\n올릴 커밋이 없습니다. 끝.");
  process.exit(0);
}
if (!(await confirm(`\nmain을 push해서 운영(https://taems.vercel.app)에 배포할까요?`))) {
  console.log("push하지 않았습니다. (DB 마이그레이션은 이미 반영됨)");
  process.exit(1);
}
run("git push origin main");
console.log("\n완료. Vercel 배포 상태: npx vercel ls (또는 대시보드)");
