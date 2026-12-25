// IBM My Notifications 메일(replyno@us.ibm.com)을 읽어 문서를 종류별로 나누는 순수 함수 (2026-12-18)
//
// 왜 필요한가
//   보안공지 수집 원천인 IBM CSAF 폴더에는 모든 공지가 올라오지 않는다(12-15 의 7300691·7300800 이 없었다).
//   빠짐없이 아는 곳은 IBM 이 보내는 알림 메일뿐이라, 메일 속 링크를 종류별로 나눠 보안공지만 수집에 넘긴다.
//
// 메일 속 링크 글자는 "종류: 제목" 모양이다 (2026-12-15~18 실제 메일로 확인).
//   Security bulletin: Security Bulletin: …            → 보안공지 (bulletin)  — 수집 대상
//   Downloads and drivers: DT506428:IBM WebSphere …    → iFix 내려받기 문서 (ifix) — APAR 로 기존 공지와 잇는다
//   Fixes: 9.0.5.29-WS-WAS-IFDT509945                   → Fix Central 수정 파일 (ifix)
//   Problem solving information: …, Announcement … 등  → 그 밖의 안내 (info) — 보안공지 아님
// 보안공지가 아닌 문서를 수집에 넘기면 "안내 공지"로 목록에 섞이므로 여기서 걸러야 한다.
//
// 시험: node --test scripts/tests/security-mail.test.mjs

export type MailItemKind = "bulletin" | "ifix" | "info";

export type MailItem = {
  kind: MailItemKind;
  category: string; // 링크 앞머리 원문 (예: "Downloads and drivers")
  title: string; // 앞머리를 뗀 제목
  url: string; // 추적용 꼬리(?myns=…)를 뗀 주소
  node: string | null; // IBM 지원 문서 번호 (https://www.ibm.com/support/pages/node/<번호>)
  apar: string | null; // iFix 의 APAR 번호 (DT506428)
  abstract: string; // 링크 아래 한 줄 설명 (메일의 docAbstract 칸, 없으면 "")
  label: string; // 링크 글자 전체 ("종류: 제목" 그대로). 저장 파일의 한글 요약(ko)을 이 글자로 찾는다
};

