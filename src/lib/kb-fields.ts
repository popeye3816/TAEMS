// 지식베이스 표시용 상수와 순수 함수 (서버·클라이언트 양쪽에서 사용, DB 접속 없음)
//
// 값 목록을 바꿀 때는 아래 세 곳을 같이 고친다. 하나만 고치면 저장할 때 DB가 거부한다.
//   1. 이 파일
//   2. supabase/migrations/20261129000000_kb_taxonomy.sql 의 check 조건 (새 마이그레이션으로)
//   3. scripts/import/worklog.py 의 KB_CATEGORIES / KB_TOPICS
//
// 시험: npm run test:kb  (scripts/tests/kb-fields.test.mjs)

// ── 분류(제품) ──────────────────────────────────────────────────────────
// 화면 왼쪽 목록에 이 순서대로 나온다. 우리 팀이 주로 지원하는 제품을 앞에 둔다.
export const KB_CATEGORIES = ["WebSphere", "Liberty", "IHS", "JENNIFER", "OS", "DB", "네트워크", "보안", "기타"] as const;
export type KbCategory = (typeof KB_CATEGORIES)[number];

// 분류 이름만으로는 범위가 헷갈리는 것에 붙이는 설명 (작성 화면의 도움말, 목록의 말풍선)
export const KB_CATEGORY_HINT: Record<KbCategory, string> = {
  WebSphere: "WebSphere Application Server ND·Base (전통 WAS)",
  Liberty: "WebSphere Liberty·Open Liberty, UniOps",
  IHS: "IBM HTTP Server, 웹서버 플러그인(plugin-cfg.xml)",
  JENNIFER: "APM 제니퍼 (에이전트·데이터서버·뷰서버)",
  OS: "AIX·Linux·Windows 설정과 명령",
  DB: "데이터소스·JDBC, Oracle·DB2·PostgreSQL 등",
  네트워크: "방화벽·포트·DNS·L4",
  보안: "취약점 조치, 계정·권한 (인증서 작업은 제품 분류 + 주제 '인증서·보안')",
  기타: "위에 없는 것",
};

// ── 주제 ────────────────────────────────────────────────────────────────
export const KB_TOPICS = ["설치·구성", "장애 해결", "성능·튜닝", "인증서·보안", "운영·점검", "이전·패치", "개념", "기타"] as const;
export type KbTopic = (typeof KB_TOPICS)[number];

// ── 종류 ────────────────────────────────────────────────────────────────
// case: 증상·원인·해결 세 칸 / guide: 본문 하나 / basic: 본문 하나 + 읽는 순서(학습용)
export const KB_KINDS = ["case", "guide", "basic"] as const;
export type KbKind = (typeof KB_KINDS)[number];

export const KB_KIND_LABEL: Record<KbKind, string> = { case: "문제 해결 사례", guide: "가이드", basic: "기본기" };
// 목록의 탭처럼 좁은 곳에 쓰는 짧은 이름
export const KB_KIND_SHORT: Record<KbKind, string> = { case: "사례", guide: "가이드", basic: "기본기" };
export const KB_KIND_HINT: Record<KbKind, string> = {
  case: "증상·원인·해결",
  guide: "작업 절차·설정 방법",
  basic: "엔지니어가 알아야 할 기초, 읽는 순서 지정",
};
export const KB_STATUS_LABEL: Record<string, string> = { draft: "초안", published: "게시" };

// 목록 한 쪽에 보여 주는 글 수
export const KB_PAGE_SIZE = 30;

/** 값이 목록에 있으면 그 값을, 없으면 undefined 를 돌려준다. 주소창에서 온 값을 그대로 믿지 않기 위해 쓴다. */
export function oneOf<T extends string>(list: readonly T[], v: string | null | undefined): T | undefined {
  return (list as readonly string[]).includes(v ?? "") ? (v as T) : undefined;
}

/**
 * 태그 입력("OOM, heapdump #힙")을 배열로 바꾼다.
 * 쉼표·#·공백으로 나누고, 같은 태그는 한 번만, 최대 20개.
 */
