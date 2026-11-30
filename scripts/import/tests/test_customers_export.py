"""
시험: 고객사 현행화 엑셀 내보내기 (customer_sheet.py, customers_export.py)

실행: python -m unittest discover -s scripts/import/tests      (= npm run test:import)
  - 단위·사용자 시험은 DB 없이 돈다 (가짜 자료).
  - 실제 DB 통합 시험은 환경변수 TAEMS_ENV 에 .env 파일 경로가 있을 때만 돈다 (DB 는 읽기만).
    예: $env:TAEMS_ENV=".env.development.local"; npm run test:import
"""

from __future__ import annotations

import datetime as dt
import os
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

import customer_sheet as cs  # noqa: E402
import customers_export as ex  # noqa: E402

REPO = HERE.parent.parent.parent
SCRIPT = HERE.parent / "customers_export.py"


def fake_data() -> dict:
    """DB 에서 읽은 것처럼 꾸민 자료 (고객사 2곳: 계약중 1, 계약종료 1)."""
    return {
        "customers": [
            {"id": "c1", "name": "가나다은행", "group_name": None, "status": "active", "ended_on": None, "ended_reason": None,
             "business_unit": "금융팀", "sales_rep_id": "s1", "importance": "상", "service_difficulty": None, "support_level": "2차",
             "remote_access": "가능", "products": ["WAS", "Jennifer"], "product_versions": "WAS 9.0.5", "business_scope": None,
             "annual_amount": 12000000, "inspection_cycle_note": "분기", "support_count_note": None, "address": "서울",
             "visit_procedure": None, "support_method": None, "inspection_method": None, "incident_procedure": None,
             "contact_temperament": None, "system_env_note": None, "extra_requirements": None, "site_notes": None, "notes": None,
             "updated_at": "2026-11-01T00:00:00+00:00"},
            {"id": "c2", "name": "라마바대학", "status": "ended", "ended_on": "2026-06-30", "ended_reason": "재계약 안 함",
             "sales_rep_id": None, "products": [], "annual_amount": None, "updated_at": "2026-07-01T00:00:00+00:00"},
        ],
        "systems": [{"id": "y1", "customer_id": "c1", "product": "WAS", "version": "9.0.5.12", "edition": "ND", "license_count": 4,
                     "environment": "운영", "updated_at": "2026-11-01T00:00:00+00:00"}],
        "contacts": [
            {"id": "p1", "customer_id": "c1", "name": "홍길동", "phone": "010-0000-0000", "is_primary": True, "is_active": True},
            {"id": "p2", "customer_id": "c1", "name": "옛담당", "is_primary": False, "is_active": False},
        ],
        "contracts": [{"id": "k1", "customer_id": "c1", "contract_no": "MA-1", "start_date": "2026-01-01", "end_date": "2026-12-31",
                       "amount": 12000000, "auto_renew": True}],
        "sales_names": {"s1": "김영업"},
        "sales_list": ["김영업", "박영업"],
    }


# ═══ 단위 시험 ═══════════════════════════════════════════════════════════


class DefinitionTest(unittest.TestCase):
    """칸 정의가 시스템(화면·DB)과 맞는가."""

    def test_선택값이_화면_정의와_같다(self):
        ts = (REPO / "src/lib/customer-fields.ts").read_text(encoding="utf-8")
        for name in ("LEVELS", "SUPPORT_LEVELS", "REMOTE_ACCESS", "PRODUCTS", "ENVIRONMENTS", "EDITIONS"):
            m = re.search(rf"export const {name} = \[([^\]]*)\]", ts)
            self.assertIsNotNone(m, name)
            self.assertEqual(tuple(re.findall(r'"([^"]+)"', m.group(1))), getattr(cs, name), name)

    def test_DB_칸_이름이_마이그레이션에_있다(self):
        sql = "\n".join(p.read_text(encoding="utf-8") for p in sorted((REPO / "supabase/migrations").glob("*.sql")))
        for sheet in cs.SHEETS:
            for col in sheet.cols:
                if not col.key.startswith("_"):
                    self.assertRegex(sql, rf"\b{col.key}\b", f"{sheet.name}.{col.key}")

    def test_접속정보_칸은_내보내지_않는다(self):
        keys = {c.key for s in cs.SHEETS for c in s.cols}
        for secret in ("ip_enc", "password_enc", "username_enc", "secret"):
            self.assertNotIn(secret, keys)

    def test_시트마다_첫_칸은_ID_이고_수정시각은_숨김(self):
        for sheet in cs.SHEETS:
            self.assertEqual((sheet.cols[0].key, sheet.cols[0].kind), ("id", "id"), sheet.name)
            self.assertEqual(sheet.cols[-1].kind, "hidden", sheet.name)
            self.assertEqual(len(set(sheet.headers())), len(sheet.cols), f"{sheet.name}: 머리글이 겹침")


