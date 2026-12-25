import "server-only";
import { createClient } from "@/lib/supabase/server";
import { parseBrief, type SbBrief } from "@/lib/security-mail";
import { customerStatus, displayKoreanTitle, type SbAffected, type SbCollectRun, type SbCve, type SbMailItem, type SbStatus } from "@/lib/security-bulletins";

// 보안공지 조회 (서버 전용). 로그인한 사람의 권한(RLS)으로 실행되며, 관리자·엔지니어만 읽을 수 있다.
// 공지는 하루 몇 건 수준이라 목록은 한 번에 읽고 화면에서 거른다(filterBulletins).

export type SbListItem = {
  id: string;
  doc_no: string;
  title: string; // 영문 원제목
  ko_title: string; // 화면에 크게 보일 한글 제목 (사람이 고친 제목, 없으면 자동 제목)
  kind: string;
  published_on: string | null;
  products: string[];
  cve_ids: string[];
  max_cvss: number | null;
  features: string[];
  affected_count: number; // 해당 고객사 수
  unknown_count: number; // 미확인 고객사 수
};

/** 공지 목록 + 고객사 판정 요약 (게시일 최신 순) */
export async function listBulletins(): Promise<SbListItem[]> {
  const supabase = await createClient();
  const [{ data: bl, error: e1 }, verdicts] = await Promise.all([
    supabase
      .from("security_bulletins")
      .select("id, doc_no, title, title_ko, kind, published_on, products, cves, cve_ids, max_cvss, features")
      .order("published_on", { ascending: false, nullsFirst: false })
      .order("doc_no", { ascending: false }),
    readAllVerdictKeys(),
  ]);
  if (e1) throw new Error(`보안공지 조회 실패: ${e1.message}`);
  // 공지 → 고객사 → 판정들 → 고객사 요약
  const per = new Map<string, Map<string, string[]>>();
  for (const v of verdicts) {
    const m = per.get(v.bulletin_id) ?? new Map<string, string[]>();
    m.set(v.customer_id, [...(m.get(v.customer_id) ?? []), v.status]);
    per.set(v.bulletin_id, m);
  }
  return (bl ?? []).map((b) => {
    const sums = [...(per.get(b.id)?.values() ?? [])].map((s) => customerStatus(s));
    const { cves, title_ko, ...rest } = b; // cves 는 한글 제목(CWE)에만 쓰고 목록 데이터로는 넘기지 않는다
    return {
      ...rest,
      ko_title: displayKoreanTitle({ ...b, cves: (cves ?? []) as SbCve[], title_ko }),
      max_cvss: b.max_cvss === null ? null : Number(b.max_cvss),
      affected_count: sums.filter((s) => s === "affected").length,
      unknown_count: sums.filter((s) => s === "unknown").length,
    };
  });
}

/**
 * 최근 수집 기록 (화면 위쪽 "마지막 확인"). 새것부터 30줄 — 수집·메일 분류가 하루 몇 줄이라 열흘치쯤 된다.
 * 표가 아직 없으면(마이그레이션 전) 빈 목록 — 목록 화면 전체가 멈추지 않게 한다.
 */
export async function listCollectRuns(): Promise<SbCollectRun[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("security_collect_runs")
    .select("ran_at, source, ok, new_count, summary")
    .order("ran_at", { ascending: false })
    .limit(30);
  if (error) return [];
  return data;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i; // 주소에 이상한 값이 오면 조회하지 않고 "없음"
const MAIL_ITEM_COLUMNS = "id, url, received_at, kind, category, title, title_ko, apar, doc_no, brief";

/**
 * 최근 IBM 알림 (화면 "최근 IBM 알림" 칸). 받은 시각 새것부터 40줄 — 하루 몇 건이라 1~2주치.
 * 표가 아직 없거나 읽기 실패면 빈 목록 — 목록 화면 전체가 멈추지 않게 한다.
 */
export async function listMailItems(): Promise<SbMailItem[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("security_mail_items")
    .select(MAIL_ITEM_COLUMNS)
    .order("received_at", { ascending: false })
    .order("title")
    .limit(40);
  if (error) return [];
  return data.map((r) => ({ ...r, brief: parseBrief(r.brief) }));
}

/** 알림 하나 (상세 화면 /security/alerts/<id>). 없으면 null */
export async function getMailItem(id: string): Promise<SbMailItem | null> {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("security_mail_items").select(MAIL_ITEM_COLUMNS).eq("id", id).maybeSingle();
  if (error) throw new Error(`IBM 알림 조회 실패: ${error.message}`);
  return data && { ...data, brief: parseBrief(data.brief) };
}

/**
 * 보안공지 하나의 한글 정리 (공지 상세 화면 위쪽). 정리는 메일 알림 줄에 붙어 있으므로 문서 번호로 찾는다.
 * 메일로 오지 않은 공지(CSAF 목록으로만 수집한 것)이거나 읽기 실패면 null — 정리 칸만 빠지고 나머지 화면은 그대로 보인다.
 */
export async function getBulletinBrief(docNo: string): Promise<SbBrief | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("security_mail_items").select("brief").eq("kind", "bulletin").eq("node", docNo).limit(1).maybeSingle();
  return parseBrief(data?.brief);
}

