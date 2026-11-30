"""
시험: 고객사 현행화 엑셀 반영 (customers_apply.py)

실행: python -m unittest discover -s scripts/import/tests      (= npm run test:import)
  - 단위·사용자 시험은 DB 없이 돈다 (가짜 자료와 임시 엑셀).
  - 실제 DB 에 반영하는 통합 시험은 저장소에 두지 않는다 (DB 를 바꾸므로). 노트북 내부 구성에서
    백업 → 시험용 엑셀 반영 → 같은 파일 재실행 → 충돌 → 백업 되돌리기 순서로 손으로 했다 (운영가이드 13절).
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import customer_sheet as cs  # noqa: E402
import customers_apply as ap  # noqa: E402
import customers_export as ex  # noqa: E402

REPO = HERE.parent.parent.parent
SCRIPT = HERE.parent / "customers_apply.py"
T0 = "2026-11-01T00:00:00+00:00"


def db() -> dict:
    """지금 DB 라고 꾸민 자료: 계약중 c1, 계약종료 c2."""
    return {
        "customers": [
            {"id": "c1", "name": "가나다은행", "status": "active", "ended_on": None, "ended_reason": None, "sales_rep_id": "s1",
             "importance": "중", "products": ["WAS"], "notes": None, "updated_at": T0},
            {"id": "c2", "name": "라마바대학", "status": "ended", "ended_on": "2026-06-30", "ended_reason": "재계약 안 함",
             "sales_rep_id": None, "products": [], "updated_at": T0},
        ],
        "systems": [{"id": "y1", "customer_id": "c1", "product": "WAS", "version": "9.0.5", "hostname": "web01", "business_name": None, "updated_at": T0}],
        "contacts": [{"id": "p1", "customer_id": "c1", "name": "홍길동", "is_active": True, "is_primary": True, "updated_at": T0}],
        "contracts": [{"id": "k1", "customer_id": "c1", "contract_no": "MA-1", "updated_at": T0}],
        "sales_names": {"s1": "김영업"},
        "sales_list": ["김영업", "박영업"],
    }


SALES = {"김영업": ["s1"], "박영업": ["s2"], "동명": ["s3", "s4"]}


def sheets_from_db(d: dict) -> dict[str, list[dict]]:
    """DB 자료를 내보낸 그대로의 엑셀 줄로 만든다 (사람이 아무것도 안 고친 상태)."""
    rows = ex.build_rows(d)
    out = {}
    for sheet in cs.SHEETS:
        out[sheet.name] = [{"_row": i, **{c.key: v for c, v in zip(sheet.cols, r)}} for i, r in enumerate(rows[sheet.name], 2)]
    return out


def plan(sheets, force=False):
    return ap.build_plan(sheets, db(), SALES, "2026-11-30", force)


# ═══ 단위 시험 ═══════════════════════════════════════════════════════════


class NoChangeTest(unittest.TestCase):
    def test_고치지_않은_엑셀은_변경이_없다(self):
        p = plan(sheets_from_db(db()))
        self.assertEqual((p.changes, p.errors, p.conflicts, p.missing), ([], [], [], []))


class UpdateTest(unittest.TestCase):
    def setUp(self):
        self.s = sheets_from_db(db())

    def test_칸_변경과_영업_담당_이름(self):
        c = self.s["고객사"][0]
        c["importance"], c["_sales_rep"], c["notes"] = "상", "박영업", "메모"
        p = plan(self.s)
        self.assertEqual(len(p.changes), 1)
        ch = p.changes[0]
        self.assertEqual((ch.kind, ch.id), ("update", "c1"))
        self.assertEqual(ch.values, {"importance": "상", "sales_rep_id": "s2", "notes": "메모"})
        self.assertEqual(ch.before["sales_rep_id"], "김영업")  # 비교표에는 이름으로

    def test_영업_담당_오류(self):
        self.s["고객사"][0]["_sales_rep"] = "없는사람"
        self.s["고객사"][1]["_sales_rep"] = "동명"
        p = plan(self.s)
        self.assertEqual(len(p.errors), 2)
        self.assertIn("찾을 수 없습니다", p.errors[0])
        self.assertIn("동명이인", p.errors[1])

    def test_계약_종료와_재개(self):
        self.s["고객사"][0]["ended_on"] = "2026-12-31"
        self.s["고객사"][1]["ended_on"] = None
        kinds = {(c.kind, c.id) for c in plan(self.s).changes}
        self.assertEqual(kinds, {("end", "c1"), ("resume", "c2")})

    def test_종료_사유만_있으면_오류(self):
        self.s["고객사"][0]["ended_reason"] = "사유만"
        self.assertIn("종료일이 없습니다", plan(self.s).errors[0])

    def test_재직_이전_변경(self):
        self.s["고객 담당자"][0]["_state"] = "이전"
        ch = plan(self.s).changes[0]
        self.assertEqual(ch.values, {"is_active": False})

    def test_삭제_표시와_이미_지운_행(self):
        self.s["계약"][0]["_action"] = "삭제"
        self.assertEqual([(c.kind, c.id) for c in plan(self.s).changes], [("delete", "k1")])
        self.s["계약"][0]["id"] = "이미지운ID"
        p = plan(self.s)
        self.assertEqual((p.changes, p.errors), ([], []))  # 이미 지운 행에 삭제 표시 → 할 일 없음

    def test_담당자_고객사는_삭제할_수_없다(self):
        self.s["고객 담당자"][0]["_action"] = "삭제"  # 담당자 시트에는 처리 칸이 없지만 값이 들어와도 무시된다
        self.assertEqual(plan(self.s).errors, [])


class InsertTest(unittest.TestCase):
    def setUp(self):
        self.s = sheets_from_db(db())

    def add(self, sheet, **vals):
        row = {"_row": 99, **{c.key: None for c in sheet.cols}, **vals}
        self.s[sheet.name].append(row)

    def test_새_시스템과_담당자(self):
        self.add(cs.SYSTEMS, customer_id="c1", product="Liberty", version="25.0.0.10")
        self.add(cs.CONTACTS, customer_id="c1", name="새담당", _state="재직")
        p = plan(self.s)
        self.assertEqual([c.kind for c in p.changes], ["insert", "insert"])
        self.assertEqual(p.changes[1].values["is_active"], True)

    def test_필수_칸과_남의_고객사(self):
        self.add(cs.SYSTEMS, customer_id="c1", product=None)
        self.add(cs.CONTACTS, customer_id="남의고객사", name="x")
        self.add(cs.CONTRACTS, customer_id=None)
        errors = plan(self.s).errors
        self.assertEqual(len(errors), 3)
        self.assertIn("필수 칸", errors[0])
        self.assertIn("내 담당 고객사가 아닙니다", errors[1])
        self.assertIn("고객사ID' 가 비어", errors[2])

    def test_이미_있는_행은_다시_넣지_않는다(self):
        self.add(cs.SYSTEMS, customer_id="c1", product="WAS", version="9.0.5", hostname="web01")
        self.add(cs.CONTACTS, customer_id="c1", name="홍길동")
        p = plan(self.s)
        self.assertEqual(p.changes, [])
        self.assertEqual(len(p.errors), 2)
        self.assertTrue(all("이미 같은 행" in e for e in p.errors))
        self.assertEqual(p.missing, [])

    def test_새_고객사(self):
        self.add(cs.CUSTOMERS, name="새고객사", products="WAS, IHS")
        ch = plan(self.s).changes[0]
        self.assertEqual((ch.kind, ch.values["name"], ch.values["products"]), ("insert", "새고객사", ["WAS", "IHS"]))


class GuardTest(unittest.TestCase):
    def setUp(self):
        self.s = sheets_from_db(db())

    def test_화면에서_바뀐_행은_충돌로_뺀다(self):
        self.s["고객사"][0]["importance"] = "상"
        self.s["고객사"][0]["updated_at"] = "2026-10-01T00:00:00+00:00"  # 내보낸 시점이 지금 DB 와 다름
        p = plan(self.s)
        self.assertEqual((p.changes, len(p.conflicts)), ([], 1))
        self.assertEqual(len(plan(self.s, force=True).changes), 1)

    def test_시각_표기가_달라도_같은_순간이면_충돌이_아니다(self):
        self.assertTrue(ap.same_time("2026-11-01T00:00:00+00:00", "2026-11-01 00:00:00Z"))
        self.assertTrue(ap.same_time("2026-11-01T09:00:00+09:00", "2026-11-01T00:00:00+00:00"))
        self.assertFalse(ap.same_time("2026-11-01T00:00:01+00:00", T0))

    def test_값이_틀린_줄은_오류이고_빠진_행으로_세지_않는다(self):
        self.s["시스템"][0]["product"] = "Tomcat"
        self.s["고객사"][0]["ended_on"] = "2026-02-30"
        p = plan(self.s)
        self.assertEqual(len(p.errors), 2)
        self.assertEqual(p.missing, [])

    def test_같은_ID_두_줄_모르는_ID_고객사ID_변경(self):
        self.s["고객사"].append(dict(self.s["고객사"][0], _row=50))
        self.s["시스템"][0]["customer_id"] = "c2"
        self.s["계약"][0]["id"] = "모르는ID"
        errors = " / ".join(plan(self.s).errors)
        self.assertIn("같은 ID 가 두 줄", errors)
        self.assertIn("고객사ID 를 바꿀 수 없습니다", errors)
        self.assertIn("DB(내 담당 범위)에 없습니다", errors)

    def test_엑셀에서_빠진_행은_알리기만(self):
        self.s["고객 담당자"] = []
        p = plan(self.s)
        self.assertEqual((p.changes, p.missing), ([], ["고객 담당자: 가나다은행 · 홍길동"]))


class ReviewTest(unittest.TestCase):
    def test_비교표_문장(self):
        s = sheets_from_db(db())
        s["고객사"][0]["_sales_rep"] = "박영업"
        s["고객 담당자"][0]["_state"] = "이전"
        md = ap.review_markdown(plan(s), {"엑셀": "x"}, {"s1": "김영업", "s2": "박영업"})
        self.assertIn("| 2 | 가나다은행 | 영업 담당 | 김영업 | 박영업 |", md)
        self.assertIn("| 재직/이전 | 재직 | 이전 |", md)
        self.assertIn("반영할 변경: **2건**", md)


# ═══ 통합 시험: 실제 엑셀 파일 읽기 ═════════════════════════════════════


class WorkbookReadTest(unittest.TestCase):
    def test_내보낸_파일을_그대로_읽으면_변경_없음(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "a.xlsx"
            ex.write_workbook(ex.build_rows(db()), [], path, {})
            sheets, errors = ap.read_workbook(path)
            self.assertEqual(errors, [])
            p = plan(sheets)
            self.assertEqual((p.changes, p.errors), ([], []))

    def test_머리글을_고치면_멈춘다(self):
        from openpyxl import load_workbook

        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "a.xlsx"
            ex.write_workbook(ex.build_rows(db()), [], path, {})
            wb = load_workbook(path)
            wb["시스템"]["H1"] = "제품"  # '제품 *' 의 * 를 지움
            del wb["계약"]
            wb.save(path)
            _, errors = ap.read_workbook(path)
            self.assertEqual(len(errors), 2)
            self.assertIn("머리글이 없습니다: 제품 *", errors[0])
            self.assertIn("'계약' 시트가 없습니다", errors[1])


# ═══ 사용자 시험: 명령줄 ═════════════════════════════════════════════════


class CommandLineTest(unittest.TestCase):
    def run_cli(self, *args):
        env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
        return subprocess.run([sys.executable, str(SCRIPT), *args], cwd=REPO, capture_output=True, text=True, encoding="utf-8", env=env)

    def test_도움말(self):
        r = self.run_cli("--help")
        self.assertEqual(r.returncode, 0)
        for word in ("--apply", "--force", "비교"):
            self.assertIn(word, r.stdout)

    def test_엑셀이_없으면_멈춘다(self):
        r = self.run_cli("없는파일.xlsx")
        self.assertEqual(r.returncode, 2)
        self.assertIn("엑셀 파일이 없습니다", r.stderr)

    def test_접속_정보가_없으면_멈춘다(self):
        with tempfile.TemporaryDirectory() as d:
            x = Path(d) / "a.xlsx"
            ex.write_workbook(ex.build_rows(db()), [], x, {})
            r = self.run_cli(str(x), "--env", str(Path(d) / "없음.env"))
            self.assertEqual(r.returncode, 2)
            self.assertIn("--env 로 경로를 주세요", r.stderr)


if __name__ == "__main__":
    unittest.main()
