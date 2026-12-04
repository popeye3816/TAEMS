"""
작업일지 → 지식베이스 변환(worklog.py)과 민감정보 가림(masking.py) 시험.

  python -m unittest discover -s scripts/import/tests -v      (저장소 루트에서)

세 단계로 나뉜다
  단위 시험   — 함수 하나씩. 정상 입력, 경계 입력, 잘못된 입력.
  통합 시험   — 실제 작업일지 폴더를 처음부터 끝까지 변환하고, 결과가 DB 조건에 맞는지·가려야 할 값이
               남아 있지 않은지 확인한다. 작업일지 폴더가 없는 PC에서는 건너뛴다(건너뜀으로 표시).
  사용자 시험 — 사람이 명령줄에서 치는 그대로 실행한다(--help, 잘못된 경로, 선택 파일로 넣고 빼기).

이 시험은 DB에 접속하지 않고, 결과는 임시 폴더에만 쓴다. 작업일지 원본은 읽기만 한다.
전제: Python 3.10 이상, 표준 라이브러리만 사용.
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT_DIR = HERE.parent  # scripts/import
sys.path.insert(0, str(SCRIPT_DIR))

import masking  # noqa: E402
import worklog  # noqa: E402

REAL_WORKLOG = worklog.DEFAULT_WORKLOG_DIR  # 통합 시험에서 읽는 실제 작업일지

# 시험용 작업일지 한 달치. 실제 형식 그대로이고 값은 모두 가짜다.
SAMPLE = """# 작업일지 2026-01

## 2026-01-05 | JENNIFER | 뷰서버 기동 실패 분석
- 질문: 뷰서버가 안 뜬다. 서버는 192.168.10.21, 담당자 010-1234-5678.
- 결론: H2 잠금 파일이 원인. password=Secret!23 은 그대로 둠.
  다음 날 재확인 예정.
- 산출물: C:\\work\\doc\\분석.docx
- 키워드: JENNIFER, 뷰서버, H2, 5.5.3.16
- 세션: abcd1234

## 2026-01-06 | 한화손보 | 에이전트 설치 문의
- 질문: 설치 가능 여부.
- 결론: 가능. 미해결: 라이선스 확인.
- 추가(같은 날): 담당자 메일 hong@example.com 로 회신.
- 산출물: 없음
- 키워드: 에이전트, 설치
- 세션: abcd1234

## 2026-01-07 | 기타 | 가족 게임 앱
- 질문: 개인 작업.
- 결론: 완료.
- 산출물: 없음
- 키워드: 게임

