import { Suspense } from "react";
import Link from "next/link";
import { Bell, LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { navForRole, ROLE_LABELS } from "@/lib/roles";
import { SidebarNav } from "@/components/sidebar-nav";
import { logout } from "../login/actions";

// 바깥 틀은 정적으로 먼저 보여주고, 세션을 읽는 메뉴·사용자 정보는 Suspense 안에서 스트리밍한다.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-slate-200 bg-white md:w-60 md:border-r md:border-b-0">
        {/* 왼쪽 위 로고: 어느 화면에서든 누르면 첫 화면(대시보드)으로 간다 */}
        <Link
          href="/"
          aria-label="첫 화면(대시보드)으로"
          title="첫 화면으로"
          className="block rounded-md px-5 py-4 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <span className="block text-xs font-semibold text-blue-700">UniPoint</span>
          <span className="block text-base font-bold text-slate-900">기술지원 통합관리</span>
        </Link>
        <Suspense fallback={<NavSkeleton />}>
          <UserNav />
        </Suspense>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-6 md:px-8">
        <Suspense fallback={null}>
          <PasswordNotice />
        </Suspense>
        {children}
      </main>
    </div>
  );
}

async function UserNav() {
  const user = await getCurrentUser();
  const items = navForRole(user.role).map(({ href, label, icon }) => ({ href, label, icon }));
  const supabase = await createClient();
  const { count: unread } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .is("read_at", null);

  return (
    <div className="flex flex-1 flex-col justify-between gap-4 px-3 pb-4">
      <div className="space-y-1">
        <SidebarNav items={items} />
        <Link
          href="/notifications"
          className="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
        >
          <Bell className="size-4" aria-hidden />
          알림
          {unread ? (
            <span className="ml-auto rounded-full bg-red-600 px-1.5 py-0.5 text-xs font-semibold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          ) : null}
        </Link>
      </div>
      <div className="border-t border-slate-200 pt-3">
        <Link href="/account" className="block rounded-md px-3 py-1.5 text-sm hover:bg-slate-100">
          <p className="font-medium text-slate-900">{user.name}</p>
          <p className="text-xs text-slate-500">
            {ROLE_LABELS[user.role]} · {user.email}
          </p>
        </Link>
        <form action={logout} className="mt-2">
          <button
            type="submit"
            className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100"
          >
            <LogOut className="size-4" aria-hidden />
            로그아웃
          </button>
        </form>
      </div>
    </div>
  );
}

function NavSkeleton() {
  return (
    <div className="space-y-2 px-3 pb-4" aria-hidden>
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="h-8 animate-pulse rounded-md bg-slate-100" />
      ))}
    </div>
  );
}

async function PasswordNotice() {
  const user = await getCurrentUser();
  if (!user.mustChangePassword) return null;
  return (
    <Link href="/account" className="mb-5 block rounded-md bg-amber-100 px-4 py-2.5 text-sm text-amber-900 hover:bg-amber-200">
      임시 비밀번호로 로그인했습니다. <strong>내 계정</strong>에서 비밀번호를 바꿔 주세요. →
    </Link>
  );
}
