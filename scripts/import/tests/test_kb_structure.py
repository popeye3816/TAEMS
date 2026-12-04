"""
단위 시험: scripts/import/kb_structure.py (작업일지 문단 → 읽기 쉬운 지식베이스 칸)

실행: python -m unittest discover -s scripts/import/tests -v   (npm run test:import)
DB·파일 없이 돈다. 실제 작업일지 전체로 돌리는 통합 시험은 test_worklog.py 의 RealWorklogTest 와
StructureRealTest(아래, 작업일지 폴더가 있을 때만)에 있다.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SCRIPT_DIR))

import kb_structure as ks  # noqa: E402
import worklog  # noqa: E402


class SplitTopTest(unittest.TestCase):
    """괄호·따옴표 밖에서만 나누기."""

    def test_괄호_안의_쉼표는_나누지_않는다(self):
        self.assertEqual(ks.split_top("a(b, c), d", (", ",)), ["a(b, c)", "d"])
        self.assertEqual(ks.split_top('x "y, z", w', (", ",)), ['x "y, z"', "w"])
        self.assertEqual(ks.split_top("`a, b`, c", (", ",)), ["`a, b`", "c"])

    def test_짝_없는_닫는_괄호는_무시한다(self):
        self.assertEqual(ks.split_top("1) 설치, 2) 확인", (", ",)), ["1) 설치", "2) 확인"])

    def test_짝이_안_맞으면_괄호를_따지지_않고_나눈다(self):
        # 여는 괄호만 있으면 끝까지 '괄호 안'이 되어 하나도 안 나뉘는 것을 막는다
        self.assertEqual(ks.split_top("(1 확인, 2 적용", (", ",)), ["(1 확인", "2 적용"])
        self.assertEqual(ks.split_top('a "b, c', (", ",)), ['a "b', "c"])

    def test_빈_조각은_버린다(self):
        self.assertEqual(ks.split_top(", a, , b, ", (", ",)), ["a", "b"])
        self.assertEqual(ks.split_top("", (", ",)), [])


class SentenceTest(unittest.TestCase):
    """문장 나누기."""

    def test_마침표_공백에서_나누고_끝_마침표를_뗀다(self):
        self.assertEqual(ks.split_sentences("가 확인. 나 적용. 다 끝."), ["가 확인", "나 적용", "다 끝"])

    def test_버전_번호와_괄호_안은_자르지_않는다(self):
        text = "WAS 8.5.5.11 에서 확인. 로그(a. b 포함)를 봄. 다음"
        self.assertEqual(ks.split_sentences(text), ["WAS 8.5.5.11 에서 확인", "로그(a. b 포함)를 봄", "다음"])

    def test_숫자_뒤_마침표는_자르지도_떼지도_않는다(self):
        self.assertEqual(ks.split_sentences("버전은 9.0. 다음 단계"), ["버전은 9.0. 다음 단계"])

    def test_줄바꿈도_문장_경계(self):
        self.assertEqual(ks.split_sentences("첫 줄\n\n추가(같은 날): 둘째"), ["첫 줄", "추가(같은 날): 둘째"])
        self.assertEqual(ks.split_sentences(""), [])


class KindTest(unittest.TestCase):
    """문장 종류 판단."""

    def test_원인(self):
        for s in ("원인은 프로파일마다 설정이 따로인 것", "데이터서버가 떠 있지 않은 것이 원인",
                  "PKIX 원인 분석: R6 이 없음", "keytool 로 R6 없음 → 원인 확정", "원인: 포트 충돌"):
            with self.subTest(s=s):
                self.assertEqual(ks.kind_of(s), "cause")

    def test_원인을_밝힌_여러_표현(self):
        for s in ("즉 원인은 IHS 인증서 만료", "버튼 비활성 원인은 버그가 아니라 권한 23번",
                  "issue_attachments 테이블 누락이 원인으로 patch 실행해 해결", "fonts 234MB 가 원인 추정",
                  "error_log 로 원인 방향 확정"):
            with self.subTest(s=s):
                self.assertEqual(ks.kind_of(s), "cause")

    def test_원인을_묻거나_못_밝힌_문장은_원인이_아니다(self):
        for s in ("서버가 안 떠서 원인을 찾아 달라고 함", "창이 닫힌 원인은 미확정", "UniOps 는 원인 아님(헤더 없음)",
                  "CWWKS4001I 원인 후보에서 브라우저 제외", "팬 소음 원인이던 변환 작업도 종료",
                  "메시지 원인과 로그 분석 방법도 안내", "JNDI 조회 실패(원인 미조사)"):
            with self.subTest(s=s):
                self.assertNotEqual(ks.kind_of(s), "cause")

    def test_검증과_남은_일(self):
        self.assertEqual(ks.kind_of("시험 87건 통과(WSL Ubuntu)"), "verify")
        self.assertEqual(ks.kind_of("단위 39·통합 7 시험 46건 통과"), "verify")
        self.assertEqual(ks.kind_of("실제 서버는 미검증"), "verify")
        self.assertEqual(ks.kind_of("미해결: 운영 미적용, AIX 미검증"), "todo")  # 앞머리 '미해결' 이 먼저
        self.assertEqual(ks.kind_of("설정을 바꾸고 재기동"), "solution")


class LabelTest(unittest.TestCase):
    """짧은 앞머리를 굵게."""

    def test_짧은_앞머리는_굵게(self):
        self.assertEqual(ks.bold_label("추가(같은 날): 메일 회신"), "**추가(같은 날)**: 메일 회신")
        self.assertEqual(ks.bold_label("11/30 개편: 스크립트 분리"), "**11/30 개편**: 스크립트 분리")

    def test_시각_드라이브_주소_긴_문장은_그대로(self):
        for s in ("09:48 부터 오류", "C: 드라이브 정리", "https: 로 접속",
                  "명령 묶음은 PC 가짜 로그로만 확인한 뒤 정리함: 실제 미검증", "`a: b` 설정"):
            with self.subTest(s=s):
                self.assertEqual(ks.bold_label(s), s)


class ExplodeTest(unittest.TestCase):
    """긴 나열 문장 펼치기."""

    def test_긴_나열은_하위_글머리표로(self):
        items = [f"항목{n} 설명을 길게 적은 문장 조각으로 실제 확인 결과를 담았습니다(a, b)" for n in range(1, 6)]
        line = "실제 WAS 로 설치해 확인: " + ", ".join(items)
        self.assertGreater(len(line), ks.EXPLODE_MIN)
        self.assertEqual(ks.explode(line), "실제 WAS 로 설치해 확인:\n" + "\n".join(f"  - {x}" for x in items))

    def test_짧거나_조각이_적거나_머리말이_길면_그대로(self):
        self.assertEqual(ks.explode("확인: a, b, c"), "확인: a, b, c")  # 짧음
        two = "확인: " + "가" * 150 + ", " + "나" * 150
        self.assertEqual(ks.explode(two), two)  # 조각 2개
        long_head = "머" * 170 + ": a, b, c, " + "d" * 50
        self.assertEqual(ks.explode(long_head), long_head)
        no_colon = "가" * 250
        self.assertEqual(ks.explode(no_colon), no_colon)

    def test_시각의_콜론에서는_나누지_않는다(self):
        line = "09:48부터 " + ", ".join("오류 반복 기록이 이어짐" for _ in range(20))
        self.assertEqual(ks.explode(line), line)

    def test_글머리표에서_하위_목록으로_들여쓴다(self):
        line = "설치해 확인: " + ", ".join("x" * 60 for _ in range(4))
        out = ks.bullets(["짧은 문장", line])
        self.assertIn("- 설치해 확인:\n  - " + "x" * 60, out)


class StructureTest(unittest.TestCase):
    """결론 전체 나누기."""

    def test_원인_해결_검증_남은일로_나눈다(self):
        r = ks.structure("원인은 H2 잠금 파일. 잠금 파일을 지우고 재기동. 시험 3건 통과. 미해결: 운영 반영, 문서 정리")
        self.assertEqual(r.cause, "H2 잠금 파일")
        self.assertEqual(r.solution, "잠금 파일을 지우고 재기동")  # 한 문장이면 글머리표 없이
        self.assertEqual(r.verify, ["시험 3건 통과"])
        self.assertEqual(r.todo, ["운영 반영", "문서 정리"])

    def test_여러_문장이면_글머리표(self):
        r = ks.structure("A 설정. B 적용. C 확인")
        self.assertEqual(r.solution, "- A 설정\n- B 적용\n- C 확인")
        self.assertEqual(r.cause, "")

    def test_긴_글은_추가_작업과_날짜에서_소제목으로_묶는다(self):
        # "작업 1." 처럼 마침표 앞이 숫자면 버전 번호로 보고 자르지 않으므로 낱말로 끝나는 문장을 쓴다
        base = ". ".join(f"{n}번 작업 끝" for n in range(1, 8))
        r = ks.structure(f"{base}. 추가: 덤프 확인. 덤프 분석 끝. 12/03 메일 발송. 고객 회신")
        self.assertTrue(r.solution.startswith("- 1번 작업 끝\n"), r.solution)
        self.assertIn("**추가**\n\n- 덤프 확인\n- 덤프 분석 끝", r.solution)
        self.assertIn("**12/03**\n\n- 메일 발송\n- 고객 회신", r.solution)

    def test_짧은_글은_묶지_않는다(self):
        r = ks.structure("가. 나. 추가: 다")
        self.assertNotIn("**추가**\n", r.solution)
        self.assertIn("- **추가**: 다", r.solution)

    def test_빈_결론(self):
        r = ks.structure("")
        self.assertEqual((r.cause, r.solution, r.verify, r.todo), ("", "", [], []))

    def test_글자를_잃지_않는다(self):
        # 나눈 뒤 다시 모아도 원래 낱말이 모두 남아 있어야 한다 (규칙이 문장을 삼키면 안 됨)
        text = "원인은 A(x. y). B 적용, C 확인. 시험 2건 통과. 미해결: D, E(f, g)"
        r = ks.structure(text)
        joined = " ".join([r.cause, r.solution, *r.verify, *r.todo])
        for word in ("A(x. y)", "B 적용, C 확인", "시험 2건 통과", "D", "E(f, g)"):
            self.assertIn(word, joined)


class QuestionTest(unittest.TestCase):
    """증상(질문) 칸."""

    def test_짧으면_그대로(self):
        self.assertEqual(ks.tidy_question("서버가 안 뜬다. 원인을 찾아 달라"), "서버가 안 뜬다. 원인을 찾아 달라")

    def test_길면_글머리표(self):
        q = "가" * 80 + ". " + "나" * 80 + "."
        self.assertEqual(ks.tidy_question(q), f"- {'가' * 80}\n- {'나' * 80}")


@unittest.skipUnless(worklog.DEFAULT_WORKLOG_DIR.is_dir(), "작업일지 폴더가 없는 PC")
class StructureRealTest(unittest.TestCase):
    """통합 시험: 실제 작업일지 전체를 바꿔 보고, 읽기 쉬워졌는지 숫자로 확인한다."""

    @classmethod
    def setUpClass(cls):
        entries = worklog.read_worklog_dir(worklog.DEFAULT_WORKLOG_DIR)
        cls.items, _ = worklog.convert(entries, set(), set())

    def test_해결_방법에_긴_덩어리가_남지_않는다(self):
        # 글머리표 한 줄이 600자를 넘는 글이 전체의 5% 이하 (예전에는 결론 한 문단이 통째로 한 덩어리였다)
        long_lines = [i["key"] for i in self.items
                      if any(len(line) > 600 for line in (i["solution"] or "").splitlines())]
        self.assertLessEqual(len(long_lines), len(self.items) * 0.05, long_lines[:5])

    def test_원인_칸이_채워진_글이_생긴다(self):
        # 작업일지 대부분은 설치·문서 작성 같은 작업 기록이라 원인이 따로 없다.
        # 2026-12-04 측정: 174건 중 원인 문장이 있는 글 19건 → 규칙을 고치다 이보다 줄면 놓치는 것이 생긴 것.
        filled = sum(1 for i in self.items if i["cause"])
        self.assertGreaterEqual(filled, 19)

    def test_해결_방법에_남은_원인_낱말은_원인을_밝히지_못한_문장뿐(self):
        left = [line for i in self.items for line in (i["solution"] or "").splitlines() if "원인" in line]
        for line in left:
            with self.subTest(line=line[:60]):
                # 원인 규칙에 걸리지 않거나, '미확정·아님·후보' 처럼 원인을 밝히지 못한 표현이어야 한다
                sentence = line.lstrip("- ")
                self.assertTrue(ks.NOT_CAUSE.search(sentence) or not any(p.search(sentence) for p in ks.CAUSE_PATTERNS))

    def test_모든_글에_원본이_있고_비어_있는_글이_없다(self):
        for i in self.items:
            with self.subTest(key=i["key"]):
                self.assertIn("### 원본", i["content"])
                self.assertTrue(i["symptom"] or i["solution"] or i["cause"])


if __name__ == "__main__":
    unittest.main()
