// 아사나(제니퍼 본사 문의) — 화면과 적재 스크립트가 함께 쓰는 순수 함수 (DB 접속 없음)
//
// 쓰는 곳
//   - src/app/(app)/kb/asana/page.tsx : 상태 이름, 주소 만들기(asanaHref), 아사나 작업 주소(asanaTaskUrl)
//   - scripts/import/asana-load.mjs   : 정리 문서 읽기(parseAsanaDoc), 가리기(maskAsanaText), 미결 다시 확인 합치기(mergeFollowup)
// 이 파일은 다른 파일을 import 하지 않는다 → Node 24 가 .ts 그대로 불러 시험·적재 스크립트에서 쓸 수 있다.
// 시험: npm run test:asana  (scripts/tests/asana.test.mjs)
//
// 정리 문서 형식 (예약 작업 asana-jennifer-weekly 가 만든다. 견본: C:\work\doc\claude_code\jennifer\아사나_이슈정리_20261214-20261220.md)
//   # 아사나(JENNIFER) 이슈 정리 — 2026-12-14 ~ 2026-12-20
//   - 만든 날: 2026-12-20
//   ## 한눈에 보기
//   | # | 메일 받은 날 | 프로젝트 | 제목 | 고객사 | 본사 답변 상태 |
//   | 1 | 12-17 | JENNIFER5 | inst_id 범위 제한 | KB국민카드 | 답변 완료, 종료(Closed) |
//   ## 1. inst_id 범위 제한
//   - 작업번호: 1221605171815329
//   - 올린 사람: …
//   - 올린 이유: …
//   - 본사 답변(Nomin):
//     - 하위 줄 …
//   - 결과: …
//   ## 지난주 미결 다시 확인          ← 있을 때만. 안의 ### 절은 새로 달린 답변만 적는다.
//   ### JDK 9+ … ClassCastException
//   - 작업번호: 1221514783099329
//   - 본사 답변: (새 답변)  또는  - 본사 답변: 새 답변 없음
//   - 결과: …

// ── 상태 ────────────────────────────────────────────────────────────────
export const ASANA_STATUSES = ["pending", "answered"] as const;
export type AsanaStatus = (typeof ASANA_STATUSES)[number];
export const ASANA_STATUS_LABEL: Record<AsanaStatus, string> = { pending: "미결", answered: "답변 완료" };

/** 아사나 작업공간 번호 (회사 계정이 들어가는 제니퍼 파트너 작업공간). 작업 주소를 만들 때 쓴다. */
export const ASANA_WORKSPACE = "1209821659890361";

/** 목록 한 쪽에 보여 주는 작업 수 */
export const ASANA_PAGE_SIZE = 30;

/** 작업 번호로 아사나 작업 화면 주소를 만든다. 번호가 숫자가 아니면 null (이상한 값으로 주소를 만들지 않게). */
export function asanaTaskUrl(taskId: string): string | null {
  return /^\d{6,20}$/.test(taskId) ? `https://app.asana.com/1/${ASANA_WORKSPACE}/task/${taskId}` : null;
}

/**
 * 결과·상태 글로 미결인지 판단한다.
 * 규칙: 글 어딘가에 "미결"이 있으면 미결. 예) "임시 조치 안내. 원인 분석은 미결" → 미결
 *       그 밖(답변 완료·종료·수정 완료 …)은 답변 완료로 본다.
 */
export function statusOf(...texts: (string | null | undefined)[]): AsanaStatus {
  return texts.some((t) => (t ?? "").includes("미결")) ? "pending" : "answered";
}

// ── 목록 주소 ───────────────────────────────────────────────────────────
export type AsanaQuery = { q?: string; status?: string; project?: string; page?: number };

/**
 * 목록 화면 주소(/kb/asana?…)를 만든다.
 * 인자: base — 지금 조건, patch — 바꿀 조건 (undefined 면 그 조건을 뺀다)
 * 쪽 번호는 patch 에 직접 주지 않으면 1쪽으로 돌아간다 (조건이 바뀌면 처음부터 봐야 하므로).
 */
