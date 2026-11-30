// 릴리즈 노트 화면·적재 스크립트가 함께 쓰는 순수 함수와 표시용 상수 (DB 접속 없음)
//
// 쓰는 곳
//   - 화면: src/app/(app)/kb/releases/page.tsx
//   - 적재: scripts/import/releasenotes-load.mjs (validateReleaseFile 로 원천 파일을 먼저 검사)
// 시험: npm run test:releases (scripts/tests/release-notes.test.mjs)

// ── 표시 이름 ───────────────────────────────────────────────────────────

/** 제품 코드 → 화면 이름. 원천 데이터의 product 값과 같아야 한다. */
export const RN_PRODUCTS = ["server", "agent_java", "agent_dotnet"] as const;
export type RnProduct = (typeof RN_PRODUCTS)[number];
export const RN_PRODUCT_LABEL: Record<RnProduct, string> = { server: "Server", agent_java: "Agent Java", agent_dotnet: "Agent .NET" };

/** 변경 분류 → 화면 이름과 색. DB 의 check 조건과 같다. */
export const RN_CATEGORIES = ["feature", "improvement", "bugfix", "security", "other"] as const;
export type RnCategory = (typeof RN_CATEGORIES)[number];
export const RN_CATEGORY_LABEL: Record<RnCategory, string> = {
  feature: "기능 추가",
  improvement: "변경·개선",
  bugfix: "버그 수정",
  security: "보안",
  other: "기타",
};

/**
 * 자동 태그 → 화면 이름. 순서는 화면의 태그 버튼 순서(기술지원에서 많이 찾는 것부터).
 * 키워드로 붙인 태그라 틀릴 수 있다 → 화면에 "자동 태그"라고 밝혀 둔다.
 */
export const RN_TAGS = [
  "security",
  "upgrade_impact",
  "caution",
  "stability",
  "library_update",
  "runtime_support",
  "async",
  "opentelemetry",
  "kubernetes",
  "was",
  "cve",
  "kve",
] as const;
export type RnTag = (typeof RN_TAGS)[number];
export const RN_TAG_LABEL: Record<RnTag, string> = {
  security: "보안",
  upgrade_impact: "업그레이드 영향",
  caution: "주의(시험적)",
  stability: "안정성(OOM·누수)",
  library_update: "라이브러리 변경",
  runtime_support: "JDK·.NET 지원",
  async: "비동기",
  opentelemetry: "OpenTelemetry",
  kubernetes: "Kubernetes",
  was: "WAS 연동",
  cve: "CVE",
  kve: "KVE(KISA)",
};
/** 버전 구간 비교 화면에서 맨 위 요약에 세는 태그 (업그레이드 제안서에 바로 쓰는 것) */
export const RN_SUMMARY_TAGS: RnTag[] = ["security", "upgrade_impact", "caution", "stability"];

/** 화면 한 쪽에 보여 주는 항목 수의 상한. 넘으면 조건을 더 좁히라고 안내한다. */
export const RN_ITEM_LIMIT = 400;

// ── 버전 ────────────────────────────────────────────────────────────────

/**
 * "5.6.4.48" → [5, 6, 4, 48]. 숫자 1~6자리 묶음만 받고, 그 밖은 null.
 * 앞뒤 공백은 허용하고, "v5.6.4" 처럼 앞에 v 가 붙어도 받는다(사람이 그렇게 치는 경우가 많아서).
 */
export function parseVersion(v: string | null | undefined): number[] | null {
  const s = (v ?? "").trim().replace(/^v/i, "");
  if (!/^\d{1,4}(\.\d{1,4}){0,5}$/.test(s)) return null;
  return s.split(".").map(Number);
}

/**
 * 두 버전을 비교한다. a 가 앞이면 음수, 같으면 0, 뒤면 양수.
 * 자리 수가 다르면 없는 자리를 0 으로 본다: 5.6.4 = 5.6.4.0 < 5.6.4.1
 * 참고: Postgres 의 배열 비교는 앞자리가 모두 같으면 짧은 쪽을 앞으로 본다({5,6,4} < {5,6,4,0}).
 *      JENNIFER 버전은 모두 네 자리라 두 방식의 결과가 다른 경우는 생기지 않는다.
 */
