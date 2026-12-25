// 보안공지 — 화면·수집 스크립트·시험이 함께 쓰는 순수 함수 (DB·네트워크를 쓰지 않는다)
//
// 들어 있는 것
//   1. 공지 페이지 분석   parseBulletinHtml  — IBM 공지 HTML(support/pages/node/<번호>)에서 요약·CVE·영향 버전·조치·피처 조건을 뽑는다
//   2. CSAF 목록 분석     parseCsafIndex     — IBM 이 WebSphere 공지를 올리는 폴더 목록에서 문서 번호·날짜를 뽑는다
//   3. 버전 비교          parseVersion, compareVersion, inAffected
//   4. 피처 목록 읽기     parseFeatureList   — messages.log 의 CWWKF0012I 줄이나 쉼표 목록을 피처 배열로
//   5. 자동 판정          judgeServer, judgeAll, customerStatus
//   6. 화면 주소·필터     sbHref, SB_* 값 목록
//
// 판정 원칙 (사용자 지시, 2026-12-16): 근거가 없으면 "미확인". 추측으로 "해당 없음"을 넣지 않는다.
// 이 파일은 Node 24 가 .ts 를 그대로 불러오는 기능으로 스크립트(scripts/import/bulletins-collect.mjs)에서도 쓴다.
// 그래서 타입 전용 문법(enum, namespace 등 변환이 필요한 문법)은 쓰지 않는다.

// 타입만 가져오므로 실행할 때는 사라진다 (순환 불러오기가 되지 않는다)
import type { SbBrief } from "./security-mail";

// ── 값 목록 ─────────────────────────────────────────────────────────────

/** 판정용 서버의 제품 (DB check 조건과 같아야 한다 — 시험이 확인) */
export const SB_SERVER_PRODUCTS = ["Liberty", "tWAS", "IHS"] as const;
export type SbServerProduct = (typeof SB_SERVER_PRODUCTS)[number];
export const SB_PRODUCT_LABEL: Record<string, string> = {
  Liberty: "Liberty",
  tWAS: "WebSphere (tWAS)",
  IHS: "IBM HTTP Server",
  Java: "IBM Java SDK",
};

/** 판정 값 (DB check 조건과 같다) */
export const SB_STATUSES = ["affected", "unknown", "not_affected"] as const;
export type SbStatus = (typeof SB_STATUSES)[number];
export const SB_STATUS_LABEL: Record<SbStatus, string> = {
  affected: "해당",
  unknown: "미확인",
  not_affected: "해당 없음",
};

/** 조치 상태 (DB check 조건과 같다) */
export const SB_ACTIONS = ["미조치", "조치 예정", "조치 완료"] as const;
export type SbAction = (typeof SB_ACTIONS)[number];

/** 목록 화면의 CVSS 필터 단계 */
export const SB_CVSS_STEPS = ["7", "9"] as const;

// ── 형 ─────────────────────────────────────────────────────────────────

export type SbCve = {
  id: string;
  description: string | null;
  cwe: string | null;
  cvss: number | null;
  cvss_source: string | null;
  vector: string | null;
};

/** 영향 버전 한 줄. from/to 가 있으면 범위, 없고 prefix 만 있으면 그 계열 전체(예: "9.0" → 9.0.x 모두) */
export type SbAffected = {
  product: string; // Liberty | tWAS | IHS | Java | 원문 그대로
  label: string; // 화면 표기용 원문 (예: "17.0.0.3 - 26.0.0.11")
  from: string | null;
  to: string | null;
  prefix: string | null;
};

export type SbBulletin = {
  vendor: "IBM";
  doc_no: string;
  url: string;
  title: string;
  kind: "security" | "informational";
  published_on: string | null; // YYYY-MM-DD
  modified_on: string | null;
  products: string[];
  summary: string | null;
  cves: SbCve[];
  cve_ids: string[];
  max_cvss: number | null;
  affected: SbAffected[];
  features: string[];
  apars: string[];
  remediation: string | null;
  workarounds: string | null;
  target_fixes: string[];
  source: string;
  raw_text: string;
};

/** 판정에 쓰는 서버 (security_servers 한 행에서 필요한 칸) */
export type SbServer = {
  id: string;
  customer_id: string;
  server_name: string;
  product: string;
  version: string | null;
  features: string[] | null; // null = 아직 확인 안 함
  features_checked_on: string | null;
  check_method: string | null;
};

/** 자동 판정 한 줄 (sync_security_verdicts 에 넘기는 모양) */
export type SbVerdictRow = {
  bulletin_id: string;
  customer_id: string;
  server_id: string | null;
  status: SbStatus;
  reason: string;
  how_to_check: string | null;
};

// ── 1. 공지 페이지 분석 ──────────────────────────────────────────────────

/** IBM 공지 주소 (문서 번호로 만든다) */
export const bulletinUrl = (docNo: string) => `https://www.ibm.com/support/pages/node/${docNo}`;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/**
 * HTML → 읽을 수 있는 텍스트. 스크립트·스타일은 지우고, 문단·줄·칸이 끝나는 곳은 줄바꿈으로 바꾼다.
 * 줄 앞뒤 공백을 지우고 빈 줄은 하나도 남기지 않는다(구역 찾기를 단순하게 하려고).
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/tr|\/div|\/td|\/th|\/dt|\/dd|\/section)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/ /g, " ")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * 본문 텍스트에서 제목 줄(start) 다음부터 다음 제목 줄(ends 중 먼저 나오는 것) 앞까지를 꺼낸다.
 * 제목 줄은 줄 전체가 그 낱말이어야 한다 ("Summary" 라는 낱말이 본문 문장 안에 있어도 헷갈리지 않게).
 */
function section(lines: string[], start: string, ends: string[]): string | null {
  const i = lines.findIndex((l) => l === start);
  if (i < 0) return null;
  let j = lines.findIndex((l, k) => k > i && ends.includes(l));
  if (j < 0) j = lines.length;
  const body = lines.slice(i + 1, j).join("\n").trim();
  return body || null;
}