/** HTML 글자 참조(&amp; 등)를 되돌리고 공백을 한 칸으로. 메일 본문은 IBM 이 만든 정해진 모양이라 이 정도면 충분하다. */
function decode(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * IBM 문서 주소에서 추적용 꼬리(myns·cm_sp 등)를 뗀다. 같은 문서가 메일마다 다른 꼬리를 달고 와도 하나로 보기 위함.
 * 메일 분류와 한글 정리 파일이 같은 함수를 써야 주소가 서로 맞는다.
 */
export function tidyUrl(href: string): string {
  const node = /ibm\.com\/support\/pages\/node\/(\d+)/i.exec(href);
  if (node) return `https://www.ibm.com/support/pages/node/${node[1]}`;
  return href.trim().replace(/[?&](myns|mynp|mync|cm_sp|source)=[^&]*/g, "").replace(/\?$/, "");
}

/** 링크 앞머리로 종류를 정한다. 모르는 앞머리는 보안공지로 보지 않는다(추측으로 수집하지 않음). */
export function kindOf(category: string, title: string): MailItemKind {
  const c = category.toLowerCase();
  if (c === "security bulletin" || /^security bulletin\b/i.test(title)) return "bulletin";
  if (c === "downloads and drivers" || c === "fixes") return "ifix";
  return "info";
}

/** 글에서 APAR 번호(DT + 숫자 6자리 안팎)를 찾는다. "IFDT509945" 처럼 붙어 있어도 찾는다. */
export function findApar(text: string): string | null {
  const m = /(?:^|[^A-Z0-9]|IF)(DT\d{5,7})(?![0-9])/i.exec(text);
  return m ? m[1].toUpperCase() : null;
}

/**
 * IBM 알림 메일 본문(HTML)에서 문서 링크를 뽑아 종류를 정한다.
 * 인자: html — 메일 본문 HTML
 * 돌려주는 값: MailItem 목록 (같은 주소는 한 번만). 머리·꼬리의 안내 링크(See what's new, Subscribe 등)는 뺀다.
 */
export function parseNotificationMail(html: string): MailItem[] {
  const out: MailItem[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a\s[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    // 이 링크 뒤, 다음 링크 앞에 있는 설명 칸(class="docAbstract"). Fix Central 링크는 글자가 파일 이름뿐이라 이 설명이 있어야 무엇을 고치는지 안다
    const after = html.slice((m.index ?? 0) + m[0].length);
    const nextLink = after.search(/<a\s/i);
    const abs = /class="docAbstract"[^>]*>([\s\S]*?)<\/td>/i.exec(nextLink >= 0 ? after.slice(0, nextLink) : after);
    const href = decode(m[1]);
    const text = decode(m[2]);
    // 문서 링크만: 지원 문서(node), Fix Central, 결함(Known Issue) 문서. 그 밖(구독 설정·포럼·커뮤니티 소식)은 안내 링크라 뺀다.
    const nodeMatch = /ibm\.com\/support\/pages\/node\/(\d+)/i.exec(href);
    const isFix = /ibm\.com\/support\/fixcentral\//i.test(href);
    const isDefect = /ibm\.com\/mysupport\/s\/defect\//i.test(href);
    if (!nodeMatch && !isFix && !isDefect) continue;
    const url = tidyUrl(href);
    if (seen.has(url)) continue;
    seen.add(url);
    // "종류: 제목" — 첫 쌍점 앞을 종류로 본다. 쌍점이 없으면 종류 없음(info)
    const sep = text.indexOf(":");
    const category = sep > 0 && sep <= 40 ? text.slice(0, sep).trim() : "";
    const title = sep > 0 && sep <= 40 ? text.slice(sep + 1).trim() : text;
    const kind = kindOf(category, title);
    out.push({
      kind,
      category,
      title: kind === "bulletin" ? title.replace(/^Security Bulletin:\s*/i, "Security Bulletin: ") : title,
      url,
      node: nodeMatch ? nodeMatch[1] : null,
      apar: kind === "ifix" ? findApar(`${title} ${href}`) : null,
      abstract: abs ? decode(abs[1]) : "",
      label: text,
    });
  }
  return out;
}

/** 메일 제목에서 받은 쪽이 알아보기 쉬운 짧은 이름. "FLASH:  Security Bulletin:  …" 의 겹친 공백을 하나로. */
export function tidySubject(subject: string): string {
  return subject.replace(/\s+/g, " ").trim();
}

// ── 여러 메일 한꺼번에 분류 ─────────────────────────────────────────────

/**
 * 저장해 둔 메일 한 통 (Claude 예약 작업이 회사 메일함에서 받아 .import/bulletins/mail/inbox/ 에 저장).
 * ko: 문서 링크별 한 줄 한글 요약 (2026-12-20 추가, 없어도 됨). 열쇠는 링크 글자 그대로("종류: 제목") 또는 IBM 문서 번호(node).
 *     규칙으로 한글 제목을 만들 수 없는 안내·수정본 줄을 화면에 한글로 보이기 위함 (koreanMailTitle 참고).
 */
export type SavedMail = { id: string; received: string; subject: string; html: string; ko?: Record<string, string> };

/** 요약을 찾을 때 비교용: 공백을 한 칸으로, 대소문자 무시 */
const koKey = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

/** 한글 요약 한 줄 다듬기: 공백 정리, 300자(DB 칸 길이)까지. 비면 null */
function tidyKo(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const t = s.replace(/\s+/g, " ").trim().slice(0, 300);
  return t || null;
}

/**
 * 저장 파일의 ko 묶음에서 이 문서의 한글 요약을 찾는다.
 * 인자: ko — SavedMail.ko, it — 문서 링크 하나
 * 돌려주는 값: 한글 요약 또는 null. 링크 글자가 똑같지 않아도(공백·대소문자) 찾고, 문서 번호로 적은 열쇠도 받는다.
 */
export function findKo(ko: Record<string, string> | undefined, it: Pick<MailItem, "label" | "title" | "node">): string | null {
  if (!ko) return null;
  const want = new Set([koKey(it.label), koKey(it.title)]);
  for (const [k, v] of Object.entries(ko)) {
    if (want.has(koKey(k)) || (it.node && k.trim() === it.node)) return tidyKo(v);
  }
  return null;
}

/**
 * 메일 파일 내용을 읽는다. 두 가지 모양을 받는다.
 *   .json — { "id", "received", "subject", "html" }
 *   .html — 첫 줄이 <!-- {"id":…,"received":…,"subject":…} --> 이고 그 아래가 메일 본문 HTML 그대로
 *           (Claude 가 긴 HTML 을 JSON 문자열로 옮기다 따옴표·역슬래시가 깨지는 일을 피하려고 이 모양을 쓴다)
 * 인자: name — 파일 이름(확장자로 모양을 정한다), text — 파일 내용
 * 돌려주는 값: SavedMail
 * 오류: 모양이 다르거나 id·received·html 이 없으면 Error (메시지에 무엇이 빠졌는지)
 */
export function parseSavedMail(name: string, text: string): SavedMail {
  const body = text.replace(/^﻿/, "");
  let m: Partial<SavedMail>;
  if (name.toLowerCase().endsWith(".html")) {
    const head = /^\s*<!--\s*(\{[\s\S]*?\})\s*-->\r?\n?/.exec(body);
    if (!head) throw new Error("첫 줄에 <!-- {\"id\":…,\"received\":…,\"subject\":…} --> 가 없습니다");
    m = { ...JSON.parse(head[1]), html: body.slice(head[0].length) };
  } else {
    m = JSON.parse(body);
  }
  if (!m?.id || !m.received || typeof m.html !== "string" || !m.html.trim()) {
    throw new Error("id·received·html 이 필요합니다");
  }
  // ko 는 있어도 되고 없어도 된다. 모양이 틀리면(배열·글자 아닌 값) 버린다 — 요약이 없을 뿐 분류는 그대로 해야 하므로
  const ko: Record<string, string> = {};
  if (m.ko && typeof m.ko === "object" && !Array.isArray(m.ko)) {
    for (const [k, v] of Object.entries(m.ko)) if (typeof v === "string" && v.trim()) ko[k] = v;
  }
  const out: SavedMail = { id: String(m.id), received: String(m.received), subject: String(m.subject ?? ""), html: m.html };
  if (Object.keys(ko).length) out.ko = ko;
  return out;
}

export type MailReport = {
  newBulletins: { node: string; title: string; received: string }[]; // 수집에 넘길 새 공지 번호
  knownBulletins: { node: string; title: string }[]; // 이미 DB·번호 파일에 있는 공지
  ifixes: { apar: string | null; title: string; url: string; doc: string | null }[]; // doc: 그 APAR 를 가진 공지 문서 번호(없으면 null)
  info: { title: string; url: string }[]; // 보안공지 아님
};

/**
 * 메일들을 분류한다.
 * 인자: mails — 저장해 둔 메일들
 *       known — 이미 아는 공지 번호 (DB 의 doc_no + 번호 파일의 번호)
 *       aparToDoc — APAR → 그 APAR 가 적힌 공지 문서 번호 (DB 의 apars 칸으로 만든다)
 * 돌려주는 값: MailReport. 같은 문서가 여러 메일에 나와도 한 번만 센다.
 */
export function classifyMails(mails: SavedMail[], known: Set<string>, aparToDoc: Map<string, string>): MailReport {
  const r: MailReport = { newBulletins: [], knownBulletins: [], ifixes: [], info: [] };
  const seen = new Set<string>();
  // 받은 순서대로 보아야 "처음 알게 된 날"이 맞다
  for (const mail of [...mails].sort((a, b) => a.received.localeCompare(b.received))) {
    for (const it of parseNotificationMail(mail.html)) {
      if (seen.has(it.url)) continue;
      seen.add(it.url);
      if (it.kind === "bulletin" && it.node) {
        if (known.has(it.node)) r.knownBulletins.push({ node: it.node, title: it.title });
        else r.newBulletins.push({ node: it.node, title: it.title, received: mail.received });
      } else if (it.kind === "ifix") {
        r.ifixes.push({ apar: it.apar, title: it.title, url: it.url, doc: it.apar ? (aparToDoc.get(it.apar) ?? null) : null });
      } else {
        r.info.push({ title: it.title, url: it.url });
      }
    }
  }
  return r;
}

/** 화면 "최근 IBM 알림" 칸에 넣을 한 줄 (DB security_mail_items 와 같은 모양). */
export type MailItemRow = {
  url: string;
  received_at: string; // 이 문서가 처음 실린 메일을 받은 시각 (ISO)
  kind: MailItemKind;
  category: string;
  title: string;
  node: string | null;
  apar: string | null;
  doc_no: string | null; // 관련 보안공지 번호: 보안공지는 자기 번호, 수정본은 APAR 로 찾은 공지, 못 찾으면 null
  title_ko: string | null; // 저장 파일에 적힌 한 줄 한글 요약 (없으면 null — 화면이 규칙으로 만든다)
};

/**
 * 메일들 속 문서 링크를 화면 표시용 줄로 만든다 (2026-12-18).
 * 인자: mails — 저장해 둔 메일들, aparToDoc — APAR → 공지 문서 번호 (classifyMails 와 같은 것)
 * 돌려주는 값: 문서 주소마다 한 줄. 같은 주소가 여러 메일에 나오면 가장 먼저 받은 메일 것으로 남긴다
 *             (DB 에도 url 이 하나뿐이라, 늦게 받은 메일이 날짜를 덮지 않게).
 * 제목은 DB 칸 길이(1000자)에 맞춰 자른다.
 * 한글 요약(title_ko)은 먼저 받은 메일에 없고 나중 메일에만 있으면 나중 것을 쓴다 (날짜는 그대로 먼저 받은 것).
 */
export function mailItemRows(mails: SavedMail[], aparToDoc: Map<string, string>): MailItemRow[] {
  const out = new Map<string, MailItemRow>();
  for (const mail of [...mails].sort((a, b) => a.received.localeCompare(b.received))) {
    for (const it of parseNotificationMail(mail.html)) {
      const prev = out.get(it.url);
      if (prev) {
        if (!prev.title_ko) prev.title_ko = findKo(mail.ko, it);
        continue;
      }
      const doc = it.kind === "bulletin" ? it.node : it.apar ? (aparToDoc.get(it.apar) ?? null) : null;
      // Fix Central 줄은 제목이 파일 이름뿐(9.0.5.29-WS-WAS-IFDT509945)이라 설명을 붙인다. 다른 줄은 설명이 제목과 같아 붙이지 않는다
      const title = it.category === "Fixes" && it.abstract && it.abstract !== it.title ? `${it.title} — ${it.abstract}` : it.title;
      out.set(it.url, {
        url: it.url,
        received_at: mail.received,
        kind: it.kind,
        category: it.category.slice(0, 100),
        title: (title || it.url).slice(0, 1000),
        node: it.node,
        apar: it.apar,
        doc_no: doc,
        title_ko: findKo(mail.ko, it),
      });
    }
  }
  return [...out.values()];
}

// ── 문서별 한글 정리 (2026-12-25) ───────────────────────────────────────

/** 알림 상세 화면에 보일 한글 정리. DB security_mail_items.brief 와 같은 모양 */
export type SbBrief = {
  what: string; // 어떤 내용인가
  why: string; // IBM 이 왜 올렸나
  action: string | null; // 우리가 할 일 (없으면 null)
  basis: "page" | "mail"; // page: IBM 문서 원문을 읽고 씀, mail: 원문은 로그인이 필요해 메일 글자만 보고 씀
  docs: string[]; // 관련 보안공지 문서 번호 (APAR 가 메일에 없어 자동으로 못 이은 것까지)
  checked_on: string | null; // 원문을 확인한 날 YYYY-MM-DD
};

const BRIEF_MAX = 2000;

/**
 * 한글 정리 하나를 읽는다 (정리 파일의 한 항목, 또는 DB 의 brief 칸).
 * 돌려주는 값: SbBrief. what·why 가 없거나 모양이 다르면 null — 반쪽 정리를 화면에 보이지 않는다.
 * basis 를 적지 않았으면 "mail" 로 본다(원문을 읽었다고 잘못 말하지 않게).
 */
export function parseBrief(v: unknown): SbBrief | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  // 줄바꿈은 살리고(화면에서 줄로 보임) 앞뒤 공백만 뗀다
  const str = (x: unknown) => (typeof x === "string" ? x.replace(/\r\n/g, "\n").trim().slice(0, BRIEF_MAX) : "");
  const what = str(o.what);
  const why = str(o.why);
  if (!what || !why) return null;
  return {
    what,
    why,
    action: str(o.action) || null,
    basis: o.basis === "page" ? "page" : "mail",
    docs: Array.isArray(o.docs) ? [...new Set(o.docs.map(String).filter((d) => /^\d{6,9}$/.test(d)))] : [],
    checked_on: typeof o.checked_on === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.checked_on) ? o.checked_on : null,
  };
}