class ConvertTest(unittest.TestCase):
    """to_cell / from_cell 값 변환."""

    col = staticmethod(lambda kind, choices=(): cs.Col("k", "머리글", kind, choices))

    def test_DB값을_엑셀값으로(self):
        self.assertEqual(cs.to_cell(self.col("list"), ["WAS", "Jennifer"]), "WAS, Jennifer")
        self.assertIsNone(cs.to_cell(self.col("list"), []))
        self.assertEqual(cs.to_cell(self.col("bool"), True), "Y")
        self.assertIsNone(cs.to_cell(self.col("bool"), False))
        self.assertEqual(cs.to_cell(self.col("int"), 1200), 1200)
        self.assertEqual(cs.to_cell(self.col("date"), "2026-11-30"), "2026-11-30")
        self.assertIsNone(cs.to_cell(self.col("text"), None))

    def test_엑셀값을_DB값으로_정상(self):
        self.assertEqual(cs.from_cell(self.col("list", cs.PRODUCTS), "WAS, Jennifer, WAS"), ["WAS", "Jennifer"])
        self.assertEqual(cs.from_cell(self.col("list", cs.PRODUCTS), ""), [])
        self.assertTrue(cs.from_cell(self.col("bool"), "y"))
        self.assertFalse(cs.from_cell(self.col("bool"), None))
        self.assertEqual(cs.from_cell(self.col("int"), "12,000,000원"), 12000000)
        self.assertEqual(cs.from_cell(self.col("int"), 4.0), 4)
        self.assertEqual(cs.from_cell(self.col("date"), dt.datetime(2026, 11, 30, 9, 0)), "2026-11-30")
        self.assertEqual(cs.from_cell(self.col("date"), "2026.11.30"), "2026-11-30")
        self.assertEqual(cs.from_cell(self.col("enum", cs.LEVELS), " 상 "), "상")
        self.assertEqual(cs.from_cell(self.col("text"), 9.0), "9")  # 엑셀이 숫자로 읽은 글
        self.assertIsNone(cs.from_cell(self.col("text"), "   "))

    def test_엑셀값을_DB값으로_오류는_이유를_알린다(self):
        cases = [
            (self.col("list", cs.PRODUCTS), "WAS, Tomcat", "Tomcat"),
            (self.col("bool"), "아마도", "Y 또는 빈칸"),
            (self.col("int"), "천만원", "숫자"),
            (self.col("int"), 1.5, "정수"),
            (self.col("date"), "2026-02-30", "날짜"),
            (self.col("enum", cs.LEVELS), "최상", "쓸 수 없는 값"),
        ]
        for col, raw, word in cases:
            with self.assertRaises(ValueError) as ctx:
                cs.from_cell(col, raw)
            self.assertIn(word, str(ctx.exception), raw)

    def test_내보낸값을_되읽으면_같은값(self):
        # 내보내기 → 되읽기 왕복이 값을 바꾸지 않아야 나중에 "바뀐 칸만" 정확히 찾을 수 있다
        samples = {"list": ["WAS", "IHS"], "bool": True, "int": 7, "date": "2026-01-02", "text": "메모"}
        for kind, v in samples.items():
            col = self.col(kind, cs.PRODUCTS if kind == "list" else ())
            self.assertEqual(cs.from_cell(col, cs.to_cell(col, v)), v, kind)


