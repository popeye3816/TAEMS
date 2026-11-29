// 로컬 Supabase에 예제 데이터와 테스트 계정을 넣는다. 실제 고객 정보는 쓰지 않는다(모두 가짜).
// 사용법: npm run db:seed   (보통 npm run db:reset 이 마이그레이션 적용 후 자동으로 실행)
// 운영 DB에 실수로 넣지 않도록 URL이 로컬 주소가 아니면 멈춘다.
import { createCipheriv, randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { TEST_ACCOUNTS as ACCOUNTS, TEST_PASSWORD, assertLocalSupabase } from "./local-test-accounts.mjs";

const { url, key } = assertLocalSupabase();

// 접속정보 암호화 (src/lib/crypto.ts와 같은 형식)
const ENC_KEY = Buffer.from(process.env.ENCRYPTION_KEY ?? "", "base64");
if (ENC_KEY.length !== 32) throw new Error("ENCRYPTION_KEY(32바이트 base64)가 필요합니다.");
function encrypt(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), enc.toString("base64")].join(":");
}

const db = createClient(url, key, { auth: { persistSession: false } });

async function insert(table, rows) {
  // 행마다 열이 달라도 빠진 열은 DB 기본값을 쓰게 한다
  const { data, error } = await db.from(table).insert(rows, { defaultToNull: false }).select();
  if (error) throw new Error(`${table}: ${error.message}`);
  return data;
}

// 이미 넣었으면 다시 넣지 않는다 (처음부터 다시: npm run db:reset)
const { count } = await db.from("customers").select("id", { count: "exact", head: true });
if (count) {
  console.log(`이미 데이터가 있습니다(고객사 ${count}곳). 처음부터 다시 넣으려면 npm run db:reset`);
  process.exit(0);
}

// ── 직원 명단 → 계정 (계정이 생기면 트리거가 같은 이메일의 직원과 연결) ──
const staff = await insert("staff", [
  { name: "테스트엔지니어1", kind: "engineer", department: "기술지원팀", email: "test-eng1@unipoint.co.kr" },
  { name: "테스트엔지니어2", kind: "engineer", department: "기술지원팀", email: "test-eng2@unipoint.co.kr" },
  { name: "계정없는엔지니어", kind: "engineer", department: "기술지원팀" },
  { name: "테스트영업", kind: "sales", department: "영업1팀", email: "test-sales@unipoint.co.kr" },
  { name: "계정없는영업", kind: "sales", department: "영업2팀" },
]);
const S = Object.fromEntries(staff.map((s) => [s.name, s.id]));

const users = {};
for (const a of ACCOUNTS) {
  const { data, error } = await db.auth.admin.createUser({
    email: a.email,
    password: TEST_PASSWORD,
    email_confirm: true,
    user_metadata: { name: a.name },
    app_metadata: { role: a.role },
  });
  if (error) throw new Error(`계정 ${a.email}: ${error.message}`);
  users[a.role === "engineer" ? a.name : a.role] = data.user.id;
}

// ── 고객사 ──────────────────────────────────────────────────────────
const customers = await insert("customers", [
  {
    name: "예시대학교", group_name: "교육", business_unit: "영업1팀", sales_rep_id: S["테스트영업"],
    importance: "상", service_difficulty: "중", support_level: "1차", remote_access: "가능",
    products: ["WAS", "Jennifer"], product_versions: "WAS 9.0.5 / Jennifer 5.6",
    inspection_cycle_note: "매월", address: "서울시 가상구 예시로 1",
    visit_procedure: "정문 안내실에서 방문증 발급", site_notes: "학사 시스템 개강 시즌(3·9월) 부하 주의",
  },
  {
    name: "샘플은행", group_name: "금융", business_unit: "영업1팀", sales_rep_id: S["테스트영업"],
    importance: "상", service_difficulty: "상", support_level: "1차", remote_access: "불가",
    products: ["WAS", "IHS"], product_versions: "WAS 8.5.5 ND / IHS 8.5",
    inspection_cycle_note: "분기 (1,4,7,10월)", visit_procedure: "사전 출입 신청 필수(3일 전)",
  },
  {
    name: "데모병원", group_name: "의료", business_unit: "영업2팀", sales_rep_id: S["계정없는영업"],
    importance: "중", service_difficulty: "중", support_level: "2차", remote_access: "부분",
    products: ["Jennifer"], product_versions: "Jennifer 5.6", inspection_cycle_note: "반기 (상·하반기)",
  },
  {
    name: "가상공사", group_name: "공공", business_unit: "영업2팀", sales_rep_id: S["계정없는영업"],
    importance: "중", service_difficulty: "하", support_level: "1차", remote_access: "가능",
    products: ["WAS", "Liberty"], product_versions: "WAS 9.0 / Liberty 23",
    inspection_cycle_note: "격월",
  },
  {
    name: "모의도서관", group_name: "공공", business_unit: "영업1팀", sales_rep_id: S["테스트영업"],
    importance: "하", service_difficulty: "하", support_level: "2차", remote_access: "가능",
    products: ["WAS"], product_versions: "WAS 9.0.5", inspection_cycle_note: "퍼콜",
  },
  {
    name: "종료된물산", group_name: "기업", status: "ended", business_unit: "영업2팀",
    importance: "하", products: ["WAS"], notes: "2025년 계약 종료",
  },
]);
const C = Object.fromEntries(customers.map((c) => [c.name, c.id]));

