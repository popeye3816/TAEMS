// 단위 시험: src/lib/security-bulletins.ts (보안공지 분석·판정 순수 함수) + 수집 스크립트 명령줄
//
// 실행: npm run test:security     (= node --test scripts/tests/security-bulletins.test.mjs)
// 전제: Node 24 이상(.ts 를 그대로 불러온다). DB·인터넷 없이 돈다.
// 고정 자료: scripts/tests/fixtures/ibm/<번호>.html — 2026-12-15 게시 IBM 공지 6건 원문(2026-12-16 수집, 스크립트 제거본),
//           csaf-index.html — 같은 날의 IBM CSAF 폴더 목록.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SB_ACTIONS,
  SB_SERVER_PRODUCTS,
  SB_STATUSES,
  compareVersion,
  customerStatus,
  cvssLevel,
  displayKoreanTitle,
  koreanTitle,
  titleComponent,
  filterBulletins,
  htmlToText,
  inAffected,
  judgeAll,
  judgeServer,
  parseBulletinHtml,
  parseCsafIndex,
  parseDocNoList,
  parseFeatureList,
  parseIbmDate,
  parseVersionCell,
  sbHref,
} from "../../src/lib/security-bulletins.ts";

const fx = (name) => readFileSync(new URL(`./fixtures/ibm/${name}`, import.meta.url), "utf8");
const bulletin = (n) => parseBulletinHtml(fx(`${n}.html`), n);
const MIGRATION = readFileSync(new URL("../../supabase/migrations/20261216000000_security_bulletins.sql", import.meta.url), "utf8");

// ── 값 목록이 DB 와 같은가 ──────────────────────────────────────────────
test("서버 제품·판정·조치 상태 목록이 마이그레이션의 check 조건과 같다", () => {
  const inList = (col) => {
    const m = new RegExp(`${col}\\s+text[^\\n]*check \\(${col} in \\(([^)]*)\\)\\)`).exec(MIGRATION);
    assert.ok(m, `${col} check 조건을 찾지 못함`);
    return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
  };
  assert.deepEqual(inList("product"), [...SB_SERVER_PRODUCTS].sort());
  assert.deepEqual(inList("status"), [...SB_STATUSES].sort());
  assert.deepEqual(inList("action_status"), [...SB_ACTIONS].sort());
});

// ── 공지 분석 (실제 공지 6건) ───────────────────────────────────────────
test("7300691: restConnector 정보 노출 — CVE·점수·피처 조건·iFix·근본 해결", () => {
  const b = bulletin("7300691");
  assert.equal(b.kind, "security");
  assert.match(b.title, /^Security Bulletin: IBM WebSphere Application Server Liberty is affected by a Generation of Error Message/);
  assert.equal(b.published_on, "2026-12-15");
  assert.deepEqual(b.cve_ids, ["CVE-2026-136658"]);
  assert.equal(b.max_cvss, 7.7);
  assert.match(b.cves[0].cwe, /^CWE-209/);
  assert.equal(b.cves[0].vector, "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:N/A:N");
  assert.deepEqual(b.products, ["Liberty"]);
  assert.deepEqual(b.affected, [{ product: "Liberty", label: "17.0.0.3 - 26.0.0.11", from: "17.0.0.3", to: "26.0.0.11", prefix: null }]);
  assert.deepEqual(b.features, ["restConnector-1.0", "restConnector-2.0"]);
  assert.deepEqual(b.apars, ["DT508623"]);
  assert.deepEqual(b.target_fixes, ["27.0.0.1 (1Q2027 예정)"]);
  assert.equal(b.workarounds, "None");
  assert.deepEqual(b.warnings, []);
});

test("7300800: 게시일 칸이 없는 공지 — 머리의 작성 시각으로 게시일, Liberty+tWAS 두 제품", () => {
  const b = bulletin("7300800");
  assert.equal(b.published_on, "2026-12-15");
  assert.ok(!b.title.includes("  "), "제목의 연속 공백은 하나로");
  assert.deepEqual(b.products, ["Liberty", "tWAS"]);
  assert.deepEqual(b.features, ["sipServlet-1.1"]); // 요약의 "when sipServlet-1.1 is enabled" 와 조치의 "using the … feature::"
  assert.deepEqual(b.apars, ["DT508963", "DT508966"]);
  assert.equal(b.max_cvss, 8.7);
  // tWAS 는 표에 "9.0" 만 있지만 조치의 "For V9.0.0.0 through 9.0.5.29" 로 범위를 좁힌다
  const twas = b.affected.filter((a) => a.product === "tWAS").map((a) => [a.from, a.to]);
  assert.deepEqual(twas, [["8.5.0.0", "8.5.5.31"], ["9.0.0.0", "9.0.5.29"]]);
  assert.deepEqual(b.target_fixes, ["27.0.0.1 (1Q2027 예정)", "9.0.5.30 (1Q2027 예정)", "8.5.5.32 (1Q2027 예정)"]);
});