export function parseTags(v: string | null | undefined) {
  return [...new Set((v ?? "").split(/[,#\s]+/).map((t) => t.trim()).filter(Boolean))].slice(0, 20);
}

/**
 * 읽는 순서 입력을 숫자로 바꾼다. 1~999 의 정수만 받고, 그 밖(빈칸·글자·0·음수·소수)은 null.
 * DB의 check 조건(1~999)과 같다.
 */
export function parseLearnOrder(v: string | null | undefined): number | null {
  const s = (v ?? "").trim();
  if (!/^\d{1,3}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1 ? n : null;
}

// ── 목록 주소 만들기 ────────────────────────────────────────────────────

export type KbQuery = {
  q?: string; // 검색어
  category?: string; // 분류(제품)
  topic?: string; // 주제
  kind?: string; // 종류
  status?: string; // draft | published
  page?: number; // 1부터
};

/**
 * 목록 화면 주소(/kb?…)를 만든다.
 * 인자: base — 지금 걸려 있는 조건, patch — 바꿀 조건 (값이 undefined 면 그 조건을 뺀다)
 * 규칙: 분류를 바꾸면 주제는 지운다(다른 제품의 주제가 남아 0건이 되는 것을 막음).
 *       쪽 번호는 patch 에 직접 주지 않는 한 1쪽으로 돌아간다(조건이 바뀌면 처음부터 봐야 하므로).
 */
export function kbHref(base: KbQuery, patch: KbQuery = {}): string {
  const next: KbQuery = { ...base, ...patch, page: patch.page };
  if ("category" in patch && patch.category !== base.category && !("topic" in patch)) next.topic = undefined;
  const sp = new URLSearchParams();
  for (const key of ["q", "category", "topic", "kind", "status"] as const) {
    const v = next[key];
    if (v) sp.set(key, v);
  }
  if (next.page && next.page > 1) sp.set("page", String(next.page));
  const s = sp.toString();
  return s ? `/kb?${s}` : "/kb";
}

// ── 본문 목차 ───────────────────────────────────────────────────────────

/**
 * 제목 글자로 화면 안 이동용 이름(id)을 만든다. 한글은 그대로 두고 공백은 - 로, 기호는 뺀다.
 * 예: "2. 설치 (Linux)" → "2-설치-linux"
 */
export function headingId(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[`*_~[\]()<>]/g, "") // 마크다운 꾸밈 기호
      .replace(/[^\p{L}\p{N}]+/gu, "-") // 글자·숫자가 아닌 것은 모두 -
      .replace(/^-+|-+$/g, "") || "section"
  );
}

export type TocItem = { level: 2 | 3; text: string; id: string };

/**
 * 마크다운 본문에서 ## 와 ### 제목을 뽑아 목차를 만든다.
 * - 코드 블록(``` … ```) 안의 # 은 제목이 아니므로 건너뛴다 (셸 주석이 목차에 들어가는 것을 막음).
 * - 같은 제목이 두 번 나오면 두 번째부터 -2, -3 을 붙여 이름이 겹치지 않게 한다.
 * 본문을 그리는 쪽(components/markdown.tsx)도 같은 순서로 같은 이름을 붙이므로 목차를 누르면 그 제목으로 간다.
 */
export function extractToc(markdown: string | null | undefined): TocItem[] {
  const out: TocItem[] = [];
  const seen = new Map<string, number>();
  let inCode = false;
  for (const line of (markdown ?? "").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;
    const m = /^(#{2,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!m) continue;
    const text = m[2].replace(/[`*_~]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
    if (!text) continue;
    out.push({ level: m[1].length as 2 | 3, text, id: uniqueId(headingId(text), seen) });
  }
  return out;
}

/** 이름이 처음이면 그대로, 이미 쓴 이름이면 -2, -3 … 을 붙여 돌려준다. seen 에 쓴 횟수를 적어 둔다. */
export function uniqueId(id: string, seen: Map<string, number>): string {
  const n = (seen.get(id) ?? 0) + 1;
  seen.set(id, n);
  return n === 1 ? id : `${id}-${n}`;
}

// ── 평문 속 코드 표시 ───────────────────────────────────────────────────

export type TextPart = { code: boolean; text: string };

/**
 * 평문(사례의 증상·원인·해결)을 "보통 글"과 "`백틱으로 감싼 코드`"로 나눈다.
 * 왜 마크다운으로 그리지 않나: 이 칸들은 평문으로 입력받아 왔고, 가린 값 표시(<IP>, <메일>)를
 * 마크다운이 HTML 태그로 알고 지워 버리기 때문이다. 그래서 백틱 코드만 골라 꾸민다.
 * 줄을 넘는 백틱은 짝이 안 맞는 것으로 보고 건드리지 않는다.
 */
export function splitInlineCode(text: string): TextPart[] {
  const out: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    if (m.index > last) out.push({ code: false, text: text.slice(last, m.index) });
    out.push({ code: true, text: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ code: false, text: text.slice(last) });
  return out;
}

// ── 날짜 표시 ───────────────────────────────────────────────────────────

/** ISO 시각을 한국 날짜(YYYY-MM-DD)로. 서버가 UTC 라서 slice(0,10) 을 쓰면 오전 9시 전 글이 하루 앞당겨진다. */
export function kstDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(iso));
}

/**
 * 출처에서 작업한 날을 꺼낸다. 작업일지에서 가져온 글의 출처는 "작업일지 2026-11-05 제목" 모양이다.
 * 돌려주는 값: "2026-11-05" 또는 null (작업일지 글이 아니거나 날짜가 없을 때)
 */
export function workDateOf(sourceNote: string | null | undefined): string | null {
  const m = /^작업일지 (\d{4}-\d{2}-\d{2})(?:\s|$)/.exec(sourceNote ?? "");
  return m ? m[1] : null;
}

export type KbDates = {
  registered: string; // 지식베이스에 등록한 날 (created_at)
  updated: string | null; // 마지막으로 고친 날 — 등록한 날과 같으면 null (같은 날짜를 두 번 보이지 않게)
  worked: string | null; // 실제 작업한 날 (작업일지 글만)
};

/**
 * 글 하나의 날짜 세 가지를 화면에 보일 모양으로 정리한다.
 * 인자: a — created_at, updated_at, source_note 를 가진 글
 */
export function kbDates(a: { created_at: string; updated_at: string; source_note?: string | null }): KbDates {
  const registered = kstDate(a.created_at);
  const updated = kstDate(a.updated_at);
  return { registered, updated: updated && updated !== registered ? updated : null, worked: workDateOf(a.source_note) };
}