const HEADINGS = [
  "Summary",
  "Vulnerability Details",
  "Affected Products and Versions",
  "Remediation/Fixes",
  "Workarounds and Mitigations",
  "Get Notified about Future Security Bulletins",
  "References",
  "Related Information",
  "Acknowledgement",
  "Change History",
  "Disclaimer",
  "Document Location",
];
const after = (name: string) => HEADINGS.slice(HEADINGS.indexOf(name) + 1);

const MONTHS: Record<string, string> = {
  january: "01", february: "02", march: "03", april: "04", may: "05", june: "06",
  july: "07", august: "08", september: "09", october: "10", november: "11", december: "12",
};

/** "15 December 2026" → "2026-12-15". 모양이 다르면 null */
export function parseIbmDate(s: string | null | undefined): string | null {
  const m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec((s ?? "").trim());
  if (!m) return null;
  const mm = MONTHS[m[2].toLowerCase()];
  return mm ? `${m[3]}-${mm}-${m[1].padStart(2, "0")}` : null;
}

/** "Modified date:" 다음 줄처럼, 이름표 줄 바로 다음 줄의 값 */
function valueAfter(lines: string[], label: string): string | null {
  const i = lines.findIndex((l) => l === label);
  return i >= 0 && i + 1 < lines.length ? lines[i + 1] : null;
}

/**
 * 게시일. 공지마다 적힌 곳이 달라서 차례로 찾는다 (2026-12-16 확인: 7300800 은 "Initial Publish date" 칸이 없다).
 *   1. "Initial Publish date:" 다음 줄  2. 변경 이력의 "15 Dec 2026: Initial Publication"
 *   3. 페이지 머리의 작성 시각 "on Tue, 12/15/2026 - 14:40"  4. "Modified date:" (수정일이라도 없는 것보다 낫다)
 */
function publishedOn(lines: string[]): string | null {
  const first = parseIbmDate(valueAfter(lines, "Initial Publish date:"));
  if (first) return first;
  for (const l of lines) {
    const m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}):\s*Initial Publication/i.exec(l);
    if (m) {
      const mm = Object.entries(MONTHS).find(([name]) => name.startsWith(m[2].toLowerCase()))?.[1];
      if (mm) return `${m[3]}-${mm}-${m[1].padStart(2, "0")}`;
    }
  }
  for (const l of lines) {
    const m = /^on \w{3}, (\d{2})\/(\d{2})\/(\d{4})/.exec(l);
    if (m) return `${m[3]}-${m[1]}-${m[2]}`;
  }
  return parseIbmDate(valueAfter(lines, "Modified date:"));
}

/** 공지의 제품 이름(원문) → 화면·판정에 쓰는 짧은 이름 */
export function normalizeProduct(raw: string): string {
  const s = raw.toLowerCase();
  if (s.includes("liberty")) return "Liberty";
  if (s.includes("http server")) return "IHS";
  if (s.includes("java") && (s.includes("sdk") || s.includes("runtime"))) return "Java";
  if (s.includes("websphere application server")) return "tWAS";
  return raw.trim();
}

/** 버전 칸 한 줄 → 영향 버전 목록. "17.0.0.3 - 26.0.0.11" 은 범위, "9.0" 은 계열 전체, "All" 은 모든 버전. 쉼표로 여러 개도 받는다 */
export function parseVersionCell(product: string, cell: string): SbAffected[] {
  // "All" / "All versions": 지원 중인 모든 버전 (2026-12-16 확인: Java SDK 공지 7298902 의 Liberty 줄)
  if (/^all(\s+versions?)?$/i.test(cell.trim())) return [{ product, label: "All", from: null, to: null, prefix: null }];
  const out: SbAffected[] = [];
  for (const part of cell.split(/,|;/).map((x) => x.trim()).filter(Boolean)) {
    const range = /^v?(\d+(?:\.\d+){0,3})\s*(?:-|–|to|through)\s*v?(\d+(?:\.\d+){0,3})$/i.exec(part);
    if (range) {
      out.push({ product, label: part, from: range[1], to: range[2], prefix: null });
      continue;
    }
    const one = /^v?(\d+(?:\.\d+){0,3})(?:\.x)?$/i.exec(part);
    if (one) out.push({ product, label: part, from: null, to: null, prefix: one[1] });
  }
  return out;
}

/** 피처 이름 모양: restConnector-2.0, sipServlet-1.1, xmlWS-4.0 */
const FEATURE_RE = /\b[a-zA-Z][a-zA-Z0-9]*-\d+\.\d+\b/g;

/** CVE 구역(Vulnerability Details)을 CVE 하나씩 나눠 읽는다 */
function parseCves(details: string | null): SbCve[] {
  if (!details) return [];
  return details
    .split(/CVEID:\s*/)
    .slice(1)
    .map((chunk) => {
      const id = /^(CVE-\d{4}-\d+)/.exec(chunk)?.[1] ?? chunk.split(/\s/)[0];
      const field = (re: RegExp) => re.exec(chunk)?.[1]?.trim() || null;
      const score = field(/CVSS Base score:\s*([\d.]+)/);
      return {
        id,
        description: field(/DESCRIPTION:\s*([\s\S]*?)(?=\nCWE:|\nCVSS|$)/),
        cwe: field(/CWE:\s*([^\n]+)/),
        cvss: score !== null && Number.isFinite(Number(score)) ? Number(score) : null,
        cvss_source: field(/CVSS Source:\s*([^\n]+)/),
        vector: field(/CVSS Vector:\s*\(?([^)\n]+)\)?/),
      };
    });
}

/**
 * 영향 제품·버전 표를 읽는다. 텍스트로 바꾸면 "Affected Product(s)", "Version(s)" 다음에
 * 제품 줄과 버전 줄이 번갈아 나온다. 버전 모양이 아닌 줄이 연달아 오면 앞 줄은 버린다(표 머리 등).
 */
function parseAffected(block: string | null): SbAffected[] {
  if (!block) return [];
  const lines = block.split("\n").filter((l) => !/^Affected Product\(s\)$|^Version\(s\)$/i.test(l));
  const out: SbAffected[] = [];
  let product: string | null = null;
  for (const line of lines) {
    const versions = product ? parseVersionCell(product, line) : [];
    if (product && versions.length > 0) {
      out.push(...versions);
      product = null;
    } else {
      product = normalizeProduct(line);
    }
  }
  return out;
}