test("7300776: CVE 2건(CVSS v4 8.7, v3 7.5) — 최고 점수 8.7, restfulWS 피처 3개", () => {
  const b = bulletin("7300776");
  assert.deepEqual(b.cve_ids, ["CVE-2026-85111", "CVE-2026-85108"]);
  assert.deepEqual(b.cves.map((c) => c.cvss), [8.7, 7.5]);
  assert.equal(b.max_cvss, 8.7);
  assert.match(b.cves[0].vector, /^CVSS:4\.0\//);
  assert.deepEqual(b.features, ["restfulWS-3.0", "restfulWS-3.1", "restfulWS-4.0"]);
  assert.deepEqual(b.apars, ["DT507377"]);
});

test("7300764: XmlSchema — Liberty 피처(jaxws·xmlWS)와 tWAS iFix 가 따로", () => {
  const b = bulletin("7300764");
  assert.deepEqual(b.features, ["jaxws-2.2", "xmlWS-3.0", "xmlWS-4.0"]);
  assert.deepEqual(b.apars, ["DT506121", "DT506428"]);
  assert.equal(b.max_cvss, 7.5);
});

test("7300780: tWAS 전용 9.1 — 피처 조건 없음", () => {
  const b = bulletin("7300780");
  assert.deepEqual(b.products, ["tWAS"]);
  assert.deepEqual(b.features, []);
  assert.equal(b.max_cvss, 9.1);
  assert.deepEqual(b.apars, ["DT508542"]);
  assert.match(b.remediation, /additional manual instructions/);
});

test("7300748: JAXB XXE — jaxb·xmlBinding 피처", () => {
  const b = bulletin("7300748");
  assert.deepEqual(b.features, ["jaxb-2.2", "xmlBinding-3.0", "xmlBinding-4.0"]);
  assert.equal(b.max_cvss, 8.3);
  assert.deepEqual(b.apars, ["DT507490"]);
});

test("7298902: Java SDK 공지 — Liberty 'All', tWAS 'For Version 8.5.0.0 through 8.5.5.32', CVE 40건", () => {
  const b = bulletin("7298902");
  assert.equal(b.published_on, "2026-12-01");
  assert.deepEqual([...b.products].sort(), ["Liberty", "tWAS"]);
  assert.deepEqual(b.affected.find((a) => a.product === "Liberty"), { product: "Liberty", label: "All", from: null, to: null, prefix: null });
  assert.deepEqual(b.affected.filter((a) => a.prefix === "8.5").map((a) => [a.from, a.to]), [["8.5.0.0", "8.5.5.32"]]);
  assert.equal(b.cve_ids.length, 40);
  assert.equal(b.max_cvss, 9.1);
});

test("공지가 아닌 페이지·빈 문서: 예외 없이 빈 값 (적재 함수가 빈 제목을 거부)", () => {
  const b = parseBulletinHtml("<html><title>Not found - IBM Support</title><body>nothing</body></html>", "1234567");
  assert.equal(b.kind, "informational");
  assert.deepEqual(b.cves, []);
  assert.deepEqual(b.affected, []);
  assert.equal(parseBulletinHtml("", "1").title, "");
});

test("보안 공지인데 표를 못 읽으면 경고를 남긴다", () => {
  const b = parseBulletinHtml("<title>Security Bulletin: x - IBM Support</title><p>Summary</p><p>y</p>", "7000000");
  assert.equal(b.kind, "security");
  assert.equal(b.warnings.length, 2);
});

// ── 작은 도우미 ─────────────────────────────────────────────────────────
test("htmlToText: 문자 참조·줄바꿈·공백 정리", () => {
  assert.equal(htmlToText("<p>A&amp;B&nbsp;C</p><script>x()</script><div>&#x41;&#66;</div>"), "A&B C\nAB");
});

test("parseIbmDate: 정상·잘못된 값", () => {
  assert.equal(parseIbmDate("15 December 2026"), "2026-12-15");
  assert.equal(parseIbmDate("5 March 2027"), "2027-03-05");
  assert.equal(parseIbmDate("2026-12-15"), null);
  assert.equal(parseIbmDate("15 Foo 2026"), null);
  assert.equal(parseIbmDate(null), null);
});

test("parseVersionCell: 범위·계열·쉼표·잘못된 값", () => {
  assert.deepEqual(parseVersionCell("Liberty", "17.0.0.3 - 26.0.0.11").map((a) => [a.from, a.to]), [["17.0.0.3", "26.0.0.11"]]);
  assert.deepEqual(parseVersionCell("tWAS", "9.0").map((a) => a.prefix), ["9.0"]);
  assert.deepEqual(parseVersionCell("tWAS", "8.5, 9.0").map((a) => a.prefix), ["8.5", "9.0"]);
  assert.deepEqual(parseVersionCell("IHS", "9.0.0.0 through 9.0.5.29").map((a) => a.to), ["9.0.5.29"]);
  assert.deepEqual(parseVersionCell("x", "See the APAR for details"), []); // "All" 은 모든 버전이라 따로 시험
});

test("compareVersion·inAffected: 범위 경계와 자리 수가 다른 버전", () => {
  assert.ok(compareVersion("26.0.0.10", "26.0.0.9") > 0); // 문자열 비교면 거꾸로 나온다
  assert.equal(compareVersion("9.0", "9.0.0.0"), 0);
  const lib = { product: "Liberty", label: "", from: "17.0.0.3", to: "26.0.0.11", prefix: null };
  assert.equal(inAffected("17.0.0.3", lib), true);
  assert.equal(inAffected("17.0.0.2", lib), false);
  assert.equal(inAffected("26.0.0.11", lib), true);
  assert.equal(inAffected("26.0.0.12", lib), false);
  assert.equal(inAffected("27.0.0.1", lib), false);
  assert.equal(inAffected("abc", lib), false);
  const fam = { product: "tWAS", label: "9.0", from: null, to: null, prefix: "9.0" };
  assert.equal(inAffected("9.0.5.30", fam), true);
  assert.equal(inAffected("9.01.0.0", fam), false); // "9.0" 으로 시작해도 다른 계열
});

test("parseFeatureList: 실제 CWWKF0012I 줄(한국어), 여러 줄이면 마지막, 빈 값·빈 목록", () => {
  // 국회도서관 랩 messages.log 의 실제 줄 (2026-11-13)
  const line =
    "[26. 11. 13.   20:54:24:917 KST] 00000032 com.ibm.ws.kernel.feature.internal.FeatureManager            A CWWKF0012I: 서버가 다음 기능을 설치했습니다. [clusterMember-1.0, collectiveMember-1.0, distributedMap-1.0, el-3.0, jdbc-4.0, jndi-1.0, json-1.0, jsp-2.3, localConnector-1.0, restConnector-2.0, servlet-4.0, sessionCache-1.0, ssl-1.0].";
  const f = parseFeatureList(line);
  assert.equal(f.length, 13);
  assert.ok(f.includes("restConnector-2.0"));
  assert.deepEqual(parseFeatureList("CWWKF0012I: [a-1.0]\nCWWKF0012I: [b-2.0, c-3.0]"), ["b-2.0", "c-3.0"]);
  assert.deepEqual(parseFeatureList("servlet-4.0, jsp-2.3\nssl-1.0"), ["jsp-2.3", "servlet-4.0", "ssl-1.0"]);
  assert.equal(parseFeatureList("   "), null);
  assert.equal(parseFeatureList(null), null);
  assert.deepEqual(parseFeatureList("CWWKF0012I: 서버가 다음 기능을 설치했습니다. []."), []);
});

test("parseCsafIndex: 실제 폴더 목록 169건, 날짜", () => {
  const idx = parseCsafIndex(fx("csaf-index.html"));
  assert.equal(idx.length, 169);
  assert.deepEqual(idx.find((x) => x.doc_no === "7300764"), { doc_no: "7300764", date: "2026-12-15" });
  assert.equal(idx.find((x) => x.doc_no === "7300691"), undefined); // CSAF 에 없는 공지 → 번호 파일로 받아야 함
});

test("parseDocNoList: 번호·주소·설명·잘못된 줄·중복", () => {
  const t = "# 설명 줄\n7300691  # 메모\nhttps://www.ibm.com/support/pages/node/7300800\n\nabc\n12\n7300691\n";
  assert.deepEqual(parseDocNoList(t), ["7300691", "7300800"]);
});

// ── 자동 판정 ───────────────────────────────────────────────────────────
const liberty = (over = {}) => ({ product: "Liberty", version: "26.0.0.10", features: null, features_checked_on: null, check_method: null, ...over });

test("judgeServer: Liberty 피처 조건 — 목록 없음 미확인 / 켜짐 해당 / 꺼짐 해당 없음 (대소문자 무시)", () => {
  const b = bulletin("7300691");
  assert.equal(judgeServer(b, liberty()).status, "unknown");
  assert.match(judgeServer(b, liberty()).how_to_check, /CWWKF0012I/);
  const on = judgeServer(b, liberty({ features: ["collectiveMember-1.0", "RESTCONNECTOR-2.0"], features_checked_on: "2026-12-16" }));
  assert.equal(on.status, "affected");
  assert.match(on.reason, /restConnector-2\.0/);
  assert.match(on.how_to_check, /DT508623/);
  const off = judgeServer(b, liberty({ features: ["servlet-4.0"], features_checked_on: "2026-12-16" }));
  assert.equal(off.status, "not_affected");
  assert.match(off.reason, /확인 2026-12-16/);
  // 빈 목록(확인했는데 피처 없음)도 근거가 있으므로 해당 없음
  assert.equal(judgeServer(b, liberty({ features: [] })).status, "not_affected");
});

test("judgeServer: 제품·버전 판정과 버전 없음", () => {
  const twasOnly = bulletin("7300780");
  assert.equal(judgeServer(twasOnly, liberty()).status, "not_affected");
  assert.match(judgeServer(twasOnly, liberty()).reason, /대상 제품이 아님/);
  const tw = (v) => judgeServer(twasOnly, { product: "tWAS", version: v, features: null, features_checked_on: null, check_method: null });
  assert.equal(tw("9.0.5.18").status, "affected");
  assert.equal(tw("9.0.5.29").status, "affected");
  assert.equal(tw("9.0.5.30").status, "not_affected"); // 근본 해결 버전
  assert.equal(tw("8.5.5.31").status, "affected");
  assert.equal(tw("7.0.0.45").status, "not_affected");
  assert.equal(tw(null).status, "unknown");
  assert.equal(judgeServer(bulletin("7300691"), liberty({ version: "27.0.0.1" })).status, "not_affected");
  // 영향 제품을 못 읽은 공지는 무엇이든 미확인
  assert.equal(judgeServer({ affected: [], features: [], apars: [], target_fixes: [] }, liberty()).status, "unknown");
});

test("judgeServer: Java SDK 공지는 버전이 범위 안이어도 미확인(Java 수준 확인), 'All' 은 모든 버전", () => {
  const b = bulletin("7298902");
  const lib = judgeServer(b, liberty({ version: "17.0.0.3", features: ["servlet-4.0"] }));
  assert.equal(lib.status, "unknown");
  assert.match(lib.how_to_check, /java -version/);
  const tw = judgeServer(b, { product: "tWAS", version: "9.0.5.18", features: null, features_checked_on: null, check_method: null });
  assert.equal(tw.status, "unknown");
  // 범위 밖이면 Java 와 상관없이 해당 없음 (8.5.5.33 은 근본 해결판에 포함)
  assert.equal(judgeServer(b, { product: "tWAS", version: "8.5.5.33", features: null, features_checked_on: null, check_method: null }).status, "not_affected");
  assert.equal(parseVersionCell("Liberty", "All versions")[0].label, "All");
  assert.equal(inAffected("99.0.0.1", { product: "Liberty", label: "All", from: null, to: null, prefix: null }), true);
});

test("judgeAll: 서버 미등록 WAS 고객사는 고객사 전체 미확인, 종료·JENNIFER 만·안내 공지는 제외", () => {
  const b = { ...bulletin("7300691"), id: "b1" };
  const info = { ...b, id: "b2", kind: "informational" };
  const servers = [{ id: "s1", customer_id: "c1", server_name: "dlibwas", ...liberty() }];
  const customers = [
    { id: "c1", products: ["WAS"], status: "active" },
    { id: "c2", products: ["WAS", "Jennifer"], status: "active" },
    { id: "c3", products: ["Jennifer"], status: "active" },
    { id: "c4", products: ["WAS"], status: "ended" },
  ];
  const rows = judgeAll([b, info], servers, customers);
  assert.deepEqual(rows.map((r) => [r.bulletin_id, r.customer_id, r.server_id, r.status]), [
    ["b1", "c1", "s1", "unknown"],
    ["b1", "c2", null, "unknown"],
  ]);
  assert.match(rows[1].reason, /판정용 서버 미등록/);
});

test("customerStatus: 해당 > 미확인 > 해당 없음, 빈 목록은 null", () => {
  assert.equal(customerStatus(["not_affected", "unknown", "affected"]), "affected");
  assert.equal(customerStatus(["not_affected", "unknown"]), "unknown");
  assert.equal(customerStatus(["not_affected"]), "not_affected");
  assert.equal(customerStatus([]), null);
});

// ── 목록 조건 ───────────────────────────────────────────────────────────
test("sbHref·filterBulletins: 주소 만들기와 거르기", () => {
  assert.equal(sbHref({}), "/security");
  assert.equal(sbHref({ product: "Liberty", cvss: "9" }, { cvss: undefined, affected: "1" }), "/security?product=Liberty&affected=1");
  const list = [
    { title: "Liberty restConnector", doc_no: "7300691", cve_ids: ["CVE-2026-136658"], products: ["Liberty"], max_cvss: 7.7, affected_count: 1 },
    { title: "tWAS delete", doc_no: "7300780", cve_ids: ["CVE-2026-137661"], products: ["tWAS"], max_cvss: 9.1, affected_count: 0 },
    { title: "info", doc_no: "1", cve_ids: [], products: [], max_cvss: null, affected_count: 0 },
  ];
  assert.deepEqual(filterBulletins(list, { cvss: "9" }).map((b) => b.doc_no), ["7300780"]);
  assert.deepEqual(filterBulletins(list, { affected: "1" }).map((b) => b.doc_no), ["7300691"]);
  assert.deepEqual(filterBulletins(list, { product: "tWAS" }).map((b) => b.doc_no), ["7300780"]);
  assert.deepEqual(filterBulletins(list, { q: "cve-2026-136658" }).map((b) => b.doc_no), ["7300691"]);
  assert.equal(filterBulletins(list, {}).length, 3);
});

// ── 수집 스크립트 명령줄 (사람이 잘못 친 경우) — DB 에 접속하기 전에 멈춰야 한다 ─────
const SCRIPT = fileURLToPath(new URL("../import/bulletins-collect.mjs", import.meta.url));
const run = (args, env = {}) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "", SUPABASE_SECRET_KEY: "", ...env },
  });