export function compareVersion(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

// ── 버전 고르기·검색어 ─────────────────────────────────────────────────

export type RnRelease = {
  id: string;
  product: string;
  product_label: string;
  version: string;
  version_line: string;
  version_sort: number[];
  release_date: string | null;
  source_url: string | null;
  notices: string[];
  tags: string[];
  vuln_ids: string[];
  item_count: number;
};

/**
 * 조건에 맞는 버전만 고른다 (DB 를 다시 읽지 않고 listReleases 결과에서 거른다).
 * 구간(from·to): from 은 빼고 to 는 넣는다 — "지금 5.6.4.20 인 고객이 5.6.4.48 로 올리면" 새로 받는 변경은
 * 5.6.4.21 ~ 5.6.4.48 이기 때문이다. from 만 있으면 그 뒤 전부, to 만 있으면 to 까지 전부.
 */
export function pickReleases(all: RnRelease[], q: RnQuery): RnRelease[] {
  const from = parseVersion(q.from);
  const to = parseVersion(q.to);
  return all.filter(
    (r) =>
      (!q.product || r.product === q.product) &&
      (!q.line || r.version_line === q.line) &&
      (!from || compareVersion(r.version_sort, from) > 0) &&
      (!to || compareVersion(r.version_sort, to) <= 0),
  );
}

/**
 * 검색어를 낱말로 나눈다. 소문자로 바꾸고, ilike 에서 특수한 뜻이 있는 % _ \ 는 지운다.
 * (지우지 않으면 "%" 한 글자로 모든 항목이 걸리거나, 사용자가 패턴을 주입할 수 있다)
 * 한 글자 낱말은 거의 모든 항목에 걸리므로 뺀다. 최대 5개.
 */
export function searchWords(q: string | undefined): string[] {
  return (q ?? "")
    .toLowerCase()
    .replace(/[%_\\]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 5);
}

/** 버전 둘의 앞뒤 (낮은 버전이 앞). 정렬용. */
export function compareRelease(a: Pick<RnRelease, "version_sort">, b: Pick<RnRelease, "version_sort">): number {
  return compareVersion(a.version_sort, b.version_sort);
}

/**
 * 화면에 보일 순서로 버전을 늘어놓는다: 날짜가 최신인 것부터, 같은 날이면 높은 버전부터.
 * 날짜가 없는 버전은 맨 뒤.
 */
export function orderForDisplay<T extends Pick<RnRelease, "release_date" | "version_sort">>(list: T[]): T[] {
  return [...list].sort((a, b) => (b.release_date ?? "").localeCompare(a.release_date ?? "") || compareRelease(b, a));
}

/**
 * 항목을 화면 순서(버전은 orderForDisplay, 버전 안에서는 원문 순서)로 늘어놓고 limit 건에서 자른다.
 * 돌려주는 값: { shown, truncated } — 잘렸으면 truncated = true. 잘라도 최신 버전의 항목이 먼저 남는다.
 */
export function limitItems<T extends { release_id: string; seq: number }>(
  ordered: Pick<RnRelease, "id">[],
  items: T[],
  limit: number,
): { shown: T[]; truncated: boolean } {
  const rank = new Map(ordered.map((r, i) => [r.id, i]));
  const sorted = [...items].sort((a, b) => (rank.get(a.release_id) ?? 1e9) - (rank.get(b.release_id) ?? 1e9) || a.seq - b.seq);
  return { shown: sorted.slice(0, limit), truncated: sorted.length > limit };
}

// ── 화면 주소 ───────────────────────────────────────────────────────────

export type RnQuery = {
  product?: string; // server | agent_java | agent_dotnet
  line?: string; // 5.6.4
  from?: string; // 구간 비교: 현재 버전 (이 버전은 빼고)
  to?: string; // 구간 비교: 목표 버전 (이 버전까지)
  tag?: string;
  category?: string;
  q?: string; // 검색어 (본문·이슈 번호·CVE/KVE)
};

/**
 * 릴리즈 노트 화면 주소(/kb/releases?…)를 만든다.
 * 인자: base — 지금 조건, patch — 바꿀 조건 (undefined 면 그 조건을 뺀다)
 * 제품을 바꾸면 계열·구간은 지운다 (Server 의 5.6.5 계열이 Agent 에는 거의 없어서 0건이 되는 것을 막음).
 */
export function rnHref(base: RnQuery, patch: RnQuery = {}): string {
  const next: RnQuery = { ...base, ...patch };
  if ("product" in patch && patch.product !== base.product) {
    for (const k of ["line", "from", "to"] as const) if (!(k in patch)) next[k] = undefined;
  }
  const sp = new URLSearchParams();
  for (const k of ["product", "line", "from", "to", "tag", "category", "q"] as const) {
    const v = next[k];
    if (v) sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `/kb/releases?${s}` : "/kb/releases";
}

// ── 원천 파일 검사 (적재 전에) ──────────────────────────────────────────

export type RnFileCheck = { ok: boolean; errors: string[]; releases: number; items: number };

/**
 * jennifer_releasenotes.json 같은 원천 파일을 적재 전에 검사한다.
 * 인자: data — JSON.parse 한 결과
 * 돌려주는 값: { ok, errors(사람이 읽는 문장, 최대 20개), releases(버전 수), items(최상위 항목 수) }
 * 검사: schema_version 1.0, 버전마다 제품·버전·정렬 배열·날짜 모양, 분류 값, 항목 본문, 같은 버전 중복.
 * 왜: 잘못된 파일을 넣으면 DB 함수가 중간에 실패해 아무것도 들어가지 않는데, 이유를 알기 어렵다. 미리 문장으로 알려 준다.
 */
export function validateReleaseFile(data: unknown): RnFileCheck {
  const errors: string[] = [];
  const add = (m: string) => {
    if (errors.length < 20) errors.push(m);
  };
  const d = data as { schema_version?: unknown; releases?: unknown };
  if (!d || typeof d !== "object") return { ok: false, errors: ["JSON 객체가 아닙니다."], releases: 0, items: 0 };
  if (d.schema_version !== "1.0") add(`schema_version 이 "1.0" 이 아닙니다 (지금: ${JSON.stringify(d.schema_version)}). 형식이 바뀌었으면 적재 스크립트를 먼저 고쳐야 합니다.`);
  if (!Array.isArray(d.releases) || d.releases.length === 0) {
    add("releases 배열이 없거나 비어 있습니다.");
    return { ok: false, errors, releases: 0, items: 0 };
  }

  const seen = new Set<string>();
  let items = 0;
  d.releases.forEach((raw, i) => {
    const r = raw as Record<string, unknown>;
    const where = `releases[${i}] (${String(r?.product)} ${String(r?.version)})`;
    if (!RN_PRODUCTS.includes(r?.product as RnProduct)) add(`${where}: product 가 ${RN_PRODUCTS.join("/")} 중 하나가 아닙니다.`);
    const sort = parseVersion(String(r?.version ?? ""));
    if (!sort) add(`${where}: version 모양이 이상합니다.`);
    else if (JSON.stringify(sort) !== JSON.stringify(r?.version_sort)) add(`${where}: version_sort 가 version 과 맞지 않습니다.`);
    if (typeof r?.version_line !== "string" || !String(r.version).startsWith(`${r.version_line}.`)) add(`${where}: version_line 이 version 의 앞부분과 다릅니다.`);
    if (r?.release_date != null && !/^\d{4}-\d{2}-\d{2}$/.test(String(r.release_date))) add(`${where}: release_date 가 YYYY-MM-DD 가 아닙니다.`);
    const key = `${String(r?.product)}-${String(r?.version)}`;
    if (seen.has(key)) add(`${where}: 같은 제품·버전이 두 번 나옵니다.`);
    seen.add(key);
    if (!Array.isArray(r?.sections)) {
      add(`${where}: sections 배열이 없습니다.`);
      return;
    }
    for (const s of r.sections as Record<string, unknown>[]) {
      if (!RN_CATEGORIES.includes(s?.category as RnCategory)) add(`${where}: 분류 "${String(s?.category)}" 를 모릅니다 (${RN_CATEGORIES.join("/")}).`);
      for (const it of (Array.isArray(s?.items) ? s.items : []) as Record<string, unknown>[]) {
        items++;
        if (typeof it?.text !== "string" || !it.text.trim()) add(`${where}: 본문이 빈 항목이 있습니다.`);
      }
    }
  });
  return { ok: errors.length === 0, errors, releases: d.releases.length, items };
}