/**
 * tWAS 는 표에 "9.0" 처럼 계열만 나오고, 조치 구역에 "For V9.0.0.0 through 9.0.5.29:" 로 정확한 범위가 나온다.
 * 그 범위가 있으면 계열 줄을 범위로 바꾼다 (9.0.5.30 처럼 이미 고쳐진 버전을 "해당"으로 보지 않게).
 */
function refineTwasRanges(affected: SbAffected[], remediation: string | null): SbAffected[] {
  if (!remediation) return affected;
  const ranges = [...remediation.matchAll(/For (?:V|Version )(\d+(?:\.\d+){1,3}) through (\d+(?:\.\d+){1,3})/g)];
  return affected.map((a) => {
    if (a.product !== "tWAS" || !a.prefix) return a;
    const hit = ranges.find((m) => m[1] === a.prefix || m[1].startsWith(`${a.prefix}.`));
    return hit ? { ...a, from: hit[1], to: hit[2], label: `${a.prefix} (${hit[1]} – ${hit[2]})` } : a;
  });
}

/** 해당 조건 피처: 조치 구역의 "using the X, Y or Z feature(s)" 와 요약의 "with/when X … enabled" */
function parseFeatures(summary: string | null, remediation: string | null): string[] {
  const found = new Set<string>();
  for (const m of (remediation ?? "").matchAll(/using the ([^:\n]+?) feature/gi)) {
    for (const f of m[1].match(FEATURE_RE) ?? []) found.add(f);
  }
  for (const m of (summary ?? "").matchAll(/(?:with|when) (?:the )?([^.\n]+?)(?: is| are)? enabled/gi)) {
    for (const f of m[1].match(FEATURE_RE) ?? []) found.add(f);
  }
  return [...found];
}

/**
 * IBM 공지 HTML 한 건을 분석한다.
 * 모양이 예상과 다르면 빈 칸이 생길 뿐 예외를 던지지 않는다 → 적재 함수가 제목이 비면 거부하고,
 * 수집 스크립트가 "영향 버전을 읽지 못함" 같은 경고를 남긴다(warnings).
 */
export function parseBulletinHtml(html: string, docNo: string): SbBulletin & { warnings: string[] } {
  const text = htmlToText(html);
  const lines = text.split("\n");
  const warnings: string[] = [];

  // 제목: <title> 의 " - IBM Support" 앞부분. 없으면 본문 첫 "Security Bulletin:" 줄
  const rawTitle = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "";
  let title = htmlToText(rawTitle).replace(/\s*-\s*IBM Support\s*$/i, "").trim();
  if (!title) title = lines.find((l) => /^Security Bulletin:/i.test(l)) ?? "";
  title = title.replace(/\s+/g, " "); // 원문 제목에 공백 두 칸이 섞여 있다 ("Security Bulletin:  IBM …")

  const summary = section(lines, "Summary", after("Summary"));
  const details = section(lines, "Vulnerability Details", after("Vulnerability Details"));
  const affectedBlock = section(lines, "Affected Products and Versions", after("Affected Products and Versions"));
  const remediation = section(lines, "Remediation/Fixes", after("Remediation/Fixes"));
  const workarounds = section(lines, "Workarounds and Mitigations", after("Workarounds and Mitigations"));

  const cves = parseCves(details);
  const affected = refineTwasRanges(parseAffected(affectedBlock), remediation);
  const scores = cves.map((c) => c.cvss).filter((n): n is number => n !== null);
  const kind = /^Security Bulletin/i.test(title) ? "security" : "informational";

  if (kind === "security") {
    if (cves.length === 0) warnings.push("CVE 를 읽지 못함 — 공지 모양 확인 필요");
    if (affected.length === 0) warnings.push("영향 제품·버전을 읽지 못함 — 자동 판정이 '미확인'이 됨");
  }

  const apars = [...new Set((remediation ?? "").match(/\b(?:DT|PH|PI|PK|PM|PQ|IJ|IT)\d{5,6}\b/g) ?? [])];
  const targetFixes = [
    ...new Set(
      [...(remediation ?? "").matchAll(/Fix Pack (\d+(?:\.\d+){2,3}) or later(?: \(targeted availability ([^)]+)\))?/g)].map((m) =>
        m[2] ? `${m[1]} (${m[2]} 예정)` : m[1],
      ),
    ),
  ];

  return {
    vendor: "IBM",
    doc_no: docNo,
    url: bulletinUrl(docNo),
    title,
    kind,
    published_on: publishedOn(lines),
    modified_on: parseIbmDate(valueAfter(lines, "Modified date:")),
    products: [...new Set(affected.map((a) => a.product))],
    summary,
    cves,
    cve_ids: [...new Set(cves.map((c) => c.id).filter((id) => /^CVE-/.test(id)))],
    max_cvss: scores.length ? Math.max(...scores) : null,
    affected,
    features: parseFeatures(summary, remediation),
    apars,
    remediation,
    workarounds,
    target_fixes: targetFixes,
    source: "html",
    raw_text: text.slice(0, 60000), // 재분석용 원문 (너무 길면 자른다)
    warnings,
  };
}

// ── 2. CSAF 목록 ────────────────────────────────────────────────────────

/** IBM 이 WebSphere(tWAS·Liberty) 공지를 CSAF JSON 으로 올리는 폴더 (로그인 필요 없음, 2026-12-16 확인) */
export const CSAF_INDEX_URL = "https://public.dhe.ibm.com/ibmdl/export/pub/software/websphere/automation/bulletins/";

/** 폴더 목록 HTML(아파치 자동 목록) → [{doc_no, date}] (날짜는 파일을 올린 날, YYYY-MM-DD) */
export function parseCsafIndex(html: string): { doc_no: string; date: string | null }[] {
  const out = new Map<string, string | null>();
  for (const m of html.matchAll(/href="(\d{4,10})\.json"[^>]*>[^<]*<\/a>\s*(\d{4}-\d{2}-\d{2})?/g)) {
    out.set(m[1], m[2] ?? null);
  }
  return [...out].map(([doc_no, date]) => ({ doc_no, date }));
}