export function asanaHref(base: AsanaQuery, patch: AsanaQuery = {}): string {
  const next: AsanaQuery = { ...base, ...patch, page: patch.page };
  const sp = new URLSearchParams();
  for (const key of ["q", "status", "project"] as const) {
    const v = next[key];
    if (v) sp.set(key, v);
  }
  if (next.page && next.page > 1) sp.set("page", String(next.page));
  const s = sp.toString();
  return s ? `/kb/asana?${s}` : "/kb/asana";
}

/** 검색어를 낱말로 나눈다 (공백 기준, 최대 5개, 2자 미만 제외). 낱말마다 "모두 들어 있는" 작업을 찾는다. */
export function searchWords(q: string | null | undefined): string[] {
  return [...new Set((q ?? "").toLowerCase().split(/\s+/).filter((w) => w.length >= 2))].slice(0, 5);
}

// ── 가리기 ──────────────────────────────────────────────────────────────
// 정리 문서에는 원래 IP·토큰·접속 주소를 옮기지 않지만(예약 작업 규칙), 사람이 실수할 수 있어 적재 전에 한 번 더 가린다.
// 규칙은 작업일지 가져오기의 scripts/import/masking.py 와 같은 방향이다 (고객사·사람 이름은 그대로, 비밀값·IP·연락처는 가림).

const PRIVATE_IP = /(?<![\d.])(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.(?:\d{1,3}|[xX*])\.(?:\d{1,3}|[xX*])(?![\d.])/g;
const DOTTED4 = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;
// 바로 앞에 이런 말이 있으면 버전 번호로 본다 ("서버 5.6.4.19", "에이전트 5.6.4.45")
const VERSION_HINT =
  /(?:jennifer|제니퍼|liberty|websphere|was|agent|에이전트|서버|server|뷰|데이터|버전|version|ver|v|jdk|java|tomcat|weblogic|[-_/(~,·→>])\s*$/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const MOBILE = /(?<!\d)01[016789]-?\d{3,4}-?\d{4}(?!\d)/g;
const LANDLINE = /(?<![\d.-])0\d{1,2}-\d{3,4}-\d{4}(?![\d-])/g;
// 이름 뒤에 = 또는 : 로 값이 붙은 비밀번호·토큰. 이름과 구분 기호는 남기고 값만 가린다.
// 값은 백틱(`)·괄호에서 끊는다 — "`password=abc`" 처럼 코드 표시 안에 있을 때 닫는 백틱까지 먹지 않게.
const SECRET = /(\w*(?:password|passwd|pwd)\w*|비밀번호|패스워드)(\s*[:=]\s*)([^\s`)\]]+)/gi;
const TOKEN = /(\w*(?:token|secret|api[_-]?key|apikey)\w*|토큰)(\s*[:=]\s*)([^\s`)\]]+)|(bearer)(\s+)([A-Za-z0-9._~+/=-]{8,})/gi;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

/**
 * 점으로 나뉜 숫자 4개가 IP 가 아니라 제품 버전으로 보이면 true. (masking.py 의 looks_like_version 과 같은 규칙)
 *   1. 한 자리라도 255 초과 → IP 일 수 없다      2. 가운데가 0.0 (26.0.0.11)
 *   3. 앞 두 자리가 모두 한 자리 수 (5.6.4.19)   4. 바로 앞에 제품·버전 낱말
 */
export function looksLikeVersion(parts: number[], before: string): boolean {
  if (parts.some((n) => n > 255)) return true;
  if (parts[1] === 0 && parts[2] === 0) return true;
  if (parts[0] < 10 && parts[1] < 10) return true;
  return VERSION_HINT.test(before);
}

export type MaskResult = { text: string; masked: string[] };

/**
 * 글에서 IP·메일·전화번호·비밀번호·토큰·개인키를 가린다.
 * 돌려주는 값: text — 가린 글, masked — 무엇을 몇 개 가렸는지 ("사설 IP 1개" …). 가린 것이 없으면 빈 배열.
 * 가린 자리 표시(<IP> 등)는 화면의 마크다운 표시가 글자 그대로 보여 준다 (kb-markdown.ts 의 escapeMaskTags).
 */
