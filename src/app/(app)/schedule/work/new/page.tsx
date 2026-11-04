import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { listStaff } from "@/lib/customers";
import { createClient } from "@/lib/supabase/server";
import { todayKst } from "@/lib/format";
import { isKind } from "@/lib/schedule-fields";
import { ContentSkeleton, PageHeader } from "@/components/page-header";
import { ScheduleForm, type ScheduleDefaults } from "../schedule-form";

type Props = PageProps<"/schedule/work/new">;

export default function NewSchedulePage({ searchParams }: Props) {
  return (
    <>
      <PageHeader title="일정 등록" description="정기점검, 장애지원, 기술지원, 설치·패치 등 방문·원격 작업 일정을 잡습니다." />
      <Suspense fallback={<ContentSkeleton />}>
        <NewSchedule searchParams={searchParams} />
      </Suspense>
    </>
  );
}

const one = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : null);

// 점검(?inspection=)·이슈(?issue=)·고객사(?customer=)·날짜(?date=)·종류(?kind=)로 미리 채운다
async function NewSchedule({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireRole(pathRoles("/schedule"));
  const sp = await searchParams;
  const supabase = await createClient();
  const [engineers, { data: customers }] = await Promise.all([
    listStaff("engineer"),
    supabase.from("customers").select("id, name").eq("status", "active").order("name"),
  ]);
  const me = engineers.find((e) => e.profile_id === user.id);
  const date = one(sp.date) ?? todayKst();

  const d: ScheduleDefaults = {
    kind: isKind(one(sp.kind)) ? one(sp.kind)! : "support",
    customer_id: one(sp.customer),
    title: null,
    start_date: date,
    end_date: date,
    day_part: "all",
    method: "방문",
    status: "planned",
    note: null,
    inspection_id: null,
    issue_id: null,
    engineer_ids: me ? [me.id] : [],
  };
  let linked: { href: string; label: string } | null = null;

  const inspectionId = one(sp.inspection);
  if (inspectionId) {
    const { data: i } = await supabase
      .from("inspections")
      .select("id, year, month, method, engineer_id, customer:customers(id, name)")
      .eq("id", inspectionId)
      .maybeSingle();
    if (i) {
      Object.assign(d, {
        kind: "inspection",
        customer_id: i.customer.id,
        method: i.method ?? "방문",
        inspection_id: i.id,
        engineer_ids: i.engineer_id ? [i.engineer_id] : d.engineer_ids,
      });
      linked = { href: `/schedule/${i.id}`, label: `${i.customer.name} ${i.month}월 점검` };
    }
  }

  const issueId = one(sp.issue);
  if (issueId) {
    const { data: i } = await supabase
      .from("issues")
      .select("id, number, title, assignee_id, customer:customers(id, name)")
      .eq("id", issueId)
      .maybeSingle();
    if (i) {
      Object.assign(d, {
        kind: isKind(one(sp.kind)) ? one(sp.kind)! : "incident",
        customer_id: i.customer.id,
        title: i.title,
        issue_id: i.id,
        engineer_ids: i.assignee_id ? [i.assignee_id] : d.engineer_ids,
      });
      linked = { href: `/issues/${i.id}`, label: `이슈 #${i.number} ${i.title}` };
    }
  }

  return (
    <div className="space-y-4">
      <Link href={`/schedule?ym=${date.slice(0, 7)}`} className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> 일정
      </Link>
      {linked && (
        <p className="text-sm text-slate-600">
          연결: <Link href={linked.href} className="text-blue-800 hover:underline">{linked.label}</Link>
        </p>
      )}
      <section className="card p-5">
        <ScheduleForm defaults={d} customers={customers ?? []} engineers={engineers} />
      </section>
    </div>
  );
}