class BuildRowsTest(unittest.TestCase):
    """customers_export.build_rows — DB 자료 → 시트 행."""

    def setUp(self):
        self.rows = ex.build_rows(fake_data())

    def cell(self, sheet, row, key):
        return self.rows[sheet.name][row][[c.key for c in sheet.cols].index(key)]

    def test_행_수와_열_수(self):
        self.assertEqual({k: len(v) for k, v in self.rows.items()}, {"고객사": 2, "시스템": 1, "고객 담당자": 2, "계약": 1})
        for sheet in cs.SHEETS:
            for r in self.rows[sheet.name]:
                self.assertEqual(len(r), len(sheet.cols))

    def test_계산_칸(self):
        self.assertEqual(self.cell(cs.CUSTOMERS, 0, "_status"), "계약중")
        self.assertEqual(self.cell(cs.CUSTOMERS, 1, "_status"), "계약종료")
        self.assertEqual(self.cell(cs.CUSTOMERS, 0, "_sales_rep"), "김영업")
        self.assertIsNone(self.cell(cs.CUSTOMERS, 1, "_sales_rep"))
        self.assertEqual(self.cell(cs.SYSTEMS, 0, "_customer"), "가나다은행")
        self.assertEqual([self.cell(cs.CONTACTS, i, "_state") for i in (0, 1)], ["재직", "이전"])

    def test_값_변환(self):
        self.assertEqual(self.cell(cs.CUSTOMERS, 0, "products"), "WAS, Jennifer")
        self.assertEqual(self.cell(cs.CUSTOMERS, 1, "ended_on"), "2026-06-30")
        self.assertEqual(self.cell(cs.CONTRACTS, 0, "auto_renew"), "Y")
        self.assertEqual(self.cell(cs.CONTACTS, 0, "is_primary"), "Y")


# ═══ 통합 시험: 엑셀 파일 (DB 없이) ══════════════════════════════════════


class WorkbookTest(unittest.TestCase):
    """실제로 엑셀 파일을 쓰고 다시 열어 본다."""

    @classmethod
    def setUpClass(cls):
        from openpyxl import load_workbook

        cls.tmp = tempfile.TemporaryDirectory()
        cls.path = Path(cls.tmp.name) / "out.xlsx"
        cls.rows = ex.build_rows(fake_data())
        ex.write_workbook(cls.rows, fake_data()["sales_list"], cls.path, {"내보낸 시각": "시험"})
        cls.wb = load_workbook(cls.path)

    @classmethod
    def tearDownClass(cls):
        cls.wb.close()
        cls.tmp.cleanup()

    def test_시트_구성(self):
        self.assertEqual(self.wb.sheetnames, ["안내", "_목록", "고객사", "시스템", "고객 담당자", "계약"])
        self.assertEqual(self.wb["_목록"].sheet_state, "hidden")

    def test_다시_읽으면_쓴_것과_같다(self):
        self.assertEqual(ex.verify(self.path, self.rows), [])

    def test_고르기_목록이_붙어_있다(self):
        ws = self.wb["고객사"]
        formulas = [dv.formula1 for dv in ws.data_validations.dataValidation]
        self.assertIn('"상,중,하"', formulas)
        self.assertTrue(any(f.startswith("=_목록!") for f in formulas), "영업 담당 목록")
        self.assertIn('"운영,개발,기타"', [dv.formula1 for dv in self.wb["시스템"].data_validations.dataValidation])
        self.assertIn('"삭제"', [dv.formula1 for dv in self.wb["계약"].data_validations.dataValidation])

    def test_수정시각_열은_숨김_ID_열은_회색(self):
        from openpyxl.utils import get_column_letter

        ws = self.wb["시스템"]
        self.assertTrue(ws.column_dimensions[get_column_letter(len(cs.SYSTEMS.cols))].hidden)
        self.assertEqual(ws["A2"].fill.fgColor.rgb[-6:], ex.GRAY)
        self.assertEqual(ws["A2"].value, "y1")

    def test_날짜와_글은_글자_형식으로_둔다(self):
        ws = self.wb["계약"]
        col = [c.key for c in cs.CONTRACTS.cols].index("start_date") + 1
        self.assertEqual(ws.cell(2, col).number_format, "@")
        self.assertEqual(ws.cell(2, col).value, "2026-01-01")

    def test_verify_는_어긋난_파일을_잡는다(self):
        broken = {k: list(v) for k, v in self.rows.items()}
        broken["계약"] = broken["계약"] + [broken["계약"][0]]
        self.assertTrue(ex.verify(self.path, broken))