// ── 한글 제목·CVSS 등급 (2026-12-16 추가) ────────────────────────────────
test("koreanTitle: 실제 공지 7건의 자동 한글 제목", () => {
  const want = {
    7298902: "WAS·Liberty: IBM Java SDK 여러 취약점 (2026년 10월 CPU)",
    7300691: "Liberty: 오류 메시지 정보 노출",
    7300748: "Liberty: JAXB XML 외부 개체 참조(XXE)",
    7300764: "WAS·Liberty: XmlSchema 무한 재귀(서비스 거부)",
    7300776: "Liberty: Mime4J 자원 제한 없음(서비스 거부)",
    7300780: "WAS: 인증 없이 중요 기능 실행",
    7300800: "WAS·Liberty: 서버 측 요청 위조(SSRF)",
  };
  for (const [n, t] of Object.entries(want)) assert.equal(koreanTitle(bulletin(n)), t, n);
});

test("koreanTitle: CWE 가 없거나 모르는 번호·여러 개·안내 공지·제품 없음", () => {
  const b = (title, cwes = [], products = ["Liberty"], kind = "security") => ({ title, products, kind, cves: cwes.map((cwe) => ({ cwe })) });
  // CWE 없음 → 제목 낱말로
  assert.equal(koreanTitle(b("Security Bulletin: Liberty is vulnerable to denial of service due to Netty (CVE-2026-1)")), "Liberty: Netty 서비스 거부");
  // 사전에 없는 CWE + 낱말도 없음 → 뭉뚱그려 "보안 취약점" (추측하지 않음)
  assert.equal(koreanTitle(b("Security Bulletin: Liberty is affected by a weakness (CVE-2026-2)", ["CWE-9999: Something"])), "Liberty: 보안 취약점");
  // CWE 종류가 2개 이상 → 여러 취약점
  assert.equal(koreanTitle(b("Security Bulletin: Multiple vulnerabilities", ["CWE-79: x", "CWE-89: y"], ["tWAS"])), "WAS: 여러 취약점");
  // 같은 CWE 가 여러 CVE 에 있으면 하나로 본다
  assert.equal(koreanTitle(b("Security Bulletin: x", ["CWE-79: a", "CWE-79: a"])), "Liberty: 크로스 사이트 스크립팅(XSS)");
  // 안내(informational) 공지
  assert.equal(koreanTitle(b("Recommended fixes for WebSphere", [], ["tWAS"], "informational")), "WAS: 안내 공지");
  // 제품을 못 읽었으면 머리 없이
  assert.equal(koreanTitle(b("Security Bulletin: something (CVE-2026-3)", ["CWE-918: SSRF"], [])), "서버 측 요청 위조(SSRF)");
  // IHS 와 제품 순서 (WAS → Liberty → IHS)
  assert.equal(koreanTitle(b("Security Bulletin: x", ["CWE-400: y"], ["IHS", "Liberty", "tWAS"])), "WAS·Liberty·IHS: 자원 고갈(서비스 거부)");
});

