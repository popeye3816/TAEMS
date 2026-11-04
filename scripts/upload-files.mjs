// 백업한 파일(backups/<날짜>/files/<버킷>/<경로>)을 Supabase Storage에 같은 경로로 올린다.
// 클라우드 → 내부 서버 이전 때 deploy/taems.sh import가 앱 컨테이너 안에서 부른다.
// 사용법: node scripts/upload-files.mjs <files 폴더>
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { createClient } from "@supabase/supabase-js";

const root = process.argv[2];
if (!root) {
  console.error("사용법: node scripts/upload-files.mjs <files 폴더>");
  process.exit(1);
}

const TYPES = {
  ".pdf": "application/pdf", ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".hwp": "application/x-hwp", ".hwpx": "application/x-hwp", ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".jpg": "image/jpeg", ".jpeg": "image/jpeg",
  ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".zip": "application/zip", ".txt": "text/plain", ".log": "text/plain",
};

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false },
});

let ok = 0;
let failed = 0;
for (const bucket of readdirSync(root)) {
  const base = join(root, bucket);
  if (!statSync(base).isDirectory()) continue;
  for (const file of walk(base)) {
    const path = relative(base, file).split(sep).join("/");
    const { error } = await db.storage.from(bucket).upload(path, readFileSync(file), {
      contentType: TYPES[extname(file).toLowerCase()] ?? "application/octet-stream",
      upsert: true,
    });
    if (error) {
      failed++;
      console.error(`실패 ${bucket}/${path}: ${error.message}`);
    } else ok++;
  }
}
console.log(`파일 올리기: 성공 ${ok}, 실패 ${failed}`);
if (failed) process.exit(1);
