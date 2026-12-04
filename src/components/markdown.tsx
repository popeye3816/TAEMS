import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { headingId, uniqueId } from "@/lib/kb-fields";
import { escapeMaskTags } from "@/lib/kb-markdown";
import { CopyButton } from "./copy-button";

/** 화면 요소(굵은 글씨·코드 등이 섞인 것)에서 글자만 모은다. 제목의 이름(id)과 복사할 코드를 얻는 데 쓴다. */
function plainText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(plainText).join("");
  if (typeof node === "object" && "props" in node) return plainText((node.props as { children?: ReactNode }).children);
  return "";
}

// 지식베이스 본문 표시. HTML 태그는 그대로 렌더링하지 않는다(react-markdown 기본값).
// - ##, ### 제목에 이름(id)을 붙인다 → 문서 옆 목차에서 눌러 이동 (이름 규칙은 kb-fields.ts 의 extractToc 와 같다)
// - 코드 블록에 "복사" 버튼을 붙인다
export function Markdown({ children }: { children: string }) {
  // 같은 제목이 여러 번 나올 때 -2, -3 을 붙이기 위한 기록. 문서 하나를 그릴 때마다 새로 만든다.
  const seen = new Map<string, number>();
  const heading = (Tag: "h2" | "h3") =>
    function Heading({ children }: { children?: ReactNode }) {
      // scroll-mt: 목차를 눌러 이동했을 때 제목이 화면 맨 위에 딱 붙지 않게 여백을 둔다
      return <Tag id={uniqueId(headingId(plainText(children)), seen)} className="scroll-mt-20">{children}</Tag>;
    };

  return (
    <div className="markdown">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          // 시스템 안의 주소(/kb/releases 등)는 같은 탭에서, 바깥 사이트는 새 탭에서 연다.
          // "//" 로 시작하면 바깥 사이트를 뜻하므로 내부 주소로 보지 않는다.
          a: ({ href, children }) =>
            href?.startsWith("/") && !href.startsWith("//") ? (
              <a href={href}>{children}</a>
            ) : (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            ),
          h2: heading("h2"),
          h3: heading("h3"),
          pre: ({ children }) => (
            <div className="relative">
              {/* 맨 끝 줄바꿈은 빼고 복사한다 (터미널에 붙였을 때 바로 실행되는 것을 막음) */}
              <CopyButton text={plainText(children).replace(/\n$/, "")} />
              <pre>{children}</pre>
            </div>
          ),
        }}
      >
        {/* 가린 값 표시(<IP>, <메일>)가 HTML 태그로 보여 지워지지 않게 한다 (코드 안은 그대로) */}
        {escapeMaskTags(children)}
      </ReactMarkdown>
    </div>
  );
}