export function maskAsanaText(input: string | null | undefined): MaskResult {
  let text = input ?? "";
  const masked: string[] = [];
  const count = (label: string, n: number) => {
    if (n > 0) masked.push(`${label} ${n}개`);
  };
  const sub = (re: RegExp, repl: string | ((...a: string[]) => string), label: string) => {
    let n = 0;
    text = text.replace(re, (...a: string[]) => {
      n++;
      return typeof repl === "string" ? repl : repl(...a);
    });
    count(label, n);
  };

  sub(PRIVATE_KEY, "<개인키>", "개인키");
  sub(SECRET, (_m, name, sep) => `${name}${sep}****`, "비밀번호 값");
  // 토큰: 이름에 token 이 들어간 설정 중 값이 숫자·true/false 인 것(…_maxtoken_in_k=32, …_first_token_timeout_seconds=600)은
  // 비밀값이 아니라 설정값이라 그대로 둔다 (2026-12-20 지난 메일 일괄 정리 때 발견)
  {
    let n = 0;
    text = text.replace(TOKEN, (m: string, name: string, sep: string, v: string, bearer: string, sp: string) => {
      // 값 끝에 붙은 문장 부호(쉼표·마침표)는 값이 아니므로 떼고 본다 ("use_token=true," → true)
      if (!bearer && /^(?:\d+(?:\.\d+)?[a-z]{0,2}|true|false)[,.;:]*$/i.test(v ?? "")) return m;
      n++;
      return bearer ? `${bearer}${sp}****` : `${name}${sep}****`;
    });
    count("토큰 값", n);
  }
  sub(EMAIL, "<메일>", "메일 주소");
  sub(PRIVATE_IP, "<IP>", "사설 IP");
  // 공인 IP: 버전 번호(5.6.4.19)와 127.x·0.0.0.0 은 그대로 둔다
  let pub = 0;
  text = text.replace(DOTTED4, (m: string, a: string, b: string, c: string, d: string, offset: number, whole: string) => {
    const parts = [a, b, c, d].map(Number);
    const before = whole.slice(Math.max(0, offset - 20), offset);
    if (parts[0] === 127 || parts.every((n) => n === 0) || looksLikeVersion(parts, before)) return m;
    pub++;
    return "<IP>";
  });
  count("공인 IP", pub);
  sub(MOBILE, "<전화>", "휴대전화");
  sub(LANDLINE, "<전화>", "유선전화");
  return { text, masked };
}

// ── 정리 문서 읽기 ──────────────────────────────────────────────────────

/** 정리 문서에서 읽은 작업 하나 (DB 의 asana_tasks 한 줄과 칸 이름이 같다) */
export type AsanaTask = {
  task_id: string;
  project: string;
  title: string;
  customer: string | null;
  poster: string | null;
  reason: string;
  answer: string;
  result: string;
  status: AsanaStatus;
  mail_date: string | null; // YYYY-MM-DD
  first_seen: string; // YYYY-MM-DD
  last_checked: string; // YYYY-MM-DD
  source_doc: string | null;
};

/** "지난주 미결 다시 확인" 절의 작업 하나: 새로 달린 답변만 있다 */
export type AsanaFollowup = {
  task_id: string;
  title: string;
  answer: string; // 새로 달린 답변 (없으면 빈 문자열)
  result: string;
  status: AsanaStatus;
  checked: string; // 다시 확인한 날 YYYY-MM-DD
};

export type AsanaDoc = {
  source: string | null; // 문서 파일 이름 (parseAsanaDoc 의 fileName)
  period: { from: string; to: string } | null; // 제목의 정리 기간
  made: string | null; // 만든 날
  tasks: AsanaTask[];
  followups: AsanaFollowup[];
  errors: string[]; // 이것이 하나라도 있으면 적재하지 않는다
  warnings: string[]; // 적재는 하되 사람이 볼 것 (가린 값 등)
};

// "새 답변 없음", "답 없음", "없음. 그 뒤 본사 댓글이 달리지 않았다." 처럼 실제 답변이 아닌 표시 (이런 말로 시작하면 답변 없음)
const NO_ANSWER = /^(?:(?:새\s*)?답변?\s*없음|없음|-\s*$)/;

