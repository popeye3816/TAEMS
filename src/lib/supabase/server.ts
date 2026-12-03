import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";
import type { Database } from "@/lib/database.types";

// 서버 컴포넌트·서버 액션용 클라이언트. 로그인한 사용자 권한(RLS)으로 동작한다.
//
// connection(): DB 조회는 실제 요청이 왔을 때만 한다.
//   Partial Prefetching(next.config.ts)이 켜져 있으면 Next.js 는 쿠키(세션)까지 읽어 미리 그려 두는 화면(App Shell)을
//   만드는데, 그 단계에서 Supabase 가 로그인 토큰 만료를 확인하며 현재 시각(Date.now)을 읽어
//   "Next.js encountered the unstable value `Date.now()` while prerendering" 오류가 났다 (모든 화면, 2026-12-03 확인).
//   DB 결과는 어차피 캐시하지 않으므로 미리 그리기에서 빼도 잃는 것이 없다. 서버 액션·API 에서는 아무 일도 하지 않는다.
export async function createClient() {
  await connection();
  const cookieStore = await cookies();

  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // 서버 컴포넌트에서는 쿠키를 쓸 수 없다. 세션 갱신은 proxy.ts가 담당한다.
          }
        },
      },
    },
  );
}
