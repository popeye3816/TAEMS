// 단위 시험: src/lib/security-mail.ts (IBM 알림 메일 분류)
//
// 실행: npm run test:securitymail   (= node --test scripts/tests/security-mail.test.mjs)
// 자료: scripts/tests/fixtures/ibm-mail/*.json — 2026-12-15~18 실제로 받은 IBM My Notifications 메일 3통
//       (링크·제목은 원문 그대로, 꼬리말의 받는 사람 주소는 뺐다). DB·인터넷 없이 돈다.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  classifyMails,
  findApar,
  kindOf,
  mailItemRows,
  parseNotificationMail,
  parseSavedMail,
  reportMarkdown,
  tidySubject,
} from "../../src/lib/security-mail.ts";

const load = (name) =>
  JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/ibm-mail/${name}`, import.meta.url)), "utf8"));
const flash = load("flash-20261215.json");
const digest = load("digest-20261216.json");
const info = load("info-20261217.json");

// ── 한 통 읽기 ──────────────────────────────────────────────────────────

test("보안공지 FLASH 메일: 공지 1건, 번호·제목, 안내 링크는 빠진다", () => {
  const items = parseNotificationMail(flash.html);
  assert.equal(items.length, 1); // See what's new·Subscribe·Feedback·Forum 은 문서 링크가 아니라 빠짐
  assert.deepEqual(
    { kind: items[0].kind, node: items[0].node, url: items[0].url, apar: items[0].apar },
    { kind: "bulletin", node: "7300800", url: "https://www.ibm.com/support/pages/node/7300800", apar: null },
  );
  assert.match(items[0].title, /^Security Bulletin: IBM WebSphere Application Server .* \(CVE-2026-148670\)$/);
});

test("묶음 알림(12-16): iFix 문서 8건·안내 1건, 보안공지는 0건", () => {
  const items = parseNotificationMail(digest.html);
  const by = (k) => items.filter((i) => i.kind === k);
  assert.equal(by("bulletin").length, 0);
  assert.equal(by("ifix").length, 8);
  assert.equal(by("info").length, 1);
  // APAR: DT 번호가 제목 앞에 붙은 것·Fix Central 의 IFDT 둘 다 읽고, 없는 것(예전 공지 iFix 문서)은 null
  assert.deepEqual(
    by("ifix").map((i) => i.apar),
    [null, null, "DT506428", "DT508963", "DT507377", "DT508542", "DT509945", "DT509945"],
  );
  // Fix Central 주소는 추적용 꼬리를 떼서, 버전이 다른 두 수정 파일이 서로 다른 주소로 남는다
  const fixes = by("ifix").filter((i) => i.category === "Fixes").map((i) => i.url);
  assert.equal(new Set(fixes).size, 2);
  assert.ok(fixes.every((u) => !/myns|cm_sp/.test(u)), fixes.join(" "));
});

test("일반 안내 메일(12-18): 보안공지 아님", () => {
  const items = parseNotificationMail(info.html);
  assert.deepEqual(items.map((i) => [i.kind, i.node]), [["info", "7275155"]]);
});

test("빈 본문·링크 없는 본문", () => {
  assert.deepEqual(parseNotificationMail(""), []);
  assert.deepEqual(parseNotificationMail("<p>IBM My Notifications</p>"), []);
});

// ── 작은 함수 ──────────────────────────────────────────────────────────

test("kindOf: 앞머리로 종류, 모르는 앞머리는 보안공지로 보지 않는다", () => {
  assert.equal(kindOf("Security bulletin", "Security Bulletin: x"), "bulletin");
  assert.equal(kindOf("", "Security Bulletin: x"), "bulletin"); // 앞머리 없이 제목만 온 경우
  assert.equal(kindOf("Downloads and drivers", "DT506428:x"), "ifix");
  assert.equal(kindOf("Fixes", "9.0.5.29-WS-WAS-IFDT509945"), "ifix");
  assert.equal(kindOf("Problem solving information", "x"), "info");
  assert.equal(kindOf("Announcement", "Upcoming Changes"), "info");
});

test("findApar: 여러 모양의 APAR 번호", () => {
  assert.equal(findApar("DT506428:IBM WebSphere"), "DT506428");
  assert.equal(findApar("9.0.5.29-WS-WAS-IFDT509945"), "DT509945");
  assert.equal(findApar("fixids=8.5.5.31-WS-WAS-IFDT509945&x"), "DT509945");
  assert.equal(findApar("no apar here"), null);
  assert.equal(findApar("XDT1234567890"), null); // 다른 낱말 속 글자는 아님
});

test("tidySubject: 겹친 공백을 하나로", () => {
  assert.equal(tidySubject("FLASH:  Security Bulletin:  IBM  (2026.12.15)"), "FLASH: Security Bulletin: IBM (2026.12.15)");
});

// ── 여러 통 분류 ────────────────────────────────────────────────────────

test("classifyMails: 이미 아는 공지는 새 공지로 세지 않고, iFix 는 APAR 로 공지와 잇는다", () => {
  const known = new Set(["7300800"]);
  const aparToDoc = new Map([["DT506428", "7300764"], ["DT508963", "7300800"], ["DT507377", "7300776"], ["DT508542", "7300780"]]);
  const r = classifyMails([info, digest, flash], known, aparToDoc);
  assert.deepEqual(r.newBulletins, []);
  assert.deepEqual(r.knownBulletins.map((b) => b.node), ["7300800"]);
  assert.deepEqual(
    r.ifixes.map((f) => [f.apar, f.doc]),
    [[null, null], [null, null], ["DT506428", "7300764"], ["DT508963", "7300800"], ["DT507377", "7300776"], ["DT508542", "7300780"], ["DT509945", null], ["DT509945", null]],
  );
  assert.equal(r.info.length, 2);
});

test("classifyMails: 처음 보는 공지는 새 공지, 같은 공지가 두 메일에 있어도 한 번, 받은 날은 먼저 받은 메일", () => {
  const later = { ...flash, id: "again", received: "2026-12-17T00:00:00Z" };
  const r = classifyMails([later, flash], new Set(), new Map());
  assert.deepEqual(r.newBulletins.map((b) => [b.node, b.received]), [["7300800", "2026-12-15T21:01:48Z"]]);
});

test("reportMarkdown: 사람이 읽는 요약", () => {
  const r = classifyMails([flash, digest], new Set(), new Map([["DT506428", "7300764"]]));
  const md = reportMarkdown(r, "2026-12-18", 2);
  assert.match(md, /^## 2026-12-18 메일 분류 \(IBM 알림 2통\)/);
  assert.match(md, /새 보안공지 1건/);
  assert.match(md, /7300800 Security Bulletin:/);
  assert.match(md, /DT506428 공지 7300764 의 iFix/);
  assert.match(md, /관련 공지가 시스템에 없음/);
  assert.match(md, /그 밖의 안내 1건/);
});

// ── 수집 상태 (화면 "마지막 확인") ─────────────────────────────────────

import { collectStatus, SB_STALE_HOURS } from "../../src/lib/security-bulletins.ts";

const NOW = Date.parse("2026-12-18T02:00:00Z"); // 한국 12-18 11:00
const run = (iso, source, ok, extra = {}) => ({ ran_at: iso, source, ok, new_count: 0, summary: `${source} ${ok ? "성공" : "실패"}`, ...extra });

test("collectStatus: 오늘 수집 성공 → 정상, 메일 분류도 함께 보인다", () => {
  const s = collectStatus([run("2026-12-18T01:30:00Z", "mail", true), run("2026-12-18T01:26:00Z", "collect", true)], NOW);
  assert.equal(s.level, "ok");
  assert.equal(s.lastOk.ran_at, "2026-12-18T01:26:00Z");
  assert.equal(s.lastMail.source, "mail");
  assert.equal(s.message, null);
});

test("collectStatus: 가장 최근 수집이 실패 → 경고, 마지막 성공은 그 전 것", () => {
  const s = collectStatus([run("2026-12-17T00:30:00Z", "collect", false, { summary: "CSAF 목록을 받지 못함" }), run("2026-12-16T00:30:00Z", "collect", true)], NOW);
  assert.equal(s.level, "warn");
  assert.match(s.message, /가장 최근 수집이 실패했습니다: CSAF 목록을 받지 못함/);
  assert.equal(s.lastOk.ran_at, "2026-12-16T00:30:00Z");
});

test("collectStatus: 마지막 성공이 36시간 넘음 → 경고 (경계: 36시간은 정상)", () => {
  const at = (h) => new Date(NOW - h * 3_600_000).toISOString();
  assert.equal(collectStatus([run(at(SB_STALE_HOURS), "collect", true)], NOW).level, "ok");
  const s = collectStatus([run(at(SB_STALE_HOURS + 1), "collect", true)], NOW);
  assert.equal(s.level, "warn");
  assert.match(s.message, /1일 넘게 지났습니다.*TaemsSecurityBulletinDaily/);
});

test("collectStatus: 기록이 없거나 메일 분류만 있으면 '수집 기록 없음'", () => {
  assert.equal(collectStatus([], NOW).level, "none");
  const s = collectStatus([run("2026-12-18T01:30:00Z", "mail", true)], NOW);
  assert.equal(s.level, "none");
  assert.equal(s.lastMail.source, "mail");
});

// ── 저장된 메일 파일 읽기 ───────────────────────────────────────────────

test("parseSavedMail: .html 은 첫 줄 정보 + 본문 그대로, .json 은 그대로", () => {
  const html = '<p>본문 "따옴표" \\ 역슬래시</p>';
  const m = parseSavedMail("a.html", `<!-- {"id":"X1","received":"2026-12-18T00:00:00Z","subject":"제목"} -->\n${html}`);
  assert.deepEqual(m, { id: "X1", received: "2026-12-18T00:00:00Z", subject: "제목", html });
  // 메모장 BOM·CRLF 줄바꿈도 읽는다
  const m2 = parseSavedMail("b.HTML", `\uFEFF<!-- {"id":"X2","received":"r"} -->\r\n<p>x</p>`);
  assert.deepEqual([m2.id, m2.subject, m2.html], ["X2", "", "<p>x</p>"]);
  assert.equal(parseSavedMail("c.json", JSON.stringify(flash)).id, flash.id);
});

test("parseSavedMail: 모양이 다르면 무엇이 빠졌는지 알려 준다", () => {
  assert.throws(() => parseSavedMail("a.html", "<p>정보 줄 없음</p>"), /첫 줄에 <!-- \{"id"/);
  assert.throws(() => parseSavedMail("a.html", '<!-- {"id":"X"} -->\n<p>x</p>'), /id·received·html 이 필요합니다/);
  assert.throws(() => parseSavedMail("a.html", '<!-- {"id":"X","received":"r"} -->\n   '), /html 이 필요합니다/); // 본문 없음
  assert.throws(() => parseSavedMail("a.json", "{ 깨짐"), SyntaxError);
});

// ── 최근 IBM 알림 (화면 칸, 2026-12-18) ─────────────────────────────────

import { sbMailKindLabel } from "../../src/lib/security-bulletins.ts";

const APAR_MAP = new Map([["DT506428", "7300764"], ["DT508963", "7300800"], ["DT507377", "7300776"], ["DT508542", "7300780"]]);

test("mailItemRows: 세 통의 문서가 주소마다 한 줄, 종류별 수와 관련 공지 번호", () => {
  const rows = mailItemRows([info, digest, flash], APAR_MAP);
  const count = (k) => rows.filter((r) => r.kind === k).length;
  assert.equal(rows.length, 11); // 보안공지 1 + 수정본 8 + 안내 2
  assert.deepEqual([count("bulletin"), count("ifix"), count("info")], [1, 8, 2]);
  assert.equal(new Set(rows.map((r) => r.url)).size, rows.length);
  // 보안공지는 자기 번호, 수정본은 APAR 로 찾은 공지, 못 찾거나 APAR 가 없으면 null
  assert.equal(rows.find((r) => r.kind === "bulletin").doc_no, "7300800");
  const byApar = Object.fromEntries(rows.filter((r) => r.apar).map((r) => [r.apar, r.doc_no]));
  assert.deepEqual(byApar, { DT506428: "7300764", DT508963: "7300800", DT507377: "7300776", DT508542: "7300780", DT509945: null });
  assert.ok(rows.filter((r) => r.kind === "info").every((r) => r.doc_no === null && r.apar === null));
  // 받은 시각은 그 문서가 실린 메일 것 (DB 칸 그대로)
  assert.equal(rows.find((r) => r.kind === "bulletin").received_at, flash.received);
  assert.ok(rows.filter((r) => r.kind === "ifix").every((r) => r.received_at === digest.received));
});

test("mailItemRows: 같은 문서가 두 메일에 있으면 먼저 받은 메일 날짜 한 줄 (넣는 순서와 무관)", () => {
  const later = { ...flash, id: "again", received: "2026-12-17T00:00:00Z" };
  for (const order of [[later, flash], [flash, later]]) {
    const rows = mailItemRows(order, new Map());
    assert.equal(rows.length, 1);
    assert.equal(rows[0].received_at, "2026-12-15T21:01:48Z");
  }
});

test("mailItemRows: 경계 — 메일 없음·문서 링크 없는 메일은 빈 목록, 긴 제목은 1000자로 자른다", () => {
  assert.deepEqual(mailItemRows([], new Map()), []);
  assert.deepEqual(mailItemRows([{ id: "x", received: "2026-12-18T00:00:00Z", subject: "", html: "<p>본문만</p>" }], new Map()), []);
  const long = "A".repeat(1500);
  const html = `<a href="https://www.ibm.com/support/pages/node/1234567">Problem solving information: ${long}</a>`;
  const [row] = mailItemRows([{ id: "y", received: "2026-12-18T00:00:00Z", subject: "", html }], new Map());
  assert.equal(row.title.length, 1000);
  assert.deepEqual([row.kind, row.node, row.category], ["info", "1234567", "Problem solving information"]);
});

test("sbMailKindLabel: 종류 이름표, 모르는 값은 '안내' (보안공지로 잘못 보이지 않게)", () => {
  assert.deepEqual(sbMailKindLabel("bulletin"), { label: "보안공지", tone: "red" });
  assert.deepEqual(sbMailKindLabel("ifix"), { label: "수정본", tone: "blue" });
  assert.deepEqual(sbMailKindLabel("info"), { label: "안내", tone: "slate" });
  assert.deepEqual(sbMailKindLabel("이상한값"), { label: "안내", tone: "slate" });
});

test("parseNotificationMail: 링크 아래 설명(docAbstract)을 읽고, mailItemRows 는 Fix Central 줄에만 붙인다", () => {
  const items = parseNotificationMail(digest.html);
  const fix = items.find((i) => i.category === "Fixes");
  assert.match(fix.abstract, /^OIDC client appends 'null' to url/);
  assert.equal(parseNotificationMail(flash.html)[0].abstract.length > 0, true);
  const rows = mailItemRows([digest], new Map());
  const fixRows = rows.filter((r) => r.url.includes("fixcentral"));
  assert.equal(fixRows.length, 2);
  assert.ok(fixRows.every((r) => /^\d\.\d\.\d\.\d+-WS-WAS-IFDT509945 — OIDC client appends 'null'/.test(r.title)), fixRows.map((r) => r.title).join(" | "));
  // 그 밖의 줄은 제목 그대로 (설명을 겹쳐 붙이지 않음)
  assert.ok(rows.filter((r) => !r.url.includes("fixcentral")).every((r) => !r.title.includes(" — ")));
});

test("parseNotificationMail: 설명 칸이 없으면 빈 글자, 다음 링크의 설명을 끌어오지 않는다", () => {
  const html = `<a href="https://www.ibm.com/support/pages/node/1">Fixes: A</a><a href="https://www.ibm.com/support/pages/node/2">Fixes: B</a><td class="docAbstract">B 설명</td>`;
  const [a, b] = parseNotificationMail(html);
  assert.equal(a.abstract, "");
  assert.equal(b.abstract, "B 설명");
});

// ── 한글 요약 (2026-12-20: 한글 제목 위, 영문 원문 아래) ────────────────

import { koreanMailTitle } from "../../src/lib/security-bulletins.ts";
import { findKo } from "../../src/lib/security-mail.ts";

const INFO_LABEL = "Problem solving information: Why does the query SELECT ME_UUID,INC_UUID,VERSION,MIGRATION_VERSION FROM .SIBOWNER hold a long running lock on the SIBOWNER table and what is its impact?";

test("parseSavedMail: 첫 줄의 ko(문서별 한글 요약)를 읽고, 모양이 틀린 값은 버린다", () => {
  const head = { id: "K1", received: "2026-12-20T00:00:00Z", subject: "s", ko: { [INFO_LABEL]: "SIBOWNER 표 잠금이 오래가는 이유와 영향", "7300800": " 보안공지 요약 ", 빈값: "  ", 숫자: 3 } };
  const m = parseSavedMail("a.html", `<!-- ${JSON.stringify(head)} -->\n<p>x</p>`);
  // 빈 글자·글자 아닌 값은 빠짐 (JS 는 숫자 모양 열쇠를 앞에 두므로 순서는 보지 않는다)
  assert.deepEqual(Object.keys(m.ko).sort(), ["7300800", INFO_LABEL].sort());
  // ko 가 배열이거나 없으면 ko 칸 자체가 없다 (예전 파일과 같은 모양)
  assert.equal(parseSavedMail("b.html", `<!-- {"id":"K2","received":"r","ko":["x"]} -->\n<p>x</p>`).ko, undefined);
  assert.equal(parseSavedMail("c.html", `<!-- {"id":"K3","received":"r"} -->\n<p>x</p>`).ko, undefined);
});

test("findKo: 링크 글자(공백·대소문자 무시)나 문서 번호로 찾고, 없으면 null", () => {
  const it = { label: INFO_LABEL, title: INFO_LABEL.replace(/^[^:]+:\s*/, ""), node: "7275155" };
  assert.equal(findKo({ [INFO_LABEL.toUpperCase().replace(/ /g, "  ")]: "요약 A" }, it), "요약 A");
  assert.equal(findKo({ [it.title]: "요약 B" }, it), "요약 B"); // 앞머리 없이 적어도
  assert.equal(findKo({ "7275155": "  요약   C " }, it), "요약 C"); // 문서 번호 열쇠, 공백 정리
  assert.equal(findKo({ 다른문서: "x" }, it), null);
  assert.equal(findKo(undefined, it), null);
  assert.equal(findKo({ "7275155": "가".repeat(400) }, it).length, 300); // DB 칸 길이까지
});

test("mailItemRows: 저장 파일의 한글 요약이 title_ko 로 들어가고, 없으면 null", () => {
  const withKo = { ...info, ko: { [INFO_LABEL]: "SIBOWNER 표 잠금이 오래가는 이유와 영향" } };
  const [row] = mailItemRows([withKo], new Map());
  assert.equal(row.title_ko, "SIBOWNER 표 잠금이 오래가는 이유와 영향");
  assert.ok(mailItemRows([flash, digest], APAR_MAP).every((r) => r.title_ko === null));
});

test("mailItemRows: 먼저 받은 메일에 요약이 없고 나중 메일에만 있으면, 날짜는 먼저 것·요약은 나중 것", () => {
  const first = { ...info, id: "i1", received: "2026-12-17T00:00:00Z" };
  const later = { ...info, id: "i2", received: "2026-12-19T00:00:00Z", ko: { "7275155": "나중 요약" } };
  for (const order of [[first, later], [later, first]]) {
    const [row] = mailItemRows(order, new Map());
    assert.deepEqual([row.received_at, row.title_ko], ["2026-12-17T00:00:00Z", "나중 요약"]);
  }
});

test("koreanMailTitle: 보안공지는 시스템의 한글 제목 → 요약 → '시스템 반영 전'", () => {
  const b = { kind: "bulletin", title: "Security Bulletin: IBM WebSphere …", apar: null };
  assert.equal(koreanMailTitle(b, "WAS·Liberty: 서버 측 요청 위조(SSRF)"), "WAS·Liberty: 서버 측 요청 위조(SSRF)");
  assert.equal(koreanMailTitle({ ...b, title_ko: "요약 제목" }, "공지 한글 제목"), "공지 한글 제목"); // 공지 제목이 우선
  assert.equal(koreanMailTitle({ ...b, title_ko: "요약 제목" }), "요약 제목");
  assert.equal(koreanMailTitle(b), "IBM 보안공지 (시스템 반영 전)");
});

test("koreanMailTitle: 수정본은 관련 공지 → 요약 → 파일 이름 규칙 → APAR, 영문을 그대로 내보내지 않는다", () => {
  const ifix = (title, apar = null, title_ko = null) => ({ kind: "ifix", category: "Fixes", title, apar, title_ko });
  assert.equal(koreanMailTitle(ifix("DT506428:IBM WebSphere …", "DT506428"), "WAS·Liberty: XmlSchema 서비스 거부"), "수정본 DT506428 — WAS·Liberty: XmlSchema 서비스 거부");
  assert.equal(koreanMailTitle(ifix("x", null), "공지"), "수정본 — 공지"); // APAR 없는 수정본
  assert.equal(koreanMailTitle(ifix("9.0.5.29-WS-WAS-IFDT509945 — OIDC …", "DT509945", "WAS 9.0.5.29 OIDC null 문제 수정본")), "WAS 9.0.5.29 OIDC null 문제 수정본");
  assert.equal(koreanMailTitle(ifix("9.0.5.29-WS-WAS-IFDT509945 — OIDC client appends 'null'", "DT509945")), "WAS 9.0.5.29 수정본 DT509945");
  // 2026-12-19 실제 메일의 Java SDK 설치 파일 7종 중 대표·표에 없는 플랫폼
  const sdk = (p) => ifix(`Installation Manager: IBM SDK, Java(TM) Technology Edition, Version 8.0.8.76 for ${p}, packaged as ibm-java-sdk.zip.`);
  assert.equal(koreanMailTitle(sdk("Linux 64-bit on Intel/ AMD")), "IBM Java SDK 8.0.8.76 설치 파일 (Linux x86-64)");
  assert.equal(koreanMailTitle(sdk("all platforms")), "IBM Java SDK 8.0.8.76 설치 파일 (전체 플랫폼)");
  assert.equal(koreanMailTitle(sdk("Solaris SPARC")), "IBM Java SDK 8.0.8.76 설치 파일 (Solaris SPARC)");
  assert.equal(koreanMailTitle(ifix("IBM Semeru Runtime Certified Edition Version 17 for WebSphere Liberty using Installation Manager")), "IBM Semeru Runtime 17 설치 파일 (Liberty용)");
  assert.equal(koreanMailTitle(ifix("WEBSPHERE APPLICATION SERVER IS AFFECTED BY MULTIPLE VULNERABILITIES IN SIP", "DT500001")), "수정본 DT500001");
  assert.equal(koreanMailTitle(ifix("WEBSPHERE APPLICATION SERVER IS AFFECTED BY MULTIPLE VULNERABILITIES IN SIP")), "IBM 수정 파일");
});

test("koreanMailTitle: 안내는 요약 → 'IBM 안내 문서', 모르는 종류도 안내로", () => {
  assert.equal(koreanMailTitle({ kind: "info", title: INFO_LABEL, apar: null, title_ko: "  SIBOWNER 표  잠금 " }), "SIBOWNER 표 잠금");
  assert.equal(koreanMailTitle({ kind: "info", title: INFO_LABEL, apar: null, title_ko: "   " }), "IBM 안내 문서"); // 빈 요약
  assert.equal(koreanMailTitle({ kind: "info", title: INFO_LABEL, apar: null }), "IBM 안내 문서");
  assert.equal(koreanMailTitle({ kind: "이상한값", title: "x", apar: null }), "IBM 안내 문서");
});

// ── 문서별 한글 정리 (2026-12-25: 알림을 누르면 내용·올린 이유를 먼저 보여 준다) ──

import { mailKindHelp, mailRelatedDocs } from "../../src/lib/security-bulletins.ts";
import { ibmDocBody, parseBrief, parseBriefFile, tidyUrl } from "../../src/lib/security-mail.ts";

const BRIEF = { what: "내용", why: "이유", action: "할 일", basis: "page", docs: ["7300800"], checked_on: "2026-12-25" };

test("parseBrief: 정상 값은 그대로, 내용·이유가 비면 null (반쪽 정리를 보이지 않는다)", () => {
  assert.deepEqual(parseBrief(BRIEF), BRIEF);
  for (const bad of [null, undefined, "글자", [], {}, { what: "내용" }, { what: "내용", why: "  " }, { what: 3, why: "이유" }]) assert.equal(parseBrief(bad), null, JSON.stringify(bad));
});

test("parseBrief: 모자란 칸은 안전한 쪽으로 — 근거를 안 적으면 mail, 이상한 번호·날짜는 버림, 긴 글은 2000자", () => {
  assert.deepEqual(parseBrief({ what: " 가\r\n나 ", why: "다" }), { what: "가\n나", why: "다", action: null, basis: "mail", docs: [], checked_on: null });
  const b = parseBrief({ ...BRIEF, basis: "원문", docs: ["7300800", 7300800, "../x", "12"], checked_on: "12/25", action: " ", what: "가".repeat(3000) });
  assert.deepEqual([b.basis, b.docs, b.checked_on, b.action, b.what.length], ["mail", ["7300800"], null, null, 2000]);
});

test("parseBriefFile: 여러 주소가 정리 하나를 함께 쓰고, 추적 꼬리를 떼며, 모자란 항목은 이유를 알려 준다", () => {
  const { items, bad } = parseBriefFile("\uFEFF" + JSON.stringify([
    { ...BRIEF, urls: ["https://www.ibm.com/support/pages/node/7300800?myns=swgother&cm_sp=x", "https://www.ibm.com/support/pages/node/7300799"] },
    { ...BRIEF, urls: ["https://example.com/1"] }, // IBM 주소가 아니면 받지 않는다
    { urls: ["https://www.ibm.com/support/pages/node/1"], what: "내용만" },
    null,
  ]));
  assert.deepEqual(items.map(([u]) => u), ["https://www.ibm.com/support/pages/node/7300800", "https://www.ibm.com/support/pages/node/7300799"]);
  assert.deepEqual(items[0][1], BRIEF);
  assert.equal(bad.length, 3);
  assert.match(bad[0], /^2번째: urls/);
  assert.match(bad[1], /^3번째: what·why/);
  assert.throws(() => parseBriefFile("{ 깨짐"), SyntaxError);
  assert.throws(() => parseBriefFile("{}"), /목록이어야 합니다/);
});

test("tidyUrl: 메일에서 뽑은 주소를 다시 넣어도 그대로다 (정리 파일의 주소와 DB 주소가 맞는다)", () => {
  for (const m of [flash, digest, info]) for (const it of parseNotificationMail(m.html)) assert.equal(tidyUrl(it.url), it.url);
  assert.equal(tidyUrl("https://www.ibm.com/mysupport/s/defect/aCIgJ000000NBsPWAW?myns=slc&mync=E&cm_sp=slc-_-NULL-_-E"), "https://www.ibm.com/mysupport/s/defect/aCIgJ000000NBsPWAW");
});

test("ibmDocBody: 검색 안내·의견 보내기·제품 분류 JSON 을 빼고 본문과 고친 날만 남긴다", () => {
  const text = ["제목", "No results were found for your search query.", "Search results are not available at this time. Please try again later", "제목", "Abstract", " 본문 ", "", '[{"Type":"MASTER"}]', "Was this topic helpful?", "Modified date:", "16 December 2026", "UID"].join("\n");
  assert.equal(ibmDocBody(text), "제목\nAbstract\n본문\n(문서 고친 날: 16 December 2026)");
  assert.equal(ibmDocBody("모양이 다른 문서\n둘째 줄"), "모양이 다른 문서\n둘째 줄"); // 표시 글을 못 찾으면 버리지 않고 모두 보여 준다
  assert.equal(ibmDocBody(""), "");
});

test("mailRelatedDocs: APAR 로 이은 공지가 먼저, 원문을 읽고 이은 공지가 다음, 겹치면 한 번", () => {
  assert.deepEqual(mailRelatedDocs({ doc_no: "7300764", brief: { ...BRIEF, docs: ["7300800", "7300764"] } }), ["7300764", "7300800"]);
  assert.deepEqual(mailRelatedDocs({ doc_no: null, brief: BRIEF }), ["7300800"]); // SIP·RestEasy 수정본처럼 메일에 APAR 가 없던 것
  assert.deepEqual(mailRelatedDocs({ doc_no: null, brief: null }), []);
});

test("mailKindHelp: 정리가 없을 때의 종류 설명, 모르는 종류는 안내(보안공지 아님)로", () => {
  assert.match(mailKindHelp("bulletin"), /보안 취약점/);
  assert.match(mailKindHelp("ifix"), /수정 파일/);
  assert.match(mailKindHelp("이상한값"), /보안공지가 아닙니다/);
});