/**
 * 절에서 작업번호를 찾는다. "- 작업번호: 123…" 줄이 먼저이고, 없으면 제목 끝 괄호 "(1221514783099329)" 를 본다.
 * (예약 작업 지시문이 바뀌기 전 문서·사람이 쓴 문서도 읽히게 하려는 것)
 */
function taskIdOf(f: Record<string, string>, heading: string): string {
  const fromField = field(f, "작업번호", "작업 번호").match(/\d{6,20}/);
  if (fromField) return fromField[0];
  return /\((\d{6,20})\)\s*$/.exec(heading)?.[1] ?? "";
}

/** 제목에서 끝 괄호의 작업번호와 앞 번호("1. ")를 뗀다 */
const cleanHeading = (h: string) => h.replace(/\s*\(\d{6,20}\)\s*$/, "").replace(/^\d+\.\s+/, "");

/** 표 한 줄("| a | b |")을 칸 배열로. 표의 구분 줄(|---|)이면 null. */
function tableCells(line: string): string[] | null {
  const t = line.trim();
  if (!t.startsWith("|")) return null;
  const cells = t.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  return cells.every((c) => /^:?-{2,}:?$/.test(c)) ? null : cells;
}

/** 괄호 안 표기 "(안 적힘)", "(일본 고객 3곳, …)" 중 "안 적힘"·빈칸은 고객사 없음으로 본다. */
function cleanCustomer(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s || /^\(?\s*(?:안 적힘|없음|미상|-)\s*\)?$/.test(s)) return null;
  return s;
}

/**
 * "12-17" 같은 월-일에 정리 기간의 연도를 붙인다.
 * 기간 끝 달보다 큰 달이면 지난해로 본다 (예: 기간 2027-01-01~01-07 인데 "12-30" → 2026-12-30).
 */
export function withYear(md: string, periodTo: string | null): string | null {
  const m = /^(\d{1,2})-(\d{1,2})$/.exec(md.trim());
  if (!m) return /^\d{4}-\d{2}-\d{2}$/.test(md.trim()) ? md.trim() : null;
  if (!periodTo) return null;
  const [y, endMonth] = [Number(periodTo.slice(0, 4)), Number(periodTo.slice(5, 7))];
  const month = Number(m[1]);
  const year = month > endMonth ? y - 1 : y;
  return `${year}-${String(month).padStart(2, "0")}-${String(Number(m[2])).padStart(2, "0")}`;
}

/** 굵은 글씨 표시(**…**)를 뗀 평문. 상태 판단·제목 비교용. */
const plain = (s: string) => s.replace(/\*\*/g, "").trim();

/**
 * 절 하나(## 또는 ### 아래의 글머리표 줄들)에서 칸을 꺼낸다.
 * "- 이름: 값" 줄이 칸의 시작이고, 그 아래 들여쓴 줄(하위 글머리표 등)은 그 칸의 이어지는 내용이다.
 * 이름 뒤 괄호(본사 답변(Nomin))는 답변한 사람이라 값 앞에 "(Nomin)" 으로 남긴다.
 * 돌려주는 값: { 칸 이름: 값(여러 줄이면 줄바꿈으로 이음, 하위 줄은 들여쓰기 2칸을 뺀 마크다운) }
 */
export function sectionFields(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  let key: string | null = null;
  for (const raw of lines) {
    const top = /^- ([^:：]{1,20}?)(?:\(([^)]*)\))?\s*[:：]\s?(.*)$/.exec(raw);
    if (top) {
      key = top[1].trim();
      const who = top[2] ? `(${top[2].trim()}) ` : "";
      out[key] = (who + top[3]).trim();
      continue;
    }
    if (key && (/^\s{2,}\S/.test(raw) || raw.trim() === "")) {
      // 들여쓴 이어지는 줄: 앞 2칸을 빼서 마크다운 글머리표로 보이게
      out[key] += "\n" + raw.replace(/^ {2}/, "");
      continue;
    }
    if (raw.trim() !== "") key = null; // 들여쓰지 않은 다른 줄이 나오면 칸이 끝난 것
  }
  for (const k of Object.keys(out)) out[k] = out[k].replace(/\n+$/, "").trim();
  return out;
}

