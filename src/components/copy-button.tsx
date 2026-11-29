"use client";

// 코드 블록 오른쪽 위의 "복사" 버튼.
// 왜 필요한가: 지식베이스의 명령어를 터미널에 옮길 때 마우스로 끌어 고르다가 앞뒤 글자를 빠뜨리는 일을 막는다.

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/**
 * 인자: text — 복사할 글 (코드 블록의 내용 그대로)
 * 누르면 클립보드에 넣고 2초 동안 "복사됨"으로 바뀐다.
 * 복사가 막힌 환경(http 로 접속한 다른 PC 등, 브라우저가 https·localhost 에서만 허용)에서는 "직접 선택" 안내를 보여 준다.
 */
export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("done");
    } catch {
      setState("fail"); // 권한이 없거나 clipboard API 가 없는 경우
    }
    setTimeout(() => setState("idle"), 2000);
  }

  return (
    <button
      type="button"
      onClick={copy}
      className="absolute right-2 top-2 inline-flex items-center gap-1 rounded border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-xs text-slate-200 opacity-70 hover:opacity-100 focus-visible:opacity-100"
      aria-label="코드 복사"
    >
      {state === "done" ? <Check className="size-3" aria-hidden /> : <Copy className="size-3" aria-hidden />}
      {state === "done" ? "복사됨" : state === "fail" ? "직접 선택해 복사하세요" : "복사"}
    </button>
  );
}