// ── 고객 담당자 (전화번호는 모두 가짜) ─────────────────────────────
await insert("customer_contacts", [
  { customer_id: C["예시대학교"], name: "김예시", title: "주무관", organization: "정보전산원", phone: "010-0000-0001", email: "kim@example.com", is_primary: true },
  { customer_id: C["예시대학교"], name: "이이전", title: "주무관", phone: "010-0000-0002", is_active: false, note: "이전 담당자" },
  { customer_id: C["샘플은행"], name: "박샘플", title: "차장", organization: "IT운영부", phone: "010-0000-0003", is_primary: true },
  { customer_id: C["데모병원"], name: "최데모", title: "팀장", organization: "의료정보팀", phone: "010-0000-0004", is_primary: true },
  { customer_id: C["가상공사"], name: "정가상", title: "대리", organization: "(주)중간업체", phone: "010-0000-0005", is_primary: true },
  { customer_id: C["모의도서관"], name: "한모의", title: "사서", phone: "010-0000-0006", is_primary: true },
]);

// ── 시스템 (IP는 문서용 대역 192.0.2.x, 암호화 저장) ───────────────
const systems = await insert("customer_systems", [
  { customer_id: C["예시대학교"], business_name: "학사", environment: "운영", hostname: "edu-was01", ip_enc: encrypt("192.0.2.11:9043"), os: "RHEL 8.6", product: "WAS", version: "9.0.5.14", edition: "ND", license_count: 4, java_version: "8", install_path: "/opt/IBM/WebSphere/AppServer" },
  { customer_id: C["예시대학교"], business_name: "학사", environment: "운영", hostname: "edu-apm01", ip_enc: encrypt("192.0.2.12:7900"), os: "RHEL 8.6", product: "Jennifer", version: "5.6.4", license_count: 4 },
  { customer_id: C["샘플은행"], business_name: "인터넷뱅킹", environment: "운영", hostname: "bank-was01", ip_enc: encrypt("192.0.2.21:9060"), os: "AIX 7.2", product: "WAS", version: "8.5.5.24", edition: "ND", license_count: 8 },
  { customer_id: C["샘플은행"], business_name: "인터넷뱅킹", environment: "운영", hostname: "bank-web01", os: "AIX 7.2", product: "IHS", version: "8.5.5.24" },
  { customer_id: C["데모병원"], business_name: "EMR", environment: "운영", hostname: "emr-apm", ip_enc: encrypt("192.0.2.31:7900"), os: "Windows 2019", product: "Jennifer", version: "5.6.3", license_count: 2 },
  { customer_id: C["가상공사"], business_name: "그룹웨어", environment: "운영", hostname: "gw-was01", os: "RHEL 7.9", product: "WAS", version: "9.0.5.10", edition: "BASE", license_count: 2 },
  { customer_id: C["가상공사"], business_name: "그룹웨어", environment: "개발", hostname: "gw-dev01", os: "RHEL 7.9", product: "Liberty", version: "23.0.0.3" },
  { customer_id: C["모의도서관"], business_name: "홈페이지", environment: "운영", hostname: "lib-was01", os: "CentOS 7", product: "WAS", version: "9.0.5.7", edition: "BASE", license_count: 1 },
]);

await insert("customer_credentials", [
  { customer_id: C["예시대학교"], system_id: systems[0].id, label: "WAS 관리콘솔", username_enc: encrypt("wasadmin"), password_enc: encrypt("example-password"), created_by: users.admin },
  { customer_id: C["샘플은행"], system_id: systems[2].id, label: "서버 SSH", username_enc: encrypt("wasuser"), password_enc: encrypt("example-password"), created_by: users.admin },
]);