/** 칸 이름이 "본사 답변", "본사 답변(…)" 처럼 시작이 같으면 그 값을 찾는다 */
function field(f: Record<string, string>, ...names: string[]): string {
  for (const n of names) if (f[n] !== undefined) return f[n];
  return "";
}

/**
 * 아사나 정리 문서(md)를 읽어 작업 목록으로 바꾼다.
 * 인자: md — 문서 내용, fileName — 파일 이름 (source_doc 칸에 남긴다)
 * 돌려주는 값: AsanaDoc. errors 가 비어 있지 않으면 적재하면 안 된다.
 * 작업번호가 없는 절, 한눈에 보기 표에 없는 번호의 절은 오류로 알린다 (조용히 빠뜨리지 않게).
 */
export function parseAsanaDoc(md: string, fileName: string | null = null): AsanaDoc {
  const errors: string[] = [];
  const warnings: string[] = [];
  const lines = md.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");

  // 1. 제목의 정리 기간과 만든 날
  const h1 = lines.find((l) => l.startsWith("# ")) ?? "";
  const pm = /(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/.exec(h1);
  const period = pm ? { from: pm[1], to: pm[2] } : null;
  if (!period) errors.push("맨 위 제목에서 정리 기간(YYYY-MM-DD ~ YYYY-MM-DD)을 찾지 못했습니다.");
  const madeLine = lines.find((l) => /^- 만든 날\s*[:：]/.test(l));
  const made = madeLine ? (/(\d{4}-\d{2}-\d{2})/.exec(madeLine)?.[1] ?? null) : null;
  const docDate = made ?? period?.to ?? null;
  if (!docDate) errors.push("만든 날(- 만든 날: YYYY-MM-DD)도 정리 기간도 없어 날짜를 정할 수 없습니다.");

  // 2. 절 나누기: ## 와 ### 제목마다 아래 줄을 모은다
  type Sec = { level: 2 | 3; title: string; body: string[]; parent: string | null };
  const secs: Sec[] = [];
  let parent: string | null = null;
  let inCode = false;
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) inCode = !inCode;
    const hm = !inCode && /^(#{2,3})\s+(.+?)\s*$/.exec(l);
    if (hm) {
      const level = hm[1].length as 2 | 3;
      if (level === 2) parent = hm[2];
      secs.push({ level, title: hm[2], body: [], parent: level === 3 ? parent : null });
    } else if (secs.length) secs[secs.length - 1].body.push(l);
  }

  // 3. 한눈에 보기 표: 번호 → (메일 받은 날, 프로젝트, 제목, 고객사, 상태)
  type Row = { date: string; project: string; title: string; customer: string | null; status: string };
  const rows = new Map<string, Row>();
  const overview = secs.find((s) => s.level === 2 && s.title.includes("한눈에 보기"));
  if (!overview) errors.push("'## 한눈에 보기' 표가 없습니다.");
  for (const l of overview?.body ?? []) {
    const c = tableCells(l);
    if (!c || c.length < 6 || !/^\d+$/.test(c[0])) continue; // 머리줄(#)·구분 줄은 건너뛴다
    rows.set(c[0], { date: c[1], project: c[2], title: c[3], customer: cleanCustomer(c[4]), status: c[5] });
  }

  // 4. 작업 절 "## N. 제목"
  const tasks: AsanaTask[] = [];
  const seen = new Set<string>();
  for (const s of secs) {
    const m = s.level === 2 ? /^(\d+)\.\s+(.+)$/.exec(s.title) : null;
    if (!m) continue;
    const [no, secTitle] = [m[1], m[2]];
    const f = sectionFields(s.body);
    const id = taskIdOf(f, s.title);
    const row = rows.get(no);
    if (!id) {
      errors.push(`${no}번 절(${secTitle})에 '- 작업번호: 숫자' 줄이 없습니다.`);
      continue;
    }
    if (seen.has(id)) {
      errors.push(`작업번호 ${id} 가 두 번 나옵니다 (${no}번 절).`);
      continue;
    }
    seen.add(id);
    if (!row) warnings.push(`${no}번 절(${secTitle})이 한눈에 보기 표에 없어 메일 받은 날·프로젝트·고객사가 비어 있습니다.`);
    const result = field(f, "결과");
    tasks.push({
      task_id: id,
      project: row?.project ?? "",
      // 제목은 절 제목을 쓴다 (표의 제목은 줄여 쓴 경우가 있다). 절 제목 끝의 "(JENNIFER Kubernetes, JKS-236)" 같은 덧붙임도 그대로 둔다.
      title: plain(cleanHeading(secTitle)),
      customer: row?.customer ?? null,
      poster: field(f, "올린 사람") || null,
      reason: field(f, "올린 이유"),
      answer: field(f, "본사 답변"),
      result,
      status: statusOf(row?.status, plain(result)),
      mail_date: row ? withYear(row.date, period?.to ?? null) : null,
      first_seen: docDate ?? "",
      last_checked: docDate ?? "",
      source_doc: fileName,
    });
  }

  // 5. 지난주 미결 다시 확인 "### 제목" (부모 절 이름에 "미결"과 "다시"가 들어 있는 것)
  const followups: AsanaFollowup[] = [];
  for (const s of secs) {
    if (s.level !== 3 || !s.parent || !/미결/.test(s.parent) || !/다시/.test(s.parent)) continue;
    const f = sectionFields(s.body);
    const id = taskIdOf(f, s.title);
    if (!id) {
      errors.push(`미결 다시 확인 절(${s.title})에 '- 작업번호: 숫자' 줄이 없습니다.`);
      continue;
    }
    const raw = field(f, "본사 답변", "새 답변");
    const answer = NO_ANSWER.test(plain(raw)) ? "" : raw;
    const result = field(f, "결과", "상태");
    followups.push({
      task_id: id,
      title: plain(cleanHeading(s.title)),
      answer,
      result,
      // 새 답변도 결과도 없으면 여전히 미결
      status: result ? statusOf(plain(result)) : "pending",
      checked: docDate ?? "",
    });
  }

  if (tasks.length === 0 && followups.length === 0) errors.push("문서에서 작업을 하나도 찾지 못했습니다.");

  // 6. 가리기 (정리 문서에 남았을지 모르는 IP·연락처·비밀값)
  const maskAll = (obj: Record<string, unknown>, keys: string[], label: string) => {
    for (const k of keys) {
      const v = obj[k];
      if (typeof v !== "string" || !v) continue;
      const r = maskAsanaText(v);
      if (r.masked.length) {
        obj[k] = r.text;
        warnings.push(`${label} ${k} 칸에서 가림: ${r.masked.join(", ")}`);
      }
    }
  };
  for (const t of tasks) maskAll(t, ["title", "customer", "poster", "reason", "answer", "result"], `작업 ${t.task_id}`);
  for (const t of followups) maskAll(t, ["answer", "result"], `미결 다시 확인 ${t.task_id}`);

  return { source: fileName, period, made, tasks, followups, errors, warnings };
}