## 2026-01-08 | Liberty | 내용 없는 항목
- 산출물: 없음
- 키워드: Liberty
"""


def run_cli(*args: str) -> subprocess.CompletedProcess:
    """worklog.py 를 사람이 치듯 별도 프로세스로 실행한다. 출력은 UTF-8 로 받는다."""
    return subprocess.run(
        [sys.executable, str(SCRIPT_DIR / "worklog.py"), *args],
        capture_output=True,
        encoding="utf-8",
    )


# ═══ 단위 시험: 가림 ═══════════════════════════════════════════════════════


class MaskTextTest(unittest.TestCase):
    """masking.mask_text — 가려야 할 것은 가리고, 가리면 안 되는 것은 그대로 두는지."""

    def test_빈_입력은_그대로(self):
        self.assertIsNone(masking.mask_text(None).text)
        self.assertEqual(masking.mask_text("").text, "")
        self.assertEqual(masking.mask_text("").masked, [])

    def test_사설_IP_세_대역을_가린다(self):
        r = masking.mask_text("10.1.2.3 과 172.16.0.5 와 172.31.255.1 과 192.168.0.91")
        self.assertEqual(r.text, "<IP> 과 <IP> 와 <IP> 과 <IP>")
        self.assertEqual(r.masked, ["사설 IP 4개"])

    def test_사설_대역의_경계_밖은_사설이_아니라_공인으로_센다(self):
        # 172.15 와 172.32 는 사설 대역(172.16~31)이 아니다 → 사설 규칙에는 안 걸리고 공인 IP로 가려진다
        self.assertIsNone(masking.PRIVATE_IP.search("172.15.0.1 172.32.0.1"))
        r = masking.mask_text("172.15.0.1 172.32.0.1")
        self.assertEqual(r.text, "<IP> <IP>")
        self.assertEqual(r.masked, ["공인 IP로 보이는 값 2개"])

    def test_공인_IP로_보이는_값을_가린다(self):
        # 2026-11-29 결정: 공인 IP도 알리기만 하지 않고 지운다. 같은 값은 한 번만 센다.
        r = masking.mask_text("접속 주소 203.0.113.95 확인, 다시 203.0.113.95:443")
        self.assertEqual(r.text, "접속 주소 <IP> 확인, 다시 <IP>:443")
        self.assertEqual(r.masked, ["공인 IP로 보이는 값 1개"])
        self.assertEqual(r.review, [])

    def test_자기_자신_주소는_가리지_않는다(self):
        text = "127.0.0.1:8765 과 0.0.0.0"
        r = masking.mask_text(text)
        self.assertEqual((r.text, r.masked), (text, []))

    def test_끝자리를_x로_적은_표기도_가린다(self):
        self.assertEqual(masking.mask_text("대역 172.20.0.x 사용").text, "대역 <IP> 사용")

    def test_버전_번호는_가리지_않고_확인_목록에도_넣지_않는다(self):
        for version in ("5.5.3.16", "26.0.0.11", "9.0.5.12", "8.0.8.65", "1.0.0.2", "9.0.5.300"):
            r = masking.mask_text(f"버전은 {version} 이다")
            self.assertIn(version, r.text, version)
            self.assertEqual(r.review, [], version)

    def test_더_긴_숫자열의_일부를_IP로_잡지_않는다(self):
        self.assertEqual(masking.mask_text("빌드 1.10.0.0.5").text, "빌드 1.10.0.0.5")

    def test_비밀번호_값만_가리고_이름은_남긴다(self):
        r = masking.mask_text("db_password=abc123, 비밀번호: qwer!@#")
        self.assertEqual(r.text, "db_password=**** 비밀번호: ****")
        self.assertEqual(r.masked, ["비밀번호 값 2개"])

    def test_값이_없는_비밀번호_낱말은_건드리지_않는다(self):
        text = "설정 키에 db_password 가 있어 확인 필요"
        self.assertEqual(masking.mask_text(text).text, text)

    def test_토큰과_Bearer_값을_가린다(self):
        r = masking.mask_text("/login/setup?token=abcDEF123 그리고 Authorization: Bearer eyJhbGciOi.payload")
        self.assertNotIn("abcDEF123", r.text)
        self.assertNotIn("eyJhbGciOi", r.text)
        self.assertIn("token=****", r.text)

    def test_개인키_블록을_통째로_가린다(self):
        key = "-----BEGIN RSA PRIVATE KEY-----\nMIIEvQIBADANBg\nabc\n-----END RSA PRIVATE KEY-----"
        r = masking.mask_text(f"키:\n{key}\n끝")
        self.assertEqual(r.text, "키:\n<개인키 가림>\n끝")

    def test_메일과_전화번호를_가린다(self):
        r = masking.mask_text("hong@example.com / 010-1234-5678 / 01012345678 / 02-123-4567")
        self.assertEqual(r.text, "<메일> / 010-****-**** / 010-****-**** / 0**-****-****")

    def test_날짜는_전화번호로_잡지_않는다(self):
        text = "2026-11-05 작업, 포트 8080-9090"
        self.assertEqual(masking.mask_text(text).text, text)

    def test_긴_문자열은_가리되_파일_이름과_경로는_남긴다(self):
        secret = "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v2"  # 44자
        self.assertEqual(masking.mask_text(f"키 {secret} 끝").text, "키 <긴 문자열 가림> 끝")
        filename = "kms-application-release-candidate-build-20260906.ear"
        self.assertIn(filename, masking.mask_text(f"배포 파일 {filename} 확인").text)
        path = r"C:\work\abcdefghijklmnopqrstuvwxyz0123456789abcdefgh\x.txt"
        self.assertEqual(masking.mask_text(path).text, path)

    def test_이미_가린_글을_다시_가려도_바뀌지_않는다(self):
        once = masking.mask_text("password=abc 192.168.0.1 hong@example.com")
        twice = masking.mask_text(once.text)
        self.assertEqual(twice.text, once.text)
        self.assertEqual(twice.masked, [])  # 두 번째에는 가릴 것이 없어야 한다


class ReviewValuesTest(unittest.TestCase):
    """masking.find_review_values — 가리지 않고 사람에게 알리는 값."""

    def test_가리지_않은_글에_공인_IP가_남아_있으면_알린다(self):
        # mask_text 를 거치지 않은 글을 직접 넘겼을 때의 안전망
        self.assertEqual(masking.find_review_values("접속 주소 203.0.113.95 확인"),
                         ["공인 IP로 보이는 값이 남아 있음: 203.0.113.95"])

    def test_자기_자신_주소는_알리지_않는다(self):
        self.assertEqual(masking.mask_text("127.0.0.1:8765 과 0.0.0.0").review, [])

    def test_호스트명은_소문자로_모아_한_번만_알린다(self):
        r = masking.mask_text("WEB01 과 web01, nalwas1 에서 확인")
        self.assertEqual(r.review, ["호스트명으로 보임(가리지 않음): nalwas1, web01"])

    def test_보통_낱말은_호스트명으로_보지_않는다(self):
        self.assertEqual(masking.mask_text("jdk8 과 server.xml, WAS 9 버전").review, [])


# ═══ 단위 시험: 읽기·판단·바꾸기 ═══════════════════════════════════════════


class ParseTest(unittest.TestCase):
    """worklog.parse_worklog — 작업일지 글을 항목으로 나누는지."""

    def setUp(self):
        self.entries = worklog.parse_worklog(SAMPLE, "2026-01.md")

    def test_항목_수와_머리줄(self):
        self.assertEqual(len(self.entries), 4)
        e = self.entries[0]
        self.assertEqual((e.date, e.project, e.title, e.file), ("2026-01-05", "JENNIFER", "뷰서버 기동 실패 분석", "2026-01.md"))
        self.assertEqual(e.key, "2026-01-05 | 뷰서버 기동 실패 분석")

    def test_칸별_내용과_이어지는_줄(self):
        e = self.entries[0]
        self.assertTrue(e.question.startswith("뷰서버가 안 뜬다"))
        self.assertTrue(e.conclusion.endswith("다음 날 재확인 예정."))  # "- " 없는 줄은 앞 칸에 붙는다
        self.assertEqual(e.keywords, ["JENNIFER", "뷰서버", "H2", "5.5.3.16"])
        self.assertEqual(e.session, "abcd1234")

    def test_모르는_라벨은_결론에_붙인다(self):
        self.assertIn("추가(같은 날): 담당자 메일", self.entries[1].conclusion)

    def test_산출물_없음은_빈_값(self):
        self.assertEqual(self.entries[1].outputs, "")

    def test_머리줄이_없는_글은_빈_목록(self):
        self.assertEqual(worklog.parse_worklog("그냥 메모\n- 질문: 없음\n"), [])
        self.assertEqual(worklog.parse_worklog(""), [])

    def test_제목에_세로줄이_있어도_제목으로_읽는다(self):
        e = worklog.parse_worklog("## 2026-01-01 | KMS | a | b\n- 질문: q\n")[0]
        self.assertEqual((e.project, e.title), ("KMS", "a | b"))


class JudgeTest(unittest.TestCase):
    """분류·제품·제외 판단."""

    @staticmethod
    def entry(project="JENNIFER", title="제목", keywords=(), question="q", conclusion="c"):
        return worklog.Entry("2026-01-01", project, title, "f.md", question, conclusion, "", list(keywords))

    def test_분류는_낱말_우선_그다음_프로젝트_기본값(self):
        # 2026-11-29 분류 개편: WAS → WebSphere·Liberty·IHS, APM → JENNIFER
        self.assertEqual(worklog.category_for(self.entry("JENNIFER")), "JENNIFER")
        self.assertEqual(worklog.category_for(self.entry("Liberty")), "Liberty")
        self.assertEqual(worklog.category_for(self.entry("WebSphere", "WAS ND dmgr 기동 실패")), "WebSphere")
        # 제니퍼 글에 WAS 라는 말이 있어도 JENNIFER 가 먼저다
        self.assertEqual(worklog.category_for(self.entry("한화손보", "제니퍼 에이전트와 WAS 연동")), "JENNIFER")
        # Liberty 글에 IHS·WAS 라는 말이 있어도 Liberty 가 먼저다
        self.assertEqual(worklog.category_for(self.entry("국회도서관", "WAS ND→Liberty 이전, IHS 플러그인 병합")), "Liberty")
        # IHS 는 WebSphere 보다 먼저다
        self.assertEqual(worklog.category_for(self.entry("국회기록원", "WAS 앞단 IHS 인증서 교체")), "IHS")
        # 낱말에 안 걸리면 프로젝트 기본값
        self.assertEqual(worklog.category_for(self.entry("한화손보", "신규구축 검토")), "JENNIFER")
        self.assertEqual(worklog.category_for(self.entry("국회도서관", "화면 구성 분석")), "Liberty")
        self.assertEqual(worklog.category_for(self.entry("모르는프로젝트", "회의")), "기타")

    def test_주제는_낱말로_정하고_없으면_장애_해결(self):
        self.assertEqual(worklog.topic_for(self.entry(title="IHS 인증서 교체 후 기동 실패")), "인증서·보안")  # 인증서가 먼저
        self.assertEqual(worklog.topic_for(self.entry(title="WAS ND→Liberty 이전 계획")), "이전·패치")
        self.assertEqual(worklog.topic_for(self.entry(title="데이터서버 OOM 분석")), "성능·튜닝")
        self.assertEqual(worklog.topic_for(self.entry(title="에이전트 설치 문의")), "설치·구성")
        # "에이전트" 안의 "이전" 때문에 '이전·패치'로 가면 안 된다 (실제로 났던 오류)
        self.assertEqual(worklog.topic_for(self.entry(title="에이전트 연결 끊김")), "장애 해결")
        self.assertEqual(worklog.topic_for(self.entry(title="야간 재기동 스크립트")), "운영·점검")
        self.assertEqual(worklog.topic_for(self.entry(title="X-View 패킷 끊김")), "장애 해결")  # 걸리는 낱말 없음
        # 키워드도 본다. 프로젝트 이름은 보지 않는다 (프로젝트 이름 때문에 한 주제로 쏠리지 않게)
        self.assertEqual(worklog.topic_for(self.entry(title="문의", keywords=["keystore"])), "인증서·보안")
        self.assertEqual(worklog.topic_for(self.entry(project="국가전략포털 이중화", title="문의")), "장애 해결")

    def test_주제는_항상_DB가_허용하는_값(self):
        for title in ("인증서", "이전", "튜닝", "설치", "점검", "구조", "아무 말", ""):
            self.assertIn(worklog.topic_for(self.entry(title=title)), worklog.KB_TOPICS)

    def test_분류는_항상_DB가_허용하는_값(self):
        for project in ("JENNIFER", "Liberty", "KMS", "국회도서관", "없는것", ""):
            self.assertIn(worklog.category_for(self.entry(project)), worklog.KB_CATEGORIES)

    def test_제품_이름(self):
        self.assertEqual(worklog.product_for(self.entry("JENNIFER")), "JENNIFER")
        self.assertEqual(worklog.product_for(self.entry("UniOps", "Lite 0.12.0")), "UniOps for Liberty")
        self.assertEqual(worklog.product_for(self.entry("KMS", "부하테스트")), "WebSphere")
        self.assertIsNone(worklog.product_for(self.entry("국회도서관", "화면 구성 분석")))

    def test_제외_판단의_우선순위(self):
        personal = self.entry("기타", "가족 게임 앱")
        work = self.entry("JENNIFER", "분석")
        empty = self.entry("Liberty", "빈 항목", question="", conclusion="")
        self.assertEqual(worklog.exclusion_reason(personal, set(), set()), "개인 작업·PC 설정")
        self.assertIsNone(worklog.exclusion_reason(work, set(), set()))
        self.assertEqual(worklog.exclusion_reason(empty, set(), set()), "질문·결론이 비어 있음")
        # 선택 파일: '+' 는 기본 제외를 뒤집고, '-' 는 무엇보다 우선한다
        self.assertIsNone(worklog.exclusion_reason(personal, {personal.key}, set()))
        self.assertEqual(worklog.exclusion_reason(work, set(), {work.key}), "선택 파일에서 제외")
        self.assertEqual(worklog.exclusion_reason(work, {work.key}, {work.key}), "선택 파일에서 제외")


class ConvertTest(unittest.TestCase):
    """worklog.to_item / convert — 지식베이스 글로 바꾼 결과."""

    def setUp(self):
        self.entries = worklog.parse_worklog(SAMPLE, "2026-01.md")
        self.items, self.skipped = worklog.convert(self.entries, set(), set())

    def test_넣을_글과_뺀_항목(self):
        self.assertEqual([i["title"] for i in self.items], ["뷰서버 기동 실패 분석", "에이전트 설치 문의"])
        self.assertEqual([(e.title, r) for e, r in self.skipped],
                         [("가족 게임 앱", "개인 작업·PC 설정"), ("내용 없는 항목", "질문·결론이 비어 있음")])

    def test_칸_대응과_초안_상태(self):
        i = self.items[0]
        self.assertEqual((i["kind"], i["status"], i["category"], i["product"]), ("case", "draft", "JENNIFER", "JENNIFER"))
        self.assertIn(i["topic"], worklog.KB_TOPICS)
        self.assertEqual(i["source_note"], "작업일지 2026-01-05 뷰서버 기동 실패 분석")
        # 2026-12-04 개편: "… 이 원인" 문장은 원인 칸으로, 나머지는 해결 방법 칸으로 나뉜다
        self.assertEqual(i["cause"], "H2 잠금 파일이 원인")
        self.assertNotIn("원인", i["solution"])
        self.assertIn("### 원본", i["content"])
        self.assertIn("- Claude 작업일지 2026-01.md › 2026-01-05", i["content"])
        self.assertIn("산출물(작성자 노트북에 있음)", i["content"])
        # "미해결: 라이선스 확인" 은 추가 설명의 '남은 일' 로 간다
        self.assertIn("### 남은 일\n\n- 라이선스 확인", self.items[1]["content"])
        self.assertEqual(i["author_name"], "이충호")

    def test_민감정보가_결과에_남지_않는다(self):
        blob = json.dumps(self.items, ensure_ascii=False)
        for secret in ("192.168.10.21", "010-1234-5678", "Secret!23", "hong@example.com"):
            self.assertNotIn(secret, blob, secret)
        self.assertEqual(self.items[0]["masked"], ["사설 IP 1개", "휴대전화 번호 1개", "비밀번호 값 1개"])

    def test_고객사_이름은_가리지_않고_정식_이름으로_연결한다(self):
        self.assertEqual(self.items[1]["customer_name"], "한화손해보험")
        self.assertIsNone(self.items[0]["customer_name"])

    def test_국회기록원은_국회도서관에_연결하고_제안_단계_업체는_연결하지_않는다(self):
        # 2026-11-30 사용자 확인: 국회기록원은 국회도서관 계약에 포함, K2코리아는 영업 제안 단계(고객사 아님)
        entry = lambda project: worklog.Entry("2026-01-01", project, "제목", "f.md", "q", "c", "", [])
        self.assertEqual(worklog.to_item(entry("국회기록원"))["customer_name"], "국회도서관")
        self.assertIsNone(worklog.to_item(entry("K2코리아"))["customer_name"])
        self.assertEqual(worklog.to_item(entry("K2코리아"))["category"], "JENNIFER")  # 분류는 그대로

    def test_미해결_사례는_태그로_표시한다(self):
        self.assertIn("미해결", self.items[1]["tags"])
        self.assertNotIn("미해결", self.items[0]["tags"])

    def test_같은_날짜와_제목이_두_번이면_뒤의_것을_뺀다(self):
        items, skipped = worklog.convert([self.entries[0], self.entries[0]], set(), set())
        self.assertEqual(len(items), 1)
        self.assertEqual(skipped[0][1], "같은 날짜·제목이 앞에 있음")

    def test_검토_파일에_요약과_본문이_들어간다(self):
        text = worklog.review_markdown(self.items, self.skipped, ["2026-01-09 | 없는 항목"], ["엉터리 줄"])
        self.assertIn("지식베이스 초안으로 만들 글: **2건**", text)
        self.assertIn("| 2026-01-07 ／ 가족 게임 앱 | 기타 | 개인 작업·PC 설정 |", text)
        self.assertIn("형식이 틀려 무시한 줄: `엉터리 줄`", text)
        self.assertIn("작업일지에 없는 항목(날짜·제목 확인): `2026-01-09 | 없는 항목`", text)
        self.assertNotIn("Secret!23", text)


class SelectionTest(unittest.TestCase):
    """worklog.read_selection — 선택 파일 읽기."""

    def test_없는_파일은_빈_결과(self):
        self.assertEqual(worklog.read_selection(Path("없는파일.txt")), (set(), set(), []))

    def test_넣기_빼기_주석_틀린_줄(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "sel.txt"
            # 메모장이 붙이는 BOM(\ufeff)이 맨 앞에 있어도 첫 줄을 읽어야 한다
            f.write_text("\ufeff+ 2026-01-07 | 가족 게임 앱\n# 설명\n\n-2026-01-05|뷰서버 기동 실패 분석\n날짜 없는 줄\n", encoding="utf-8")
            include, exclude, bad = worklog.read_selection(f)
        self.assertEqual(include, {"2026-01-07 | 가족 게임 앱"})
        self.assertEqual(exclude, {"2026-01-05 | 뷰서버 기동 실패 분석"})
        self.assertEqual(bad, ["날짜 없는 줄"])


# ═══ 통합 시험: 실제 작업일지 전체 ═════════════════════════════════════════


@unittest.skipUnless(REAL_WORKLOG.is_dir(), f"실제 작업일지 폴더가 없어 건너뜀: {REAL_WORKLOG}")
class RealWorklogTest(unittest.TestCase):
    """실제 작업일지를 처음부터 끝까지 변환해 결과를 검사한다 (임시 폴더에만 쓴다)."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.out = Path(cls.tmp.name)
        cls.before = {f.name: f.stat().st_mtime_ns for f in REAL_WORKLOG.iterdir() if f.is_file()}
        cls.code = worklog.main(["--out", str(cls.out)])
        cls.items = json.loads((cls.out / "worklog-kb.json").read_text(encoding="utf-8"))
        cls.review = (cls.out / "worklog-검토.md").read_text(encoding="utf-8")
        cls.entries = worklog.read_worklog_dir(REAL_WORKLOG)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_정상_종료하고_글이_만들어진다(self):
        self.assertEqual(self.code, 0)
        self.assertGreater(len(self.items), 100)

    def test_읽은_항목은_넣었거나_뺐거나_둘_중_하나(self):
        skipped = self.review.split("## 4. 뺀 항목")[1].split("## 5.")[0].count("\n| 20")
        self.assertEqual(len(self.items) + skipped, len(self.entries))

    def test_모든_글이_DB_조건을_만족한다(self):
        for i in self.items:
            self.assertIn(i["category"], worklog.KB_CATEGORIES, i["key"])
            self.assertIn(i["topic"], worklog.KB_TOPICS, i["key"])
            self.assertEqual((i["kind"], i["status"]), ("case", "draft"), i["key"])
            self.assertTrue(i["title"].strip(), i["key"])
            self.assertTrue(i["symptom"] or i["solution"], i["key"])
            self.assertLessEqual(len(i["tags"]), 20, i["key"])

    def test_출처가_겹치지_않는다(self):
        notes = [i["source_note"] for i in self.items]
        self.assertEqual(len(notes), len(set(notes)))

    def test_가려야_할_값이_본문에_남아_있지_않다(self):
        for i in self.items:
            body = "\n".join(str(i[k] or "") for k in ("title", "symptom", "cause", "solution", "content", "environment")) + " ".join(i["tags"])
            for name, pattern in (("사설 IP", masking.PRIVATE_IP), ("메일", masking.EMAIL), ("휴대전화", masking.MOBILE),
                                  ("개인키", masking.PRIVATE_KEY)):
                self.assertIsNone(pattern.search(body), f"{name} 남음: {i['key']}")
            # 공인 IP로 보이는 값도 남으면 안 된다 (버전 번호는 이 검사에 걸리지 않는다)
            self.assertFalse([r for r in masking.find_review_values(body) if r.startswith("공인 IP")], i["key"])
            for m in masking.SECRET.finditer(body):
                self.assertEqual(m.group(3), "****", f"비밀번호 값 남음: {i['key']}")

    def test_개인_작업은_들어가지_않는다(self):
        self.assertFalse([i["key"] for i in self.items if i["project"] in worklog.EXCLUDED_PROJECTS])

    def test_작업일지_원본을_바꾸지_않는다(self):
        after = {f.name: f.stat().st_mtime_ns for f in REAL_WORKLOG.iterdir() if f.is_file()}
        self.assertEqual(after, self.before)