/** 번호 파일(추가번호.txt) 읽기: 줄마다 번호나 공지 주소. # 뒤는 설명. 번호만 골라 돌려준다 */
export function parseDocNoList(text: string): string[] {
  const out = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    const m = /node\/(\d{4,10})/.exec(line) ?? /^(\d{4,10})$/.exec(line);
    if (m) out.add(m[1]);
  }
  return [...out];
}

// ── 3. 버전 비교 ────────────────────────────────────────────────────────

/** "26.0.0.10" → [26,0,0,10]. 숫자와 점이 아니면 null */
export function parseVersion(v: string | null | undefined): number[] | null {
  if (!v || !/^\d+(\.\d+){0,3}$/.test(v.trim())) return null;
  return v.trim().split(".").map(Number);
}

/** 두 버전 비교 (자리 수가 달라도 모자란 자리는 0 으로 본다). a<b 음수, 같으면 0, a>b 양수 */
export function compareVersion(a: string, b: string): number {
  const x = parseVersion(a) ?? [];
  const y = parseVersion(b) ?? [];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** 버전 v 가 영향 버전 한 줄 안에 드는가 */
export function inAffected(v: string, a: SbAffected): boolean {
  if (!parseVersion(v)) return false;
  if (a.label === "All" && !a.from && !a.to && !a.prefix) return true;
  if (a.from && a.to) return compareVersion(v, a.from) >= 0 && compareVersion(v, a.to) <= 0;
  if (a.prefix) return v === a.prefix || v.startsWith(`${a.prefix}.`);
  return false;
}

// ── 4. 피처 목록 ────────────────────────────────────────────────────────

/**
 * 붙여 넣은 피처 목록을 배열로. 받는 모양:
 *   - messages.log 줄 그대로: "… CWWKF0012I: 서버가 다음 기능을 설치했습니다. [a-1.0, b-2.0]."
 *   - 쉼표·공백·줄바꿈으로 나눈 목록: "restConnector-2.0, servlet-4.0"
 * CWWKF0012I 줄이 여러 개면 마지막 줄만 쓴다 (서버를 다시 켤 때마다 새 줄이 생기므로 마지막이 지금 상태).
 * 빈 입력이면 null (= 확인 안 함). 대괄호 안이 비어 있으면 빈 배열 (= 확인했는데 피처 없음).
 */
export function parseFeatureList(input: string | null | undefined): string[] | null {
  const s = (input ?? "").trim();
  if (!s) return null;
  const logLines = s.split(/\r?\n/).filter((l) => l.includes("CWWKF0012I"));
  // 로그 줄은 맨 앞에 시각 "[26. 11. 13. 20:54:24:917 KST]" 이 대괄호로 있으므로 CWWKF0012I 뒤의 대괄호만 본다
  // (2026-12-16 시험이 잡은 문제: 시각 대괄호를 피처 목록으로 읽어 0개가 나왔다)
  const target = logLines.length ? logLines[logLines.length - 1].slice(logLines[logLines.length - 1].indexOf("CWWKF0012I")) : s;
  const bracket = /\[([^\]]*)\]/.exec(target);
  const body = bracket ? bracket[1] : target;
  return [...new Set(body.match(FEATURE_RE) ?? [])].sort((a, b) => a.localeCompare(b));
}

// ── 5. 자동 판정 ────────────────────────────────────────────────────────

const HOW_FEATURES =
  "서버의 messages.log 에서 마지막 CWWKF0012I 줄(실제로 켜진 피처 전체 — 다른 피처가 자동으로 켠 것 포함)을 찾아 " +
  "'보안공지 › 판정용 서버'에 붙여 넣으면 다시 판정됩니다. 예: grep CWWKF0012I <서버>/logs/messages.log | tail -1";

/** 공지의 조치 요약 한 줄 (해당일 때 확인 방법 칸에 넣는다) */
function actionHint(b: Pick<SbBulletin, "apars" | "target_fixes">): string {
  const parts: string[] = [];
  if (b.apars.length) {
    parts.push(
      `iFix(${b.apars.join(", ")}) 다운로드 페이지에서 이 버전용 iFix 가 있는지 확인 — IBM 은 최신·최근 분기 픽스팩용 iFix 만 내므로 없으면 먼저 픽스팩을 올린다`,
    );
  }
  if (b.target_fixes.length) parts.push(`근본 해결: ${b.target_fixes.join(", ")}`);
  return parts.join(" / ") || "공지 원문의 조치(Remediation) 확인";
}

/**
 * 공지 1건 × 서버 1대 판정. 순서:
 *   1. 공지에서 영향 제품을 못 읽음 → 미확인
 *   2. 서버 제품이 공지 대상이 아님 → 해당 없음 (근거: 제품)
 *   3. 서버 버전이 없음 → 미확인
 *   4. 버전이 영향 범위 밖 → 해당 없음 (근거: 버전)
 *   5. Liberty 이고 공지에 피처 조건이 있음 → 피처 목록 없음: 미확인 / 겹침: 해당 / 안 겹침: 해당 없음 (근거: 확인일의 목록)
 *   6. 그 밖 → 해당 (버전으로 판정)
 */