/**
 * 미결 다시 확인 결과를 DB 에 있던 작업에 합친다.
 * 인자: prev — DB 의 지금 줄, f — 다시 확인한 내용
 * 돌려주는 값: 덮어쓸 완성된 줄
 * 규칙: 새 답변이 있으면 기존 답변 뒤에 "**(날짜 다시 확인)**" 머리를 달아 덧붙인다 (지난 답변을 지우지 않는다).
 *       같은 날 같은 답변을 두 번 넣으면(같은 문서를 다시 적재) 다시 덧붙이지 않는다.
 *       결과 칸은 새 결과가 있으면 바꾼다. 마지막 확인일은 늘 바뀐다.
 */
export function mergeFollowup(prev: AsanaTask, f: AsanaFollowup, sourceDoc: string | null = null): AsanaTask {
  const header = `**(${f.checked} 다시 확인)**`;
  const block = `${header}\n${f.answer}`;
  const already = prev.answer.includes(block);
  const answer = f.answer && !already ? (prev.answer ? `${prev.answer}\n\n${block}` : block) : prev.answer;
  return {
    ...prev,
    answer,
    result: f.result || prev.result,
    status: f.result ? f.status : prev.status,
    last_checked: f.checked > prev.last_checked ? f.checked : prev.last_checked,
    source_doc: sourceDoc ?? prev.source_doc,
  };
}
