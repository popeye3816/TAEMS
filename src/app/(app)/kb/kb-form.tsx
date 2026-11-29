"use client";

import { useState } from "react";
import { ActionForm, Field } from "@/components/action-form";
import { KB_CATEGORIES, KB_CATEGORY_HINT, KB_KINDS, KB_KIND_HINT, KB_KIND_LABEL, KB_TOPICS, type KbCategory, type KbKind } from "@/lib/kb-fields";
import { saveKb } from "./actions";

type Article = {
  id: string;
  kind: string;
  status: string;
  title: string;
  category: string;
  topic: string;
  learn_order: number | null;
  product: string | null;
  environment: string | null;
  tags: string[];
  symptom: string | null;
  cause: string | null;
  solution: string | null;
  content: string | null;
};

export function KbForm({ article }: { article?: Article }) {
  const a = article;
  // 종류에 따라 입력 칸이 달라진다: 사례는 증상·원인·해결 세 칸, 가이드·기본기는 본문 하나
  const [kind, setKind] = useState<KbKind>((a?.kind as KbKind) ?? "case");
  // 분류를 고르면 그 분류가 무엇을 담는지 아래에 한 줄로 알려 준다
  const [category, setCategory] = useState<KbCategory>((a?.category as KbCategory) ?? "WebSphere");

  return (
    // keepInputs: 저장이 거부돼도(필수 칸 누락 등) 쓰던 글이 지워지지 않게 한다
    <ActionForm action={saveKb} submitLabel={a ? "저장" : "등록"} keepInputs>
      {a && <input type="hidden" name="id" value={a.id} />}
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 text-slate-600">종류</legend>
        {KB_KINDS.map((k) => (
          <label key={k} className="flex items-center gap-1.5">
            <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
            {KB_KIND_LABEL[k]}
            <span className="text-xs text-slate-500">({KB_KIND_HINT[k]})</span>
          </label>
        ))}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="제목 *" className="sm:col-span-2 lg:col-span-4">
          <input name="title" required defaultValue={a?.title} className="input" />
        </Field>
        <Field label="분류 (제품)">
          <select name="category" value={category} onChange={(e) => setCategory(e.target.value as KbCategory)} className="input">
            {KB_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <span className="mt-1 block text-xs text-slate-500">{KB_CATEGORY_HINT[category]}</span>
        </Field>
        <Field label="주제">
          {/* 새 글의 기본 주제: 사례는 대부분 장애 대응이라 '장애 해결', 기본기는 '개념' */}
          <select
            name="topic"
            key={a ? "saved" : kind}
            defaultValue={a?.topic ?? (kind === "case" ? "장애 해결" : kind === "basic" ? "개념" : "설치·구성")}
            className="input"
          >
            {KB_TOPICS.map((t) => <option key={t}>{t}</option>)}
          </select>
        </Field>
        <Field label="제품·버전">
          <input name="product" defaultValue={a?.product ?? ""} placeholder="예: WebSphere 9.0.5" className="input" />
        </Field>
        <Field label="환경">
          <input name="environment" defaultValue={a?.environment ?? ""} placeholder="예: RHEL 8, ND 클러스터" className="input" />
        </Field>
        <Field label="태그 (쉼표로 구분)" className="sm:col-span-2 lg:col-span-1">
          <input name="tags" defaultValue={a?.tags.join(", ") ?? ""} placeholder="OOM, heapdump" className="input" />
        </Field>
        {kind === "basic" && (
          <Field label="읽는 순서 (1~999)">
            <input
              name="learn_order"
              type="number"
              min={1}
              max={999}
              defaultValue={a?.learn_order ?? ""}
              placeholder="예: 1"
              className="input"
            />
            <span className="mt-1 block text-xs text-slate-500">같은 제품 안에서 이 숫자 순서로 읽습니다. 비우면 맨 뒤에 나옵니다.</span>
          </Field>
        )}
      </div>

      {kind === "case" ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <Field label="증상 (게시하려면 필수)">
            <textarea name="symptom" rows={7} defaultValue={a?.symptom ?? ""} placeholder="어떤 현상이었는지, 오류 메시지" className="input" />
          </Field>
          <Field label="원인">
            <textarea name="cause" rows={7} defaultValue={a?.cause ?? ""} className="input" />
          </Field>
          <Field label="해결 방법 (게시하려면 필수)">
            <textarea name="solution" rows={7} defaultValue={a?.solution ?? ""} placeholder="실제로 한 조치, 명령어, 설정값" className="input" />
          </Field>
          <Field label="추가 설명 (마크다운)" className="lg:col-span-3">
            <textarea name="content" rows={5} defaultValue={a?.content ?? ""} className="input font-mono text-xs" />
          </Field>
        </div>
      ) : (
        <Field label="본문 (마크다운: # 제목, - 목록, ```코드```)">
          <textarea name="content" rows={20} defaultValue={a?.content ?? ""} className="input font-mono text-xs" />
        </Field>
      )}

      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="mb-1 text-slate-600">상태</legend>
        <label className="flex items-center gap-1.5">
          <input type="radio" name="status" value="draft" defaultChecked={a?.status !== "published"} /> 초안 (작성 중)
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" name="status" value="published" defaultChecked={a?.status === "published"} /> 게시
        </label>
      </fieldset>
      <p className="text-xs text-slate-500">고객사 IP·계정·연락처는 지식베이스에 쓰지 말고 고객사 화면의 접속정보에 넣어 주세요.</p>
    </ActionForm>
  );
}