export function judgeServer(
  b: Pick<SbBulletin, "affected" | "features" | "apars" | "target_fixes"> & { title?: string },
  s: Pick<SbServer, "product" | "version" | "features" | "features_checked_on" | "check_method">,
): { status: SbStatus; reason: string; how_to_check: string | null } {
  if (b.affected.length === 0) {
    return { status: "unknown", reason: "공지에서 영향 제품·버전을 읽지 못했습니다.", how_to_check: "공지 원문의 Affected Products and Versions 를 보고 사람이 판정" };
  }
  const ranges = b.affected.filter((a) => a.product === s.product);
  if (ranges.length === 0) {
    const targets = [...new Set(b.affected.map((a) => SB_PRODUCT_LABEL[a.product] ?? a.product))].join(", ");
    return { status: "not_affected", reason: `대상 제품이 아님 (공지 대상: ${targets})`, how_to_check: null };
  }
  const label = ranges.map((a) => a.label).join(", ");
  if (!s.version || !parseVersion(s.version)) {
    return { status: "unknown", reason: `서버 버전이 등록되지 않았습니다 (영향 범위: ${label}).`, how_to_check: "판정용 서버에 정확한 버전(예: 26.0.0.10)을 입력" };
  }
  if (!ranges.some((a) => inAffected(s.version!, a))) {
    return { status: "not_affected", reason: `버전 ${s.version} 은 영향 범위(${label}) 밖`, how_to_check: null };
  }
  // Java SDK 공지: 갈림길은 WAS 버전이 아니라 서버가 쓰는 Java SDK 의 수준이다 → 버전이 범위 안이어도 Java 를 봐야 판정된다
  if (isJavaSdkBulletin(b)) {
    return {
      status: "unknown",
      reason: `버전 ${s.version} 은 영향 범위(${label}) 안. Java SDK 공지라 서버가 쓰는 Java 수준을 확인해야 판정됩니다`,
      how_to_check: `서버의 java -version (또는 <WAS>/java/bin/java -version) 결과를 공지 조치의 SDK 수준과 비교. ${actionHint(b)}`,
    };
  }
  if (s.product === "Liberty" && b.features.length > 0) {
    const cond = b.features.join(", ");
    if (s.features === null) {
      return { status: "unknown", reason: `버전 ${s.version} 은 영향 범위 안. 대상 피처(${cond}) 사용 여부 미확인`, how_to_check: HOW_FEATURES };
    }
    const on = new Set(s.features.map((f) => f.toLowerCase()));
    const hit = b.features.filter((f) => on.has(f.toLowerCase()));
    const when = [s.features_checked_on && `확인 ${s.features_checked_on}`, s.check_method].filter(Boolean).join(", ");
    if (hit.length) {
      return { status: "affected", reason: `버전 ${s.version} + 켜진 피처 중 ${hit.join(", ")}${when ? ` (${when})` : ""}`, how_to_check: actionHint(b) };
    }
    return {
      status: "not_affected",
      reason: `켜진 피처 목록${when ? `(${when})` : ""}에 대상 피처(${cond})가 없음`,
      how_to_check: "피처를 새로 켜면 다시 확인 (서버 설정이 바뀌면 판정용 서버의 피처 목록을 갱신)",
    };
  }
  return {
    status: "affected",
    reason: `버전 ${s.version} 이 영향 범위(${label}) 안${s.product === "Liberty" ? " (피처 조건 없음)" : " (버전으로 판정)"}`,
    how_to_check: actionHint(b),
  };
}

/** Java SDK(IBM SDK·Semeru) 공지인가 — 제목으로 판단 */
export function isJavaSdkBulletin(b: { title?: string }): boolean {
  return /\bJava\b.*\b(SDK|Runtime)\b|Semeru/i.test(b.title ?? "");
}

/** 공지 대상 제품이 고객사 제품 칸(customers.products: WAS, Jennifer …)과 겹치는가 — 서버 미등록 고객사를 "미확인"으로 올릴지 판단 */
function customerMayUse(customerProducts: string[], bulletinProducts: string[]): boolean {
  const ibm = bulletinProducts.some((p) => ["Liberty", "tWAS", "IHS", "Java"].includes(p));
  return ibm && customerProducts.some((p) => /was|websphere|liberty|ihs/i.test(p));
}

/**
 * 공지 여러 건 × 서버 전체 → 자동 판정 줄 목록.
 *   - 서버가 등록된 고객사: 서버마다 judgeServer
 *   - 서버가 없지만 고객사 제품 칸에 WAS 계열이 있는 계약 중 고객사: 고객사 전체 "미확인" (판정용 서버 미등록)
 *   - 안내 공지(informational)는 판정하지 않는다
 */
export function judgeAll(
  bulletins: (Pick<SbBulletin, "kind" | "products" | "affected" | "features" | "apars" | "target_fixes"> & { id: string; title?: string })[],
  servers: SbServer[],
  customers: { id: string; products: string[]; status: string }[],
): SbVerdictRow[] {
  const rows: SbVerdictRow[] = [];
  const withServers = new Set(servers.map((s) => s.customer_id));
  for (const b of bulletins) {
    if (b.kind !== "security") continue;
    for (const s of servers) {
      rows.push({ bulletin_id: b.id, customer_id: s.customer_id, server_id: s.id, ...judgeServer(b, s) });
    }
    for (const c of customers) {
      if (c.status !== "active" || withServers.has(c.id) || !customerMayUse(c.products, b.products)) continue;
      rows.push({
        bulletin_id: b.id,
        customer_id: c.id,
        server_id: null,
        status: "unknown",
        reason: `판정용 서버 미등록 (고객사 제품: ${c.products.join(", ")})`,
        how_to_check: "'보안공지 › 판정용 서버'에 이 고객사의 서버(제품·버전·켜진 피처)를 등록하면 자동 판정됩니다",
      });
    }
  }
  return rows;
}

/** 고객사 한 곳의 요약 판정: 해당이 하나라도 있으면 해당, 아니면 미확인이 있으면 미확인, 모두 해당 없음이면 해당 없음 */
export function customerStatus(statuses: string[]): SbStatus | null {
  if (statuses.length === 0) return null;
  if (statuses.includes("affected")) return "affected";
  if (statuses.includes("unknown")) return "unknown";
  return "not_affected";
}

// ── 6. 목록 화면 주소 ───────────────────────────────────────────────────

export type SbQuery = { q?: string; product?: string; cvss?: string; affected?: string };

/** 목록 조건 → 주소. 바꿀 값(patch)을 덮어쓴다. 빈 값은 주소에서 뺀다 */
export function sbHref(query: SbQuery, patch: Partial<SbQuery> = {}): string {
  const merged = { ...query, ...patch };
  const params = new URLSearchParams();
  for (const k of ["q", "product", "cvss", "affected"] as const) {
    const v = merged[k];
    if (v) params.set(k, v);
  }
  const s = params.toString();
  return s ? `/security?${s}` : "/security";
}

/** 목록 필터 (DB 에서 다 읽은 뒤 화면에서 거른다 — 공지는 하루 몇 건이라 많지 않다) */
export function filterBulletins<
  T extends { title: string; ko_title?: string; doc_no: string; cve_ids: string[]; products: string[]; max_cvss: number | null; affected_count: number },