test("titleComponent: 원인 구성요소 뽑기", () => {
  assert.equal(titleComponent("Security Bulletin: Liberty is affected by X due to Apache James Mime4J (CVE-1)"), "Mime4J");
  assert.equal(titleComponent("Security Bulletin: Vulnerability in Apache Commons FileUpload affects IBM WebSphere"), "Commons FileUpload");
  assert.equal(titleComponent("Security Bulletin: Multiple Vulnerabilities in IBM® Java SDK affect WAS due to October 2026 CPU"), null);
  assert.equal(titleComponent("Security Bulletin: Liberty is affected by a Server-Side Request Forgery (CVE-1)"), null);
  assert.equal(titleComponent(""), null);
});

test("displayKoreanTitle: 사람이 고친 제목이 먼저, 빈칸·공백이면 자동 제목", () => {
  const b = bulletin("7300691");
  assert.equal(displayKoreanTitle({ ...b, title_ko: "Liberty restConnector 오류 메시지 정보 노출" }), "Liberty restConnector 오류 메시지 정보 노출");
  assert.equal(displayKoreanTitle({ ...b, title_ko: "   " }), "Liberty: 오류 메시지 정보 노출");
  assert.equal(displayKoreanTitle({ ...b, title_ko: null }), "Liberty: 오류 메시지 정보 노출");
});

