"use client";

import { startTransition, useActionState, useEffect, useRef, type FormEvent, type ReactNode } from "react";
import clsx from "clsx";

type State = { ok?: string; error?: string } | undefined;

// 서버 액션을 실행하고 결과 메시지를 보여주는 폼. 성공하면 입력값을 비운다(resetOnSuccess).
//
// keepInputs: 저장이 거부됐을 때(예: "게시하려면 본문을 입력하세요") 쓰던 내용을 그대로 남긴다.
//   React 19 는 <form action> 으로 실행한 액션이 끝나면 입력 칸을 처음 값으로 되돌린다.
//   긴 글을 쓰는 폼(지식베이스 작성)에서는 오류 한 번에 쓴 글이 다 사라지므로, 이 옵션을 켜면
//   제출을 직접 가로채 액션을 부른다 → React 가 되돌리지 않는다. 기본값(false)은 예전 동작 그대로다.
export function ActionForm({
  action,
  children,
  submitLabel = "저장",
  resetOnSuccess = false,
  onSuccess,
  keepInputs = false,
  className,
}: {
  action: (prev: State, fd: FormData) => Promise<State>;
  children: ReactNode;
  submitLabel?: string;
  resetOnSuccess?: boolean;
  onSuccess?: () => void;
  keepInputs?: boolean;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, undefined);
  const ref = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state?.ok) return;
    if (resetOnSuccess) ref.current?.reset();
    onSuccess?.();
  }, [state, resetOnSuccess, onSuccess]);

  // keepInputs 일 때: 브라우저 기본 제출을 막고, 지금 입력값을 담아 액션을 직접 부른다.
  // startTransition 안에서 불러야 "처리 중…"(pending) 표시가 동작한다.
  function submitKeepingInputs(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => formAction(fd));
  }

  return (
    <form
      ref={ref}
      action={keepInputs ? undefined : formAction}
      onSubmit={keepInputs ? submitKeepingInputs : undefined}
      className={clsx("space-y-4", className)}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? "처리 중…" : submitLabel}
        </button>
        {state?.error && <p role="alert" className="text-sm text-red-700">{state.error}</p>}
        {state?.ok && <p role="status" className="text-sm text-emerald-700">{state.ok}</p>}
      </div>
    </form>
  );
}

// 삭제처럼 되돌릴 수 없는 작업 전에 확인을 받는 버튼
export function ConfirmSubmit({
  action,
  id,
  message,
  label = "삭제",
}: {
  action: (fd: FormData) => Promise<void>;
  id: string;
  message: string;
  label?: string;
}) {
  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirm(message)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="text-xs text-red-700 hover:underline">
        {label}
      </button>
    </form>
  );
}

export function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={clsx("block space-y-1 text-sm", className)}>
      <span className="text-slate-600">{label}</span>
      {children}
    </label>
  );
}