>(list: T[], q: SbQuery): T[] {
  const words = (q.q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const min = q.cvss ? Number(q.cvss) : null;
  return list.filter((b) => {
    if (q.product && !b.products.includes(q.product)) return false;
    if (min !== null && (b.max_cvss === null || b.max_cvss < min)) return false;
    if (q.affected === "1" && b.affected_count === 0) return false;
    const hay = `${b.ko_title ?? ""} ${b.title} ${b.doc_no} ${b.cve_ids.join(" ")}`.toLowerCase(); // 한글 제목으로도 찾는다
    return words.every((w) => hay.includes(w));
  });
}

// ── 한글 제목·CVSS 등급 (화면 표시용) ─────────────────────────────────────
//
// IBM 공지 제목은 영어로 길어서("Security Bulletin: IBM WebSphere Application Server Liberty is affected by …")
// 목록에서 무슨 공지인지 바로 알기 어렵다. 그래서 화면은 한글 제목을 크게, 영문 원제목을 그 아래 작게 보여 준다.
// 한글 제목은 번역기가 아니라 공지 안의 값(제품·원인 구성요소·CWE)으로 규칙에 따라 만든다 → 틀린 번역이 생기지 않고,
// 규칙에 없는 경우에는 "보안 취약점" 처럼 뭉뚱그려 쓴다(추측하지 않음). 사람이 고친 제목(title_ko)이 있으면 그것을 쓴다.

/** CWE 번호 → 한글 이름 (자주 나오는 것만. 없는 번호는 제목 낱말로 한 번 더 찾고, 그래도 없으면 "보안 취약점") */
export const CWE_KO: Record<number, string> = {
  20: "입력값 검증 미흡",
  22: "경로 조작",
  59: "링크 따라가기",
  74: "주입",
  77: "명령 주입",
  78: "OS 명령 주입",
  79: "크로스 사이트 스크립팅(XSS)",
  89: "SQL 주입",
  90: "LDAP 주입",
  91: "XML 주입",
  94: "코드 주입",
  113: "HTTP 응답 분할",
  117: "로그 주입",
  119: "메모리 범위 밖 접근",
  125: "메모리 범위 밖 읽기",
  190: "정수 오버플로",
  200: "정보 노출",
  209: "오류 메시지 정보 노출",
  250: "불필요한 권한으로 실행",
  269: "권한 관리 미흡",
  284: "접근 통제 미흡",
  285: "권한 검사 미흡",
  287: "인증 우회",
  295: "인증서 검증 미흡",
  306: "인증 없이 중요 기능 실행",
  311: "중요 정보 암호화 누락",
  319: "중요 정보 평문 전송",
  327: "취약한 암호 알고리즘",
  352: "요청 위조(CSRF)",
  362: "경쟁 상태",
  384: "세션 고정",
  400: "자원 고갈(서비스 거부)",
  401: "메모리 누수",
  416: "해제된 메모리 사용",
  434: "위험한 파일 업로드",
  444: "HTTP 요청 밀반입",
  476: "널 포인터 역참조",
  502: "신뢰할 수 없는 데이터 역직렬화",
  532: "로그 정보 노출",
  601: "오픈 리다이렉트",
  611: "XML 외부 개체 참조(XXE)",
  613: "세션 만료 미흡",
  639: "권한 없는 객체 접근",
  668: "부적절한 자원 노출",
  674: "무한 재귀(서비스 거부)",
  693: "보호 기능 우회",
  732: "부적절한 권한 설정",
  770: "자원 제한 없음(서비스 거부)",
  776: "XML 개체 확장(서비스 거부)",
  787: "메모리 범위 밖 쓰기",
  798: "하드코딩된 인증 정보",
  862: "권한 검사 누락",
  863: "권한 검사 오류",
  918: "서버 측 요청 위조(SSRF)",
  1021: "클릭재킹",
  1333: "정규식 서비스 거부(ReDoS)",
};

/** CWE 가 없거나 사전에 없을 때 제목 낱말로 찾는 표 (위에서부터 먼저 맞는 것) */
const TITLE_KIND_KO: [RegExp, string][] = [
  [/denial of service/i, "서비스 거부"],
  [/cross[- ]site scripting/i, "크로스 사이트 스크립팅(XSS)"],
  [/request forgery/i, "요청 위조"],
  [/XML external entity|XXE/i, "XML 외부 개체 참조(XXE)"],
  [/remote code execution|arbitrary code/i, "원격 코드 실행"],
  [/sensitive information|information disclosure/i, "정보 노출"],
  [/spoofing/i, "스푸핑"],
  [/security (?:restrictions )?bypass|bypass/i, "보안 우회"],
  [/privilege escalation|elevat/i, "권한 상승"],
  [/directory traversal|path traversal/i, "경로 조작"],
  [/injection/i, "주입"],
];

/** 제목에 쓰는 짧은 제품 이름 (tWAS → "WAS") */
const PRODUCT_SHORT: Record<string, string> = { tWAS: "WAS", Liberty: "Liberty", IHS: "IHS", Java: "Java" };
const PRODUCT_ORDER = ["tWAS", "Liberty", "IHS", "Java"];

const MONTH_KO: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6,
  july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
};

/** "CWE-209: Generation of …" → 209. 숫자가 없으면 null */
function cweNumber(cwe: string | null | undefined): number | null {
  const m = /CWE-(\d+)/i.exec(cwe ?? "");
  return m ? Number(m[1]) : null;
}