// ── 계약 ────────────────────────────────────────────────────────────
await insert("contracts", [
  { customer_id: C["예시대학교"], contract_no: "TEST-2026-001", end_user: "예시대학교", description: "WAS·Jennifer 유지보수", start_date: "2026-01-01", end_date: "2026-12-31", amount: 24000000, contract_type: "MA", products: "WAS, Jennifer", sales_rep_id: S["테스트영업"], auto_renew: true },
  { customer_id: C["샘플은행"], contract_no: "TEST-2026-002", contractor: "(주)중간업체", end_user: "샘플은행", description: "WAS 기술지원", start_date: "2026-03-01", end_date: "2027-02-28", amount: 36000000, contract_type: "MA", products: "WAS, IHS", sales_rep_id: S["테스트영업"] },
  { customer_id: C["데모병원"], contract_no: "TEST-2026-003", end_user: "데모병원", description: "Jennifer 유지보수", start_date: "2025-11-01", end_date: "2026-10-31", amount: 8000000, contract_type: "MA", products: "Jennifer", sales_rep_id: S["계정없는영업"] },
  { customer_id: C["모의도서관"], contract_no: "TEST-2026-004", end_user: "모의도서관", description: "퍼콜 지원", period_text: "건별", contract_type: "퍼콜", products: "WAS" },
]);

// ── 엔지니어 배정 ───────────────────────────────────────────────────
await insert("engineer_assignments", [
  { customer_id: C["예시대학교"], staff_id: S["테스트엔지니어1"], role: "primary", started_on: "2026-01-01" },
  { customer_id: C["예시대학교"], staff_id: S["테스트엔지니어2"], role: "secondary", started_on: "2026-01-01" },
  { customer_id: C["샘플은행"], staff_id: S["테스트엔지니어1"], role: "primary", started_on: "2026-03-01" },
  { customer_id: C["데모병원"], staff_id: S["테스트엔지니어2"], role: "primary", started_on: "2025-11-01" },
  { customer_id: C["데모병원"], staff_id: S["계정없는엔지니어"], role: "primary", started_on: "2025-01-01", ended_on: "2025-10-31", note: "이전 담당" },
  { customer_id: C["가상공사"], staff_id: S["계정없는엔지니어"], role: "primary", started_on: "2026-01-01" },
  { customer_id: C["모의도서관"], staff_id: S["테스트엔지니어2"], role: "primary", started_on: "2026-01-01" },
]);

