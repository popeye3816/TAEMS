"""
내가 담당하는 고객사의 현재 정보를 "현행화용 엑셀"로 내보낸다. (DB 는 읽기만 한다)

사용법 (저장소 폴더에서)
  python scripts/import/customers_export.py                          운영 DB(.env.local), 담당자 이충호
  python scripts/import/customers_export.py --env .env.development.local   노트북 내부 구성
  python scripts/import/customers_export.py --engineer 홍길동 --out 경로.xlsx
  python scripts/import/customers_export.py --help

결과: 시트 5개 — 안내 / 고객사 / 시스템 / 고객 담당자 / 계약
  - 회색 칸(ID, 참고용 고객사명, 상태)은 고치지 않는다. 새 행은 ID 를 비워 둔다.
  - 고르기 칸(중요도·환경·제품 등)은 엑셀 목록에서 고른다.
  - 접속정보(IP·계정·비밀번호)는 넣지 않는다. 시스템의 IP 도 넣지 않는다(암호화된 값이라 담당자만 화면에서 본다).
  - 숨김 칸 '_수정시각'은 되읽을 때 그사이 화면에서 바뀐 행이 있는지 확인하는 데 쓴다. 지우지 않는다.
대상: 그 엔지니어가 "현재" 정·부 담당인 고객사 (계약종료 고객사 포함). 담당이 끝난 고객사는 넣지 않는다.

실행 계정: 이 PC 의 일반 사용자. DB 는 --env 파일의 SUPABASE_SECRET_KEY 로 읽는다(값은 화면에 찍지 않는다).
전제: Python 3.10 이상, openpyxl (pip install openpyxl). 그 밖에는 표준 라이브러리만.
주의: 결과 파일에는 고객 담당자 전화·메일이 들어 있다. 회사 안에서만 보관하고 메일로 밖에 보내지 않는다.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

# Windows 터미널(cp949)에서도 한국어 안내가 깨지지 않게 출력을 UTF-8 로 맞춘다
sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

sys.path.insert(0, str(Path(__file__).resolve().parent))
from customer_sheet import CONTACTS, CONTRACTS, CUSTOMERS, SHEETS, STATUS_LABEL, SYSTEMS, Col, Sheet, to_cell  # noqa: E402

DEFAULT_ENV = ".env.local"
DEFAULT_ENGINEER = "이충호"
DEFAULT_OUT_DIR = Path(r"C:\work\doc\claude_code\기술지원시스템")


# ── DB 읽기 (Supabase REST, 읽기만) ────────────────────────────────────────


def read_env(path: Path) -> dict[str, str]:
    """.env 파일에서 KEY=값 줄을 읽는다. 따옴표는 벗긴다. 주석(#)·빈 줄은 건너뛴다."""
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        out[k.strip()] = v.strip().strip('"').strip("'")
    return out


class Db:
    """Supabase REST(PostgREST)를 service_role 키로 읽는 아주 작은 도우미. GET 만 한다."""

    def __init__(self, url: str, key: str):
        self.base = url.rstrip("/") + "/rest/v1/"
        self.headers = {"apikey": key, "Authorization": f"Bearer {key}", "Accept": "application/json"}

    def get(self, table: str, params: dict[str, str]) -> list[dict]:
        """표 하나를 조건대로 읽는다. 예: get('staff', {'select': 'id,name', 'name': 'eq.이충호'})"""
        req = urllib.request.Request(self.base + table + "?" + urllib.parse.urlencode(params), headers=self.headers)
        with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310 (주소는 설정 파일의 우리 DB)
            return json.loads(res.read().decode("utf-8"))


def in_list(ids: list[str]) -> str:
    """PostgREST 의 in 조건 문자열. 예: in.(a,b,c)"""
    return "in.(" + ",".join(ids) + ")"


def fetch(db: Db, engineer: str) -> dict:
    """
    담당 고객사와 그 시스템·담당자·계약을 읽는다.

    돌려주는 값: {'customers': [...], 'systems': [...], 'contacts': [...], 'contracts': [...],
                 'sales_names': {staff_id: 이름}, 'sales_list': [영업 이름...]}
    담당 고객사가 없으면 ValueError (이름 오타일 가능성을 알려 준다).
    """
    staff = db.get("staff", {"select": "id,name,kind", "name": f"eq.{engineer}", "kind": "eq.engineer"})
    if not staff:
        raise ValueError(f"직원 명단에 엔지니어 '{engineer}' 가 없습니다. 이름을 확인하세요 (--engineer).")
    asg = db.get(
        "engineer_assignments",
        {"select": "customer_id,role", "staff_id": in_list([s["id"] for s in staff]), "ended_on": "is.null"},
    )
    ids = sorted({a["customer_id"] for a in asg})
    if not ids:
        raise ValueError(f"'{engineer}' 가 지금 담당하는 고객사가 없습니다.")

    def cols(sheet: Sheet) -> str:
        return ",".join(c.key for c in sheet.cols if not c.key.startswith("_"))

    customers = db.get("customers", {"select": cols(CUSTOMERS) + ",status,sales_rep_id", "id": in_list(ids), "order": "name"})
    systems = db.get("customer_systems", {"select": cols(SYSTEMS), "customer_id": in_list(ids), "order": "customer_id,product,business_name"})
    contacts = db.get(
        "customer_contacts",
        {"select": cols(CONTACTS) + ",is_active", "customer_id": in_list(ids), "order": "customer_id,is_active.desc,is_primary.desc,name"},
    )
    contracts = db.get("contracts", {"select": cols(CONTRACTS), "customer_id": in_list(ids), "order": "customer_id,start_date.desc.nullslast"})
    sales = db.get("staff", {"select": "id,name", "kind": "eq.sales", "is_active": "eq.true", "order": "name"})
    rep_ids = [c["sales_rep_id"] for c in customers if c.get("sales_rep_id")]
    names = {s["id"]: s["name"] for s in db.get("staff", {"select": "id,name", "id": in_list(rep_ids)})} if rep_ids else {}
    return {
        "customers": customers,
        "systems": systems,
        "contacts": contacts,
        "contracts": contracts,
        "sales_names": names,
        "sales_list": [s["name"] for s in sales],
    }


# ── 행 만들기 (순수 함수, 시험 대상) ───────────────────────────────────────


def build_rows(data: dict) -> dict[str, list[list]]:
    """
    DB 에서 읽은 자료를 시트별 행 목록으로 바꾼다.
    돌려주는 값: {시트 이름: [[칸 값...], ...]} — 열 순서는 customer_sheet 의 정의 그대로.
    """
    cname = {c["id"]: c["name"] for c in data["customers"]}

    def computed(sheet: Sheet, col: Col, row: dict):
        """'_' 로 시작하는 계산 칸의 값."""
        if col.key == "_status":
            return STATUS_LABEL.get(row.get("status"), row.get("status"))
        if col.key == "_sales_rep":
            return data["sales_names"].get(row.get("sales_rep_id"))
        if col.key == "_customer":
            return cname.get(row.get("customer_id"))
        if col.key == "_state":
            return "재직" if row.get("is_active", True) else "이전"
        if col.key == "_action":
            return None
        raise KeyError(f"{sheet.name}: 계산 방법이 없는 칸 {col.key}")

    out: dict[str, list[list]] = {}
    for sheet, rows in ((CUSTOMERS, data["customers"]), (SYSTEMS, data["systems"]), (CONTACTS, data["contacts"]), (CONTRACTS, data["contracts"])):
        out[sheet.name] = [
            [computed(sheet, c, r) if c.key.startswith("_") else to_cell(c, r.get(c.key)) for c in sheet.cols] for r in rows
        ]
    return out


# ── 엑셀 쓰기 ──────────────────────────────────────────────────────────────

GUIDE = [
    "고객사 현행화 엑셀 — 사용법",
    "",
    "1. 바뀐 칸만 고쳐 쓰면 됩니다. 고치지 않은 칸은 그대로 유지됩니다.",
    "2. 회색 칸(ID, 고객사명(참고), 상태)은 고치지 마세요. 시스템이 행을 찾는 열쇠입니다.",
    "3. 새로 추가: 맨 아래 빈 줄에 쓰고 ID 는 비워 두세요. 시스템·담당자·계약을 추가할 때는 '고객사' 시트의 ID 를 '고객사ID' 칸에 복사해 넣으세요.",
    "4. 계약이 끝난 고객사: '고객사' 시트의 '종료일'에 날짜를 넣으세요(사유는 선택). 지우지 않고 '계약종료'로 바뀝니다.",
    "5. 바뀐 고객 담당자: '재직/이전' 칸을 '이전'으로 바꾸고, 새 담당자는 새 줄로 추가하세요.",
    "6. 없어진 시스템·계약: '처리' 칸에 '삭제'를 고르세요.",
    "7. 고르기 칸(중요도·환경·제품 등)은 칸을 누르면 나오는 목록에서 고르세요. 제품(쉼표로)은 'WAS, Jennifer' 처럼 씁니다.",
    "8. 접속정보(IP·계정·비밀번호)는 이 파일에 넣지 마세요. 시스템 화면의 '접속정보' 탭에서 직접 입력합니다.",
    "",
    "돌려주시면 바로 넣지 않고 '바뀌는 내용 비교표'를 먼저 보여 드립니다. 확인 후에 반영합니다.",
    "주의: 고객 담당자 전화·메일이 들어 있습니다. 회사 안에서만 보관하세요.",
]

GRAY = "E5E7EB"


def write_workbook(rows: dict[str, list[list]], sales_list: list[str], path: Path, meta: dict[str, str]) -> None:
    """
    시트별 행을 엑셀 파일로 쓴다.
    - 머리글 굵게·고정(틀 고정), 회색(읽기 전용) 열, 숨김 열, 고르기 목록(데이터 유효성 검사), 머리글 메모.
    - 영업 담당 이름 목록은 숨김 시트 '_목록'에 두고 고르기 목록으로 연결한다.
    """
    from openpyxl import Workbook
    from openpyxl.comments import Comment
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.datavalidation import DataValidation

    wb = Workbook()
    guide = wb.active
    guide.title = "안내"
    for i, line in enumerate(GUIDE + ["", *(f"{k}: {v}" for k, v in meta.items())], 1):
        guide.cell(i, 1, line).font = Font(bold=(i == 1), size=13 if i == 1 else 11)
    guide.column_dimensions["A"].width = 120

    lists = wb.create_sheet("_목록")
    for i, name in enumerate(sales_list, 1):
        lists.cell(i, 1, name)
    lists.sheet_state = "hidden"

    gray = PatternFill("solid", fgColor=GRAY)
    extra_rows = 30  # 새 행을 쓸 빈 줄에도 고르기 목록을 붙여 둔다
    for sheet in SHEETS:
        ws = wb.create_sheet(sheet.name)
        data = rows[sheet.name]
        last = len(data) + 1 + extra_rows
        for j, col in enumerate(sheet.cols, 1):
            h = ws.cell(1, j, col.header)
            h.font = Font(bold=True)
            h.alignment = Alignment(wrap_text=True, vertical="center")
            if col.note:
                h.comment = Comment(col.note, "TAEMS")
            letter = get_column_letter(j)
            ws.column_dimensions[letter].width = col.width
            if col.kind == "hidden":
                ws.column_dimensions[letter].hidden = True
            if col.kind in ("id", "ro"):
                h.fill = gray
            if col.kind == "enum" or col.kind == "bool":
                options = ",".join(c for c in col.choices if c)
                dv = DataValidation(type="list", formula1=f'"{options}"', allow_blank=True)
                dv.error = f"목록에서 고르세요: {options}"
                dv.errorTitle = "고를 수 없는 값"
                ws.add_data_validation(dv)
                dv.add(f"{letter}2:{letter}{last}")
            if col.key == "_sales_rep" and sales_list:
                dv = DataValidation(type="list", formula1=f"=_목록!$A$1:$A${len(sales_list)}", allow_blank=True)
                ws.add_data_validation(dv)
                dv.add(f"{letter}2:{letter}{last}")
        for i, values in enumerate(data, 2):
            for j, (col, v) in enumerate(zip(sheet.cols, values), 1):
                c = ws.cell(i, j, v)
                if col.kind in ("id", "ro"):
                    c.fill = gray
                if col.kind == "date" or col.kind == "text":
                    c.number_format = "@"  # 엑셀이 날짜·숫자로 멋대로 바꾸지 않게 글자로 둔다
        ws.freeze_panes = "B2" if sheet is CUSTOMERS else "D2"
        ws.auto_filter.ref = f"A1:{get_column_letter(len(sheet.cols))}{max(1, len(data) + 1)}"
        ws.row_dimensions[1].height = 32

    path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(path)


def verify(path: Path, rows: dict[str, list[list]]) -> list[str]:
    """
    쓴 파일을 다시 읽어 시트별 행 수와 ID 가 쓴 것과 같은지 확인한다.
    돌려주는 값: 문제 문장 목록 (비어 있으면 정상)
    """
    from openpyxl import load_workbook

    wb = load_workbook(path, read_only=True)
    problems = []
    for sheet in SHEETS:
        ws = wb[sheet.name]
        got = [r for r in ws.iter_rows(min_row=2, values_only=True) if any(v not in (None, "") for v in r)]
        want = rows[sheet.name]
        if len(got) != len(want):
            problems.append(f"{sheet.name}: 행 수 {len(got)} (기대 {len(want)})")
        elif [r[0] for r in got] != [r[0] for r in want]:
            problems.append(f"{sheet.name}: ID 순서가 다릅니다")
        if [c.value for c in next(ws.iter_rows(max_row=1))] != sheet.headers():
            problems.append(f"{sheet.name}: 머리글이 정의와 다릅니다")
    wb.close()
    return problems


# ── 명령줄 ─────────────────────────────────────────────────────────────────


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(
        prog="customers_export.py",
        description="내가 담당하는 고객사 정보를 현행화용 엑셀로 내보냅니다. DB 는 읽기만 합니다.",
    )
    p.add_argument("--env", default=DEFAULT_ENV, help=f"DB 접속 정보 파일 (기본 {DEFAULT_ENV} = 운영, 노트북은 .env.development.local)")
    p.add_argument("--engineer", default=DEFAULT_ENGINEER, help=f"담당 엔지니어 이름 (기본 {DEFAULT_ENGINEER})")
    p.add_argument("--out", type=Path, help="결과 파일 경로 (기본: C:\\work\\doc\\claude_code\\기술지원시스템\\내담당고객사_현행화_<날짜>.xlsx)")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    env_path = Path(args.env)
    if not env_path.is_file():
        print(f"접속 정보 파일이 없습니다: {env_path}. 저장소 폴더에서 실행하거나 --env 로 경로를 주세요.", file=sys.stderr)
        return 2
    env = read_env(env_path)
    url, key = env.get("NEXT_PUBLIC_SUPABASE_URL"), env.get("SUPABASE_SECRET_KEY")
    if not url or not key:
        print(f"{env_path} 에 NEXT_PUBLIC_SUPABASE_URL 과 SUPABASE_SECRET_KEY 가 있어야 합니다.", file=sys.stderr)
        return 2
    # 키는 영문·숫자·기호로만 된 토큰이다. 한글·공백 등이 섞이면(복사 실수) 접속 단계에서
    # 뜻을 알 수 없는 영어 오류("latin-1 codec …")가 나므로 미리 확인해 알려 준다. 값 자체는 찍지 않는다.
    if not key.isascii() or any(ch.isspace() for ch in key):
        print(f"{env_path} 의 SUPABASE_SECRET_KEY 값에 영문·숫자·기호가 아닌 글자(한글·공백 등)가 있습니다. 키를 다시 복사해 넣으세요.", file=sys.stderr)
        return 2

    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=9)))  # 한국 시간
    out = args.out or DEFAULT_OUT_DIR / f"내담당고객사_현행화_{today:%Y%m%d}.xlsx"
    try:
        data = fetch(Db(url, key), args.engineer)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        return 1
    except OSError as e:  # 접속 실패 (주소·네트워크·키)
        print(f"DB 에 접속하지 못했습니다: {e}. --env 파일의 주소와 네트워크를 확인하세요.", file=sys.stderr)
        return 1

    rows = build_rows(data)
    meta = {
        "내보낸 시각": f"{today:%Y-%m-%d %H:%M} (한국 시간)",
        "담당 엔지니어": args.engineer,
        "원본 DB": urllib.parse.urlparse(url).hostname or "",
    }
    write_workbook(rows, data["sales_list"], out, meta)
    problems = verify(out, rows)
    for sheet in SHEETS:
        print(f"  {sheet.name}: {len(rows[sheet.name])}행")
    if problems:
        print("다시 읽어 확인했더니 문제가 있습니다:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1
    print(f"만들었습니다: {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