/** 제목에서 원인 구성요소 이름을 뽑는다. "… due to Apache James Mime4J (CVE…)" → "Mime4J", "Vulnerability in Apache Commons affects …" → "Commons" */
export function titleComponent(title: string): string | null {
  const t = title.replace(/^Security Bulletin:\s*/i, "");
  const m =
    /\bdue to (?:the use of )?(.+?)\s*(?:\(CVE|$)/i.exec(t) ?? /\bVulnerabilit(?:y|ies) in (.+?) (?:affects?|in)\b/i.exec(t);
  if (!m) return null;
  let c = m[1].trim().replace(/[®™]/g, "");
  if (/\b(19|20)\d{2} CPU\b/i.test(c) || /^(a|an|the)\b/i.test(c)) return null; // "October 2026 CPU" 는 구성요소가 아니다
  c = c.replace(/^(?:Apache\s+)?(?:James\s+)?/i, "").replace(/^IBM\s+/i, "").trim();
  return c && c.length <= 40 ? c : null;
}

/**
 * 자동 한글 제목. 예:
 *   7300776 → "Liberty: Mime4J 자원 제한 없음(서비스 거부)"
 *   7300800 → "WAS·Liberty: 서버 측 요청 위조(SSRF)"
 *   7298902 → "WAS·Liberty: IBM Java SDK 여러 취약점 (2026년 10월 CPU)"
 * 인자: 공지의 제목·제품·CVE(CWE)·종류. 돌려주는 값: 한 줄 한글 제목.
 */
export function koreanTitle(b: { title: string; products: string[]; cves: Pick<SbCve, "cwe">[]; kind?: string }): string {
  const prods = PRODUCT_ORDER.filter((p) => b.products.includes(p) && p !== "Java").map((p) => PRODUCT_SHORT[p]);
  const head = prods.length ? `${prods.join("·")}: ` : "";

  // Java SDK 분기 공지 (Oracle CPU 묶음) — 취약점이 수십 개라 종류 대신 "여러 취약점"과 분기를 쓴다
  if (isJavaSdkBulletin(b)) {
    const cpu = /\b(January|April|July|October)\s+((?:19|20)\d{2})\s+CPU\b/i.exec(b.title);
    const when = cpu ? ` (${cpu[2]}년 ${MONTH_KO[cpu[1].toLowerCase()]}월 CPU)` : "";
    return `${head}IBM Java SDK 여러 취약점${when}`;
  }

  if (b.kind && b.kind !== "security") return `${head}안내 공지`;

  // 취약점 종류: 공지 안 CWE 의 종류 수로 정한다 (1개 → 그 이름, 2개 이상 → "여러 취약점")
  const nums = [...new Set(b.cves.map((c) => cweNumber(c.cwe)).filter((n): n is number => n !== null))];
  let kindKo: string | null = null;
  if (nums.length === 1) kindKo = CWE_KO[nums[0]] ?? null;
  else if (nums.length > 1) kindKo = "여러 취약점";
  if (!kindKo) kindKo = TITLE_KIND_KO.find(([re]) => re.test(b.title))?.[1] ?? (/multiple vulnerabilities/i.test(b.title) ? "여러 취약점" : "보안 취약점");

  const comp = titleComponent(b.title);
  return `${head}${comp ? `${comp} ` : ""}${kindKo}`;
}

/** 화면에 보일 한글 제목: 사람이 고친 제목 → 없으면 자동 제목 */
export function displayKoreanTitle(b: Parameters<typeof koreanTitle>[0] & { title_ko?: string | null }): string {
  return b.title_ko?.trim() || koreanTitle(b);
}

/** CVSS v3 등급 (FIRST 기준): 9.0~ 긴급, 7.0~ 높음, 4.0~ 보통, 0.1~ 낮음, 0 없음 */
export function cvssLevel(score: number | null | undefined): { key: "critical" | "high" | "medium" | "low" | "none"; label: string } | null {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  if (score >= 9) return { key: "critical", label: "긴급" };
  if (score >= 7) return { key: "high", label: "높음" };
  if (score >= 4) return { key: "medium", label: "보통" };
  if (score > 0) return { key: "low", label: "낮음" };
  return { key: "none", label: "없음" };
}

// ── 수집 상태 (화면 위쪽 "마지막 확인", 2026-12-18) ─────────────────────────

/** 화면 "최근 IBM 알림" 한 줄 (DB security_mail_items, 2026-12-18). 메일 분류 스크립트가 넣는다. */
export type SbMailItem = {
  id: string;
  url: string;
  received_at: string;
  kind: string; // bulletin | ifix | info
  category: string; // 메일 링크 앞머리 원문 (Downloads and drivers, Fixes …)
  title: string; // 영문 원제목 (화면에서는 한글 제목 아래 작게)
  title_ko: string | null; // 메일 저장 예약 작업이 쓴 한 줄 한글 요약 (없으면 null)
  apar: string | null;
  doc_no: string | null; // 관련 보안공지 문서 번호 (없으면 null)
  brief: SbBrief | null; // 한글 정리 (내용·올린 이유·할 일). 아직 없으면 null
};

/**
 * 알림 한 줄과 관련된 보안공지 번호. 자동으로 이은 것(doc_no)이 먼저, 한글 정리에 적힌 것(brief.docs)이 다음.
 * 왜 둘을 합치나: 메일 글자에 APAR 가 없는 수정본(RestEasy·SIP 등)은 자동으로 못 잇고, 문서 원문을 읽어야 알 수 있다.
 */
export function mailRelatedDocs(it: Pick<SbMailItem, "doc_no" | "brief">): string[] {
  return [...new Set([...(it.doc_no ? [it.doc_no] : []), ...(it.brief?.docs ?? [])])];
}

/** 한글 정리가 아직 없을 때 상세 화면에 보일 종류 설명. 문서 내용을 짐작하지 않고 "이런 종류의 알림"이라고만 말한다 */
export function mailKindHelp(kind: string): string {
  if (kind === "bulletin") return "IBM이 제품의 보안 취약점을 알리는 공지입니다. 시스템에 수집되면 고객사별 해당 여부가 판정됩니다.";
  if (kind === "ifix") return "IBM이 수정 파일(iFix·설치 파일)을 새로 올리거나 고쳤을 때 오는 알림입니다.";
  return "IBM이 기술 문서나 공지를 새로 올리거나 고쳤을 때 오는 알림입니다. 보안공지가 아닙니다.";
}

// IBM Java SDK 설치 파일의 플랫폼 이름 → 짧은 한글 표기. 메일 글자 그대로(2026-12-19 메일로 확인). 표에 없으면 원문 그대로 쓴다
const SDK_PLATFORM: Record<string, string> = {
  "linux 64-bit on zseries": "Linux zSeries",
  "linux 64-bit on intel/ amd": "Linux x86-64",
  "linux 64-bit on intel/amd": "Linux x86-64",
  "linux on power pc 64 little endian": "Linux POWER LE",
  "windows 64-bit": "Windows 64비트",
  "z/os": "z/OS",
  "aix 64-bit on pseries": "AIX",
  "all platforms": "전체 플랫폼",
};

/**
 * "최근 IBM 알림" 한 줄의 한글 제목 (2026-12-20).
 * 왜: 2026-12-16 결정 — IBM 영문 제목은 화면에 한글을 주요 제목으로, 그 밑에 영문 원제목을 둔다 (CLAUDE.md "결정된 사항").
 * 만드는 순서 (번역기를 쓰지 않고, 틀릴 수 있는 추측은 하지 않는다)
 *   보안공지: 시스템에 들어온 공지의 한글 제목(relatedKo) → 저장 파일의 한글 요약(title_ko) → "IBM 보안공지 (시스템 반영 전)"
 *   수정본:   관련 공지가 있으면 "수정본 <APAR> — <공지 한글 제목>" → 한글 요약 → 파일 이름 규칙(Java SDK·Semeru·WAS iFix) → "수정본 <APAR>" / "IBM 수정 파일"
 *   안내:     한글 요약 → "IBM 안내 문서"
 * 인자: it — 알림 한 줄, relatedKo — 관련 보안공지의 한글 제목 (없으면 null)
 * 돌려주는 값: 화면에 크게 보일 한글 제목
 */
export function koreanMailTitle(
  it: Pick<SbMailItem, "kind" | "title" | "apar"> & { category?: string; title_ko?: string | null },
  relatedKo: string | null = null,
): string {
  const ko = it.title_ko?.replace(/\s+/g, " ").trim() || null;
  if (it.kind === "bulletin") return relatedKo || ko || "IBM 보안공지 (시스템 반영 전)";
  if (it.kind !== "ifix") return ko || "IBM 안내 문서";

  if (relatedKo) return `수정본${it.apar ? ` ${it.apar}` : ""} — ${relatedKo}`;
  if (ko) return ko;
  // IBM SDK, Java(TM) Technology Edition, Version 8.0.8.76 for Linux 64-bit on Intel/ AMD, packaged as …
  const sdk = /IBM SDK, Java\(TM\) Technology Edition, Version ([\d.]+) for (.+?), packaged as/i.exec(it.title);
  if (sdk) {
    const p = sdk[2].trim();
    return `IBM Java SDK ${sdk[1]} 설치 파일 (${SDK_PLATFORM[p.toLowerCase()] ?? p})`;
  }
  // IBM Semeru Runtime Certified Edition Version 17 for WebSphere Liberty using Installation Manager
  const semeru = /Semeru Runtime Certified Edition Version (\d+)/i.exec(it.title);
  if (semeru) return `IBM Semeru Runtime ${semeru[1]} 설치 파일 (Liberty용)`;
  // 9.0.5.29-WS-WAS-IFDT509945 — Fix Central 의 WAS iFix 파일 이름
  const was = /^(\d+\.\d+\.\d+\.\d+)-WS-WAS-IF([A-Z]{2}\d{5,7})/i.exec(it.title);
  if (was) return `WAS ${was[1]} 수정본 ${was[2].toUpperCase()}`;
  return it.apar ? `수정본 ${it.apar}` : "IBM 수정 파일";
}

/** 종류 이름표. 모르는 값은 "안내"로 (보안공지로 잘못 보이지 않게) */
export function sbMailKindLabel(kind: string): { label: string; tone: "red" | "blue" | "slate" } {
  if (kind === "bulletin") return { label: "보안공지", tone: "red" };
  if (kind === "ifix") return { label: "수정본", tone: "blue" };
  return { label: "안내", tone: "slate" };
}

// 화면에 처음부터 펼쳐 보일 줄 수. 나머지는 "더 보기"로 접는다 (목록 위쪽을 너무 차지하지 않게)
export const SB_MAIL_VISIBLE = 6;

export type SbCollectRun = { ran_at: string; source: string; ok: boolean; new_count: number; summary: string };

// 매일 08:30 에 돌고 실패하면 10분 간격으로 3번 더 하므로, 마지막 성공이 이보다 오래되면 하루를 건너뛴 것이다
export const SB_STALE_HOURS = 36;

export type SbCollectStatus = {
  level: "ok" | "warn" | "none";
  lastOk: SbCollectRun | null; // 마지막 성공한 수집
  lastMail: SbCollectRun | null; // 마지막 메일 분류
  message: string | null; // 경고 문구 (level 이 warn·none 일 때)
};

/**
 * 수집 기록으로 화면에 보일 상태를 정한다.
 * 인자: runs — 최근 기록(새것부터, collect·mail 섞여 있어도 된다), now — 지금 시각(밀리초)
 * 판단: 수집 기록이 없음 → none / 가장 최근 수집이 실패 → warn(실패 요약) / 마지막 성공이 36시간보다 오래됨 → warn / 그 밖 ok
 */
export function collectStatus(runs: SbCollectRun[], now: number): SbCollectStatus {
  const collects = runs.filter((r) => r.source === "collect");
  const lastOk = collects.find((r) => r.ok) ?? null;
  const lastMail = runs.find((r) => r.source === "mail") ?? null;
  if (!collects.length) {
    return { level: "none", lastOk, lastMail, message: "아직 수집 기록이 없습니다. 매일 자동 수집(작업 스케줄러 TaemsSecurityBulletinDaily)이 돌았는지 확인하세요." };
  }
  if (!collects[0].ok) {
    return { level: "warn", lastOk, lastMail, message: `가장 최근 수집이 실패했습니다: ${collects[0].summary}` };
  }
  const hours = (now - new Date(lastOk!.ran_at).getTime()) / 3_600_000;
  if (hours > SB_STALE_HOURS) {
    return {
      level: "warn",
      lastOk,
      lastMail,
      message: `마지막 수집이 ${Math.floor(hours / 24)}일 넘게 지났습니다. 노트북이 꺼져 있었거나 인터넷이 끊겼을 수 있습니다. 작업 스케줄러 TaemsSecurityBulletinDaily 와 .import\\bulletins\\logs 를 확인하세요.`,
    };
  }
  return { level: "ok", lastOk, lastMail, message: null };
}