test("cvssLevel: CVSS v3 등급 경계값", () => {
  const lv = (x) => cvssLevel(x)?.label ?? null;
  assert.deepEqual([10, 9.0, 8.9, 7.0, 6.9, 4.0, 3.9, 0.1, 0].map(lv), ["긴급", "긴급", "높음", "높음", "보통", "보통", "낮음", "낮음", "없음"]);
  assert.equal(cvssLevel(null), null);
  assert.equal(cvssLevel(undefined), null);
  assert.equal(cvssLevel(Number.NaN), null);
});

test("filterBulletins: 한글 제목으로도 찾는다", () => {
  const row = { title: "Security Bulletin: SSRF", ko_title: "WAS·Liberty: 서버 측 요청 위조(SSRF)", doc_no: "7300800", cve_ids: [], products: ["Liberty"], max_cvss: 8.7, affected_count: 0 };
  assert.equal(filterBulletins([row], { q: "요청 위조" }).length, 1);
  assert.equal(filterBulletins([row], { q: "역직렬화" }).length, 0);
  assert.equal(filterBulletins([{ ...row, ko_title: undefined }], { q: "ssrf" }).length, 1); // 한글 제목이 없어도 영문으로는 찾는다
});

test("수집 스크립트: --help 는 사용법과 종료 코드 0", () => {
  const r = run(["--help"]);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /--apply 가 없으면 미리보기만/);
});

test("수집 스크립트: 잘못 친 옵션·날짜·번호·폴더는 종료 코드 2 와 한국어 안내", () => {
  const cases = [
    [["--aply"], /모르는 옵션: --aply/],
    [["--since", "2026/12/01"], /YYYY-MM-DD/],
    [["--nodes", "abc"], /문서 번호가 없습니다/],
    [["--offline", "Z:/없는폴더"], /폴더가 없습니다/],
    [[], /DB 접속 정보가 없습니다/],
  ];
  for (const [args, msg] of cases) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(" ")} → ${r.stderr}`);
    assert.match(r.stderr, msg);
  }
});