# ═══ 통합 시험: 실제 DB (TAEMS_ENV 가 있을 때만, 읽기만) ═════════════════

ENV = os.environ.get("TAEMS_ENV")


@unittest.skipUnless(ENV and (REPO / ENV).is_file(), "TAEMS_ENV 가 없어 건너뜀")
class RealDbTest(unittest.TestCase):
    def test_실제_DB에서_내보내고_다시_읽어_맞는다(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d) / "real.xlsx"
            code = ex.main(["--env", str(REPO / ENV), "--out", str(out)])
            self.assertEqual(code, 0)
            self.assertTrue(out.is_file())


# ═══ 사용자 시험: 명령줄 ═════════════════════════════════════════════════


class CommandLineTest(unittest.TestCase):
    """사람이 터미널에서 치는 그대로 실행한다."""

    def run_cli(self, *args, cwd=REPO):
        env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
        return subprocess.run([sys.executable, str(SCRIPT), *args], cwd=cwd, capture_output=True, text=True, encoding="utf-8", env=env)

    def test_도움말은_한국어(self):
        r = self.run_cli("--help")
        self.assertEqual(r.returncode, 0)
        self.assertIn("현행화용 엑셀", r.stdout)
        self.assertIn("--engineer", r.stdout)

    def test_접속_정보_파일이_없으면_다음_할_일을_알린다(self):
        r = self.run_cli("--env", "없는파일.env")
        self.assertEqual(r.returncode, 2)
        self.assertIn("--env 로 경로를 주세요", r.stderr)

    def test_키가_빠진_파일이면_무엇이_필요한지_알린다(self):
        with tempfile.TemporaryDirectory() as d:
            env = Path(d) / "x.env"
            env.write_text("# 주석\nNEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:1\n", encoding="utf-8")
            r = self.run_cli("--env", str(env))
            self.assertEqual(r.returncode, 2)
            self.assertIn("SUPABASE_SECRET_KEY", r.stderr)

    def test_접속이_안되면_비밀값_없이_원인을_알린다(self):
        with tempfile.TemporaryDirectory() as d:
            env = Path(d) / "x.env"
            env.write_text("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:1\nSUPABASE_SECRET_KEY='test-secret-value-1234'\n", encoding="utf-8")
            r = self.run_cli("--env", str(env), "--out", str(Path(d) / "o.xlsx"))
            self.assertEqual(r.returncode, 1)
            self.assertIn("접속하지 못했습니다", r.stderr)
            self.assertNotIn("test-secret-value-1234", r.stdout + r.stderr)  # 비밀값은 화면에 찍지 않는다
            self.assertFalse((Path(d) / "o.xlsx").exists())

    def test_키에_한글이나_공백이_섞이면_복사_실수를_알린다(self):
        # 실제로 났던 결함: 한글이 섞인 키로 접속하면 "latin-1 codec" 영어 오류만 나왔다
        with tempfile.TemporaryDirectory() as d:
            env = Path(d) / "x.env"
            env.write_text("NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:1\nSUPABASE_SECRET_KEY='키값-한글섞임'\n", encoding="utf-8")
            r = self.run_cli("--env", str(env))
            self.assertEqual(r.returncode, 2)
            self.assertIn("다시 복사해", r.stderr)
            self.assertNotIn("키값-한글섞임", r.stderr)

    def test_read_env_는_따옴표와_주석을_처리한다(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "a.env"
            p.write_text('﻿# c\nA="1"\nB=\'x=y\'\n\nC\n', encoding="utf-8")
            self.assertEqual(ex.read_env(p), {"A": "1", "B": "x=y"})


if __name__ == "__main__":
    unittest.main()