# ═══ 사용자 시험: 명령줄에서 치는 그대로 ═══════════════════════════════════


class CommandLineTest(unittest.TestCase):
    """사람이 터미널에서 실행하는 흐름. 가짜 작업일지 폴더를 임시로 만들어 쓴다."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.logs = self.root / "작업일지"
        self.logs.mkdir()
        (self.logs / "2026-01.md").write_text(SAMPLE, encoding="utf-8")
        (self.logs / "INDEX.md").write_text("# 색인 (월별 파일이 아니므로 읽지 않아야 한다)\n## 2026-01-01 | X | 색인 줄\n", encoding="utf-8")
        self.out = self.root / "out"

    def tearDown(self):
        self.tmp.cleanup()

    def test_도움말은_한국어로_나오고_정상_종료(self):
        r = run_cli("--help")
        self.assertEqual(r.returncode, 0)
        self.assertIn("작업일지 폴더", r.stdout)
        self.assertIn("DB에는 넣지 않습니다", r.stdout)

    def test_처음_실행하면_결과_두_개와_다음_할_일을_알려_준다(self):
        r = run_cli("--worklog", str(self.logs), "--out", str(self.out))
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("작업일지 4건을 읽었습니다.", r.stdout)  # INDEX.md 는 세지 않는다
        self.assertIn("지식베이스 초안으로 변환: 2건", r.stdout)
        self.assertIn("다음 할 일:", r.stdout)
        self.assertTrue((self.out / "worklog-kb.json").is_file())
        self.assertTrue((self.out / "worklog-검토.md").is_file())

    def test_폴더를_잘못_치면_이유와_할_일을_알려_주고_파일을_만들지_않는다(self):
        r = run_cli("--worklog", str(self.root / "없는폴더"), "--out", str(self.out))
        self.assertEqual(r.returncode, 1)
        self.assertIn("작업일지 폴더가 없습니다", r.stderr)
        self.assertIn("--worklog", r.stderr)
        self.assertFalse(self.out.exists())

    def test_월별_파일이_없는_폴더(self):
        empty = self.root / "빈폴더"
        empty.mkdir()
        r = run_cli("--worklog", str(empty), "--out", str(self.out))
        self.assertEqual(r.returncode, 1)
        self.assertIn("월별 파일(YYYY-MM.md)이 없습니다", r.stderr)

    def test_없는_선택_파일을_지정하면_멈춘다(self):
        r = run_cli("--worklog", str(self.logs), "--out", str(self.out), "--select", str(self.root / "없음.txt"))
        self.assertEqual(r.returncode, 1)
        self.assertIn("선택 파일이 없습니다", r.stderr)

    def test_모르는_옵션은_사용법을_보여_준다(self):
        r = run_cli("--apply")
        self.assertEqual(r.returncode, 2)
        self.assertIn("--apply", r.stderr)

    def test_검토_후_선택_파일로_넣고_빼고_다시_실행한다(self):
        # 1) 처음 실행 → 2건
        run_cli("--worklog", str(self.logs), "--out", str(self.out))
        # 2) 검토 파일을 보고 선택 파일을 만든다: 개인 항목 하나 넣고, 업무 항목 하나 빼고, 오타 한 줄
        (self.out / "worklog-선택.txt").write_text(
            "+ 2026-01-07 | 가족 게임 앱\n- 2026-01-05 | 뷰서버 기동 실패 분석\n- 2026-01-09 | 오타난 제목\n", encoding="utf-8")
        # 3) 다시 실행
        r = run_cli("--worklog", str(self.logs), "--out", str(self.out))
        self.assertEqual(r.returncode, 0, r.stderr)
        titles = [i["title"] for i in json.loads((self.out / "worklog-kb.json").read_text(encoding="utf-8"))]
        self.assertEqual(titles, ["에이전트 설치 문의", "가족 게임 앱"])
        self.assertIn("선택 파일의 항목이 작업일지에 없습니다(날짜·제목 확인): 2026-01-09 | 오타난 제목", r.stdout)

    def test_두_번_실행해도_결과가_같다(self):
        run_cli("--worklog", str(self.logs), "--out", str(self.out))
        first = (self.out / "worklog-kb.json").read_bytes()
        run_cli("--worklog", str(self.logs), "--out", str(self.out))
        self.assertEqual((self.out / "worklog-kb.json").read_bytes(), first)


if __name__ == "__main__":
    unittest.main(verbosity=2)


# ═══ 단위·사용자 시험: --since (매일 자동 등록, 2026-12-03 추가) ═════════════


class SinceTest(unittest.TestCase):
    """convert(since=…) 와 명령줄 --since — 시작 날짜 이전 항목은 넣지 않는다."""

    def setUp(self):
        self.entries = worklog.parse_worklog(SAMPLE, "2026-01.md")

    def test_시작일_당일은_넣고_전날은_뺀다(self):
        items, skipped = worklog.convert(self.entries, set(), set(), since="2026-01-06")
        self.assertEqual([i["title"] for i in items], ["에이전트 설치 문의"])
        self.assertIn(("뷰서버 기동 실패 분석", "2026-01-06 이전 항목"), [(e.title, r) for e, r in skipped])

    def test_시작일이_없으면_예전과_같다(self):
        a, _ = worklog.convert(self.entries, set(), set())
        b, _ = worklog.convert(self.entries, set(), set(), since=None)
        self.assertEqual(a, b)

    def test_시작일이_모든_항목보다_뒤면_0건(self):
        items, skipped = worklog.convert(self.entries, set(), set(), since="2026-02-01")
        self.assertEqual(items, [])
        self.assertEqual(len(skipped), len(self.entries))

    def test_시작일보다_앞선_항목은_선택_파일의_넣기로도_되살리지_않는다(self):
        # 자동 등록은 옛 글을 절대 다시 보지 않아야 한다 (사람이 지운 초안이 되살아나는 것을 막음)
        items, _ = worklog.convert(self.entries, {"2026-01-05 | 뷰서버 기동 실패 분석"}, set(), since="2026-01-06")
        self.assertNotIn("뷰서버 기동 실패 분석", [i["title"] for i in items])

    def test_날짜_검사(self):
        self.assertEqual(worklog.parse_since("2026-11-29"), "2026-11-29")
        for bad in ("2026-13-01", "2026-02-30", "20261129", "2026-1-5", "어제", ""):
            with self.subTest(bad=bad), self.assertRaises(Exception):
                worklog.parse_since(bad)


class SinceCommandLineTest(unittest.TestCase):
    """사람이(또는 예약 작업이) --since 를 붙여 실행하는 흐름."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.logs = self.root / "작업일지"
        self.logs.mkdir()
        (self.logs / "2026-01.md").write_text(SAMPLE, encoding="utf-8")
        self.out = self.root / "out"

    def tearDown(self):
        self.tmp.cleanup()

    def test_시작일_이후만_적재_파일에_들어간다(self):
        r = run_cli("--worklog", str(self.logs), "--out", str(self.out), "--since", "2026-01-06")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("지식베이스 초안으로 변환: 1건", r.stdout)
        data = json.loads((self.out / "worklog-kb.json").read_text(encoding="utf-8"))
        self.assertEqual([i["source_note"] for i in data], ["작업일지 2026-01-06 에이전트 설치 문의"])

    def test_날짜를_잘못_치면_예시와_함께_멈추고_파일을_만들지_않는다(self):
        r = run_cli("--worklog", str(self.logs), "--out", str(self.out), "--since", "2026-13-01")
        self.assertEqual(r.returncode, 2)  # argparse 의 입력 오류 코드
        self.assertIn("날짜 형식이 틀렸습니다", r.stderr)
        self.assertIn("예: 2026-11-29", r.stderr)
        self.assertFalse(self.out.exists())