/** 판정 전체의 열쇠·상태만 (목록 요약용). Supabase API 는 한 번에 1000행까지라 나눠 읽는다 */
async function readAllVerdictKeys() {
  const supabase = await createClient();
  const out: { bulletin_id: string; customer_id: string; status: string }[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("security_verdicts")
      .select("bulletin_id, customer_id, status")
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`판정 조회 실패: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

export type SbDetail = {
  id: string;
  doc_no: string;
  url: string;
  title: string; // 영문 원제목
  title_ko: string | null; // 사람이 고친 한글 제목 (없으면 null)
  ko_title: string; // 화면에 보일 한글 제목
  auto_ko_title: string; // 규칙으로 만든 한글 제목 (고치기 칸의 안내용)
  kind: string;
  published_on: string | null;
  modified_on: string | null;
  products: string[];
  summary: string | null;
  cves: SbCve[];
  max_cvss: number | null;
  affected: SbAffected[];
  features: string[];
  apars: string[];
  remediation: string | null;
  workarounds: string | null;
  target_fixes: string[];
  analyst_note: string | null;
  source: string;
  collected_at: string;
};

export async function getBulletin(id: string): Promise<SbDetail | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null; // 주소에 이상한 값이 오면 조회하지 않고 "없음"
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("security_bulletins")
    .select(
      "id, doc_no, url, title, title_ko, kind, published_on, modified_on, products, summary, cves, max_cvss, affected, features, apars, remediation, workarounds, target_fixes, analyst_note, source, collected_at",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`보안공지 조회 실패: ${error.message}`);
  if (!data) return null;
  const cves = (data.cves ?? []) as SbCve[];
  return {
    ...data,
    ko_title: displayKoreanTitle({ ...data, cves }),
    auto_ko_title: displayKoreanTitle({ ...data, cves, title_ko: null }),
    max_cvss: data.max_cvss === null ? null : Number(data.max_cvss),
    cves,
    affected: (data.affected ?? []) as SbAffected[],
  };
}

export type SbVerdict = {
  id: string;
  customer_id: string;
  customer_name: string;
  server_id: string | null;
  server_name: string | null;
  server_product: string | null;
  server_version: string | null;
  status: SbStatus;
  reason: string | null;
  how_to_check: string | null;
  action_status: string | null;
  source: string;
  updated_at: string;
  updated_by_name: string | null;
};

/** 공지 하나의 판정 전체 (고객사 이름 순, 그 안에서 서버 이름 순) */
export async function listVerdicts(bulletinId: string): Promise<SbVerdict[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("security_verdicts")
    .select(
      "id, customer_id, server_id, status, reason, how_to_check, action_status, source, updated_at, customers(name), security_servers(server_name, product, version), profiles(name)",
    )
    .eq("bulletin_id", bulletinId);
  if (error) throw new Error(`판정 조회 실패: ${error.message}`);
  return (data ?? [])
    .map((v) => ({
      id: v.id,
      customer_id: v.customer_id,
      customer_name: v.customers?.name ?? "(고객사 없음)",
      server_id: v.server_id,
      server_name: v.security_servers?.server_name ?? null,
      server_product: v.security_servers?.product ?? null,
      server_version: v.security_servers?.version ?? null,
      status: v.status as SbStatus,
      reason: v.reason,
      how_to_check: v.how_to_check,
      action_status: v.action_status,
      source: v.source,
      updated_at: v.updated_at,
      updated_by_name: v.profiles?.name ?? null,
    }))
    .sort((a, b) => a.customer_name.localeCompare(b.customer_name, "ko") || (a.server_name ?? "").localeCompare(b.server_name ?? ""));
}

export type SbServerRow = {
  id: string;
  customer_id: string;
  customer_name: string;
  server_name: string;
  product: string;
  version: string | null;
  edition: string | null;
  features: string[] | null;
  features_checked_on: string | null;
  check_method: string | null;
  note: string | null;
  updated_at: string;
};

/** 판정용 서버 전체 (고객사 이름 순) */
export async function listServers(): Promise<SbServerRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("security_servers")
    .select("id, customer_id, server_name, product, version, edition, features, features_checked_on, check_method, note, updated_at, customers(name)");
  if (error) throw new Error(`판정용 서버 조회 실패: ${error.message}`);
  return (data ?? [])
    .map(({ customers, ...s }) => ({ ...s, customer_name: customers?.name ?? "" }))
    .sort((a, b) => a.customer_name.localeCompare(b.customer_name, "ko") || a.server_name.localeCompare(b.server_name));
}

/** 서버를 붙일 고객사 선택 목록 (계약 중인 곳만) */
export async function listActiveCustomers(): Promise<{ id: string; name: string }[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("customers").select("id, name").eq("status", "active").order("name");
  if (error) throw new Error(`고객사 조회 실패: ${error.message}`);
  return data ?? [];
}