/**
 * 정리 파일(.import/bulletins/mail/brief/<이름>.json) 하나를 읽는다.
 * 모양: [ { "urls": ["문서 주소", …], "what": …, "why": …, "action": …, "basis": …, "docs": […], "checked_on": … }, … ]
 *       urls 에 여러 주소를 적으면 같은 정리를 함께 쓴다 (플랫폼만 다른 설치 파일 7개 등).
 * 돌려주는 값: items — [주소, 정리] 목록, bad — 읽지 못한 항목의 설명 (부르는 쪽이 경고로 보여 준다)
 * 오류: JSON 이 깨졌거나 목록이 아니면 Error
 */
export function parseBriefFile(text: string): { items: [string, SbBrief][]; bad: string[] } {
  const list = JSON.parse(text.replace(/^\uFEFF/, ""));
  if (!Array.isArray(list)) throw new Error("정리 파일은 [ … ] 목록이어야 합니다");
  const items: [string, SbBrief][] = [];
  const bad: string[] = [];
  list.forEach((e, i) => {
    const urls = Array.isArray(e?.urls) ? e.urls.filter((u: unknown): u is string => typeof u === "string" && /^https:\/\/www\.ibm\.com\//.test(u)) : [];
    const b = parseBrief(e);
    if (!urls.length) bad.push(`${i + 1}번째: urls 에 https://www.ibm.com/ 주소가 없습니다`);
    else if (!b) bad.push(`${i + 1}번째: what·why 가 비어 있습니다`);
    else for (const u of urls) items.push([tidyUrl(u), b]);
  });
  return { items, bad };
}

/**
 * IBM 지원 문서 글자(htmlToText 결과)에서 본문만 남긴다. 한글 정리를 쓸 때 읽기 위한 것이라 DB 에는 넣지 않는다.
 * 앞의 검색 안내("No results were found …")와 뒤의 의견 보내기, 제품 분류용 JSON 줄을 뺀다.
 */
export function ibmDocBody(text: string): string {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const start = lines.findIndex((l) => l.startsWith("Search results are not available at this time"));
  const end = lines.findIndex((l) => l.startsWith("Was this topic helpful"));
  const modified = lines.indexOf("Modified date:");
  const body = lines.slice(start + 1, end > start ? end : undefined).filter((l) => !l.startsWith("[{"));
  if (modified > 0 && lines[modified + 1]) body.push(`(문서 고친 날: ${lines[modified + 1]})`);
  return body.join("\n");
}

/** 분류 결과를 사람이 읽는 Markdown 으로 (기록 파일·로그용). */
export function reportMarkdown(r: MailReport, day: string, mailCount: number): string {
  const L = [`## ${day} 메일 분류 (IBM 알림 ${mailCount}통)`, ""];
  L.push(`- 새 보안공지 ${r.newBulletins.length}건 → 번호 파일에 더해 수집`);
  for (const b of r.newBulletins) L.push(`  - ${b.node} ${b.title}`);
  L.push(`- 이미 있는 보안공지 ${r.knownBulletins.length}건`);
  L.push(`- iFix·수정 파일 ${r.ifixes.length}건`);
  for (const f of r.ifixes) {
    const where = f.doc ? `공지 ${f.doc} 의 iFix` : f.apar ? "관련 공지가 시스템에 없음(예전 공지)" : "APAR 번호 없음";
    L.push(`  - ${f.apar ?? "-"} ${where}: ${f.title}`);
  }
  L.push(`- 그 밖의 안내 ${r.info.length}건 (보안공지 아님)`);
  for (const i of r.info) L.push(`  - ${i.title}`);
  return L.join("\n") + "\n";
}