// ── 점검 주기와 이번 달 점검 ────────────────────────────────────────
const kst = new Date(Date.now() + 9 * 3600 * 1000);
const year = kst.getUTCFullYear();
const month = kst.getUTCMonth() + 1;
const ym = (d) => `${year}-${String(month).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const all = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const plans = await insert("inspection_plans", [
  { customer_id: C["예시대학교"], cycle: "monthly", months: all, method: "혼합", visit_months: [3, 6, 9, 12], preferred_timing: "월 하순", source_note: "매월" },
  { customer_id: C["샘플은행"], cycle: "quarterly", months: [1, 4, 7, 10], method: "방문", source_note: "분기 (1,4,7,10월)" },
  { customer_id: C["데모병원"], cycle: "half", months: [6, 12], method: "원격", source_note: "반기 (상·하반기)" },
  { customer_id: C["가상공사"], cycle: "bimonthly", months: [2, 4, 6, 8, 10, 12], method: "원격", needs_review: true, source_note: "격월" },
  { customer_id: C["모의도서관"], cycle: "percall", months: [], method: "원격", source_note: "퍼콜" },
]);

// 이번 달에 해당하는 주기만 점검을 만들어 상태를 골고루 둔다. (나머지는 화면의 '월 일정 생성'으로 확인)
const thisMonth = plans.filter((p) => p.months.includes(month)).slice(0, 2);
const statuses = [
  { status: "done", scheduled_date: ym(5), method: "원격", completed_at: new Date().toISOString(), summary: "전반적으로 정상. 힙 사용률 80% 근접 — 다음 점검 시 힙 크기 조정 검토" },
  { status: "scheduled", scheduled_date: ym(25), method: "방문" },
];
if (thisMonth.length) {
  await insert(
    "inspections",
    thisMonth.map((p, i) => ({
      customer_id: p.customer_id, plan_id: p.id, year, month,
      engineer_id: p.customer_id === C["데모병원"] ? S["테스트엔지니어2"] : S["테스트엔지니어1"],
      ...statuses[i],
    })),
  );
}

// ── 이슈 (상태별 하나 이상) ─────────────────────────────────────────
const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const issues = await insert("issues", [
  { customer_id: C["샘플은행"], system_id: systems[2].id, title: "[테스트] 로그인 시 간헐적 500 오류", severity: "긴급", channel: "전화", requester: "박샘플", status: "received", reporter_id: users.admin, received_at: hoursAgo(6), description: "오전 9시부터 간헐적으로 발생" },
  { customer_id: C["예시대학교"], system_id: systems[0].id, title: "[테스트] 수강신청 기간 응답 지연", severity: "높음", channel: "메일", requester: "김예시", status: "assigned", assignee_id: S["테스트엔지니어1"], reporter_id: users.admin, received_at: hoursAgo(30), assigned_at: hoursAgo(28) },
  { customer_id: C["데모병원"], system_id: systems[4].id, title: "[테스트] Jennifer 대시보드 수집 누락", severity: "보통", channel: "메신저", status: "in_progress", assignee_id: S["테스트엔지니어2"], reporter_id: users["테스트엔지니어2"], received_at: hoursAgo(200), assigned_at: hoursAgo(199), started_at: hoursAgo(190) },
  { customer_id: C["가상공사"], title: "[테스트] SSL 인증서 교체 문의", severity: "낮음", channel: "메일", status: "resolved", assignee_id: S["계정없는엔지니어"], reporter_id: users.admin, received_at: hoursAgo(100), assigned_at: hoursAgo(99), started_at: hoursAgo(98), resolved_at: hoursAgo(90), cause: "인증서 만료 예정", action: "새 인증서를 키 저장소에 추가하고 IHS 재시작", add_to_kb: true },
]);
await insert("issue_activities", [
  { issue_id: issues[1].id, author_id: users.admin, kind: "assign", body: "테스트엔지니어1에게 배정" },
  { issue_id: issues[2].id, author_id: users["테스트엔지니어2"], kind: "comment", body: "에이전트 로그 확인 중" },
]);

// ── 지식베이스 ──────────────────────────────────────────────────────
await insert("kb_articles", [
  { kind: "case", status: "published", title: "[예시] WAS 힙 메모리 부족(OutOfMemoryError)", category: "WebSphere", topic: "성능·튜닝", product: "WebSphere 9.0", symptom: "응답 지연 후 OutOfMemoryError 발생", cause: "세션 객체 누적", solution: "힙 덤프 분석 후 세션 타임아웃 조정, 최대 힙 증설", tags: ["OOM", "힙"], author_id: users.admin },
  { kind: "case", status: "published", title: "[예시] Jennifer 에이전트 연결 끊김", category: "JENNIFER", topic: "장애 해결", product: "Jennifer 5.6", symptom: "대시보드에 인스턴스가 회색으로 표시", cause: "방화벽 7900 포트 차단", solution: "방화벽 정책 요청 후 에이전트 재기동", tags: ["Jennifer", "방화벽"], author_id: users["테스트엔지니어1"] },
  { kind: "guide", status: "published", title: "[예시] 정기점검 전 확인 사항", category: "기타", topic: "운영·점검", content: "## 점검 전\n\n- 담당자에게 일정 확인\n- 원격 접속 가능 여부 확인\n\n## 점검 후\n\n- 결과서 업로드", tags: ["점검"], author_id: users.admin },
  // 기본기(학습 순서) 예시: 같은 제품 안에서 learn_order 순으로 읽는다
  { kind: "basic", status: "published", title: "[예시] Liberty 구조 이해: 서버·기능·server.xml", category: "Liberty", topic: "개념", learn_order: 1, content: "## 서버란\n\nLiberty 는 필요한 기능만 켜서 쓰는 가벼운 WAS 입니다.\n\n## 기능(feature)\n\n`server.xml` 의 `<featureManager>` 에 적은 것만 올라옵니다.\n\n## 디렉터리\n\n```bash\nls wlp/usr/servers/defaultServer\n```", tags: ["Liberty", "기본기"], author_id: users.admin },
  { kind: "basic", status: "published", title: "[예시] Liberty 로그 보는 법", category: "Liberty", topic: "운영·점검", learn_order: 2, content: "## messages.log\n\n기동·오류 메시지가 쌓입니다.\n\n## console.log\n\n표준 출력입니다.\n\n## ffdc\n\n예외가 났을 때의 상세 기록입니다.", tags: ["Liberty", "기본기", "로그"], author_id: users.admin },
  { kind: "case", status: "draft", title: "[예시] SSL 인증서 교체 절차", category: "IHS", topic: "인증서·보안", symptom: "인증서 만료 예정", cause: "인증서 만료 예정", solution: "새 인증서를 키 저장소에 추가하고 IHS 재시작", source_issue_id: issues[3].id, author_id: users.admin },
]);

console.log(`완료: 고객사 ${customers.length}, 시스템 ${systems.length}, 이슈 ${issues.length}, 점검 ${thisMonth.length}(${year}-${month})`);
console.log("테스트 계정 (비밀번호는 scripts/local-test-accounts.mjs의 TEST_PASSWORD):");
for (const a of ACCOUNTS) console.log(`  ${a.role.padEnd(8)} ${a.email}`);
