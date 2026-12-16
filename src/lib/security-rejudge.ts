// 보안공지 자동 판정을 DB 에 다시 반영한다 (화면의 서버 저장과 수집 스크립트가 함께 쓴다)
//
// 하는 일
//   1. 공지(보안 공지만)·판정용 서버·고객사를 읽는다
//   2. judgeAll(src/lib/security-bulletins.ts)로 자동 판정을 만든다
//   3. DB 함수 sync_security_verdicts 를 한 번 불러 반영한다 (한 트랜잭션, 사람 판정은 그대로 둔다)
//
// 인자 db: Supabase 클라이언트. 화면에서는 로그인한 사람 권한(RLS), 스크립트에서는 service_role.
//   둘 다 같은 함수가 돌도록 필요한 메서드만 쓰고 타입은 느슨하게 받는다.
// 인자 customerId: 주면 그 고객사의 서버·판정만 다시 만든다 (다른 고객사의 자동 판정은 지우지 않는다).
// 이 파일은 Node 스크립트에서도 .ts 그대로 불러오므로 "@/…" 경로 별칭 대신 상대 경로를 쓴다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { judgeAll, type SbAffected, type SbServer } from "./security-bulletins.ts";

export type RejudgeResult = { bulletins: number; servers: number; rows: number; inserted: number; updated: number; deleted: number; kept_manual: number };

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- 화면(타입 있는 클라이언트)과 스크립트(타입 없는 클라이언트)가 함께 쓴다
type AnyDb = SupabaseClient<any, any, any>;

export async function rejudge(db: AnyDb, customerId?: string): Promise<RejudgeResult> {
  const { data: bulletins, error: e1 } = await db
    .from("security_bulletins")
    .select("id, title, kind, products, affected, features, apars, target_fixes")
    .eq("kind", "security");
  if (e1) throw new Error(`공지 조회 실패: ${e1.message}`);

  let sq = db.from("security_servers").select("id, customer_id, server_name, product, version, features, features_checked_on, check_method");
  if (customerId) sq = sq.eq("customer_id", customerId);
  const { data: servers, error: e2 } = await sq;
  if (e2) throw new Error(`판정용 서버 조회 실패: ${e2.message}`);

  let cq = db.from("customers").select("id, products, status");
  if (customerId) cq = cq.eq("id", customerId);
  const { data: customers, error: e3 } = await cq;
  if (e3) throw new Error(`고객사 조회 실패: ${e3.message}`);

  const list = (bulletins ?? []).map((b) => ({ ...b, affected: (b.affected ?? []) as SbAffected[] }));
  const rows = judgeAll(list, (servers ?? []) as SbServer[], customers ?? []);
  const { data, error } = await db.rpc("sync_security_verdicts", {
    p_bulletin_ids: list.map((b) => b.id),
    p_rows: rows,
    p_customer_id: customerId ?? null,
  });
  if (error) throw new Error(`판정 반영 실패: ${error.message}`);
  const r = (data as { inserted: number; updated: number; deleted: number; kept_manual: number }[])[0];
  return { bulletins: list.length, servers: (servers ?? []).length, rows: rows.length, ...r };
}
