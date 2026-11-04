// 로컬 Supabase 전용 테스트 계정. 운영에는 만들지 않는다.
// seed-local.mjs(가짜 데이터)와 pull-prod.mjs(운영 데이터 복사) 둘 다 쓴다.
export const TEST_PASSWORD = "local-test-1234";

export const TEST_ACCOUNTS = [
  { email: "test-admin@unipoint.co.kr", name: "테스트관리자", role: "admin" },
  { email: "test-eng1@unipoint.co.kr", name: "테스트엔지니어1", role: "engineer" },
  { email: "test-eng2@unipoint.co.kr", name: "테스트엔지니어2", role: "engineer" },
  { email: "test-sales@unipoint.co.kr", name: "테스트영업", role: "sales" },
];

// .env.development.local의 URL이 로컬 주소인지 확인한다. 운영 DB에 실수로 쓰지 않기 위해.
export function assertLocalSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    // 아래에서 처리
  }
  // taems.localhost 등 *.localhost는 내부 서버 구성을 이 PC에서 시험할 때 쓰는 주소
  if (!["127.0.0.1", "localhost"].includes(host) && !host.endsWith(".localhost")) {
    console.error(`로컬 Supabase가 아닙니다(${url || "URL 없음"}). .env.development.local을 확인하세요.`);
    process.exit(1);
  }
  if (!process.env.SUPABASE_SECRET_KEY) {
    console.error(".env.development.local에 SUPABASE_SECRET_KEY가 필요합니다.");
    process.exit(1);
  }
  return { url, key: process.env.SUPABASE_SECRET_KEY };
}
