"""
고객사 현행화 엑셀의 "칸 정의"와 값 변환 (DB 접속 없음, 순수 함수).

무엇을 하는 파일인가
  - 엑셀 시트 4개(고객사·시스템·고객 담당자·계약)의 열 순서, 머리글, DB 칸 이름, 값 종류를 한곳에 정의한다.
  - DB 값 → 엑셀 칸 값(to_cell), 엑셀 칸 값 → DB 값(from_cell) 변환을 둔다.
  - 내보내기(customers_export.py)와 나중의 되읽기(반영) 스크립트가 같은 정의를 쓰게 해, 열이 어긋나는 일을 막는다.

값 종류(kind)
  id     DB 고유 번호. 엑셀에서 고치면 안 된다(회색). 새 행은 비워 둔다.
  ro     참고용 읽기 전용(회색). 되읽을 때 무시한다. 예: 시스템 시트의 고객사명
  text   글
  enum   정해진 값 중 하나 (엑셀에 고르기 목록을 붙인다)
  int    정수 (쉼표·"원" 같은 글자는 빼고 읽는다)
  date   날짜 YYYY-MM-DD
  bool   예/아니오 → "Y" 또는 빈칸
  list   여러 값 → 쉼표로 이은 글 ("WAS, Jennifer")
  hidden 숨김 칸 (내보낸 시점의 수정 시각 — 되읽을 때 그사이 화면에서 바뀌었는지 확인하는 용도)

전제: Python 3.10 이상, 표준 라이브러리만 사용.
선택값 목록은 src/lib/customer-fields.ts 와 같아야 한다 (시험 test_customer_sheet.py 가 확인).
"""

from __future__ import annotations

import datetime as dt
import re
from dataclasses import dataclass, field

# ── 선택값 (src/lib/customer-fields.ts 와 같게) ────────────────────────────
LEVELS = ("상", "중", "하")
SUPPORT_LEVELS = ("1차", "2차")
REMOTE_ACCESS = ("가능", "부분", "불가")
PRODUCTS = ("WAS", "Jennifer", "IHS", "Liberty", "J*Link", "Cognos", "기타")
ENVIRONMENTS = ("운영", "개발", "기타")
EDITIONS = ("ND", "BASE")
CONTACT_STATE = ("재직", "이전")  # customer_contacts.is_active: true=재직, false=이전 담당자
ROW_ACTIONS = ("", "삭제")  # 시스템·계약 시트의 '처리' 칸
STATUS_LABEL = {"active": "계약중", "ended": "계약종료"}


@dataclass(frozen=True)
class Col:
    """엑셀 열 하나."""

    key: str  # DB 칸 이름 (계산 칸은 '_' 로 시작)
    header: str  # 엑셀 머리글
    kind: str  # 위 설명의 값 종류
    choices: tuple[str, ...] = ()  # enum 의 고르기 목록
    width: int = 14  # 열 너비 (글자 수 기준)
    note: str = ""  # 머리글 메모(엑셀 주석)로 보여 줄 설명


@dataclass(frozen=True)
class Sheet:
    """시트 하나."""

    name: str  # 엑셀 시트 이름
    table: str  # DB 표 이름
    cols: tuple[Col, ...] = field(default_factory=tuple)

    def headers(self) -> list[str]:
        return [c.header for c in self.cols]


CUSTOMERS = Sheet(
    "고객사",
    "customers",
    (
        Col("id", "ID (고치지 마세요)", "id", width=10),
        Col("name", "고객사명 *", "text", width=24),
        Col("group_name", "고객 그룹", "text"),
        Col("_status", "상태", "ro", width=9, note="계약중/계약종료. 바꾸려면 '종료일'을 넣거나 지우세요."),
        Col("ended_on", "종료일", "date", width=12, note="계약이 끝났으면 날짜(YYYY-MM-DD)를 넣습니다. 넣으면 계약종료로 바뀝니다."),
        Col("ended_reason", "종료 사유", "text", width=16),
        Col("business_unit", "영업팀", "text"),
        Col("_sales_rep", "영업 담당", "text", note="직원 명단(영업)에 있는 이름. 없는 이름은 반영할 때 알려 드립니다."),
        Col("importance", "중요도", "enum", LEVELS, 8),
        Col("service_difficulty", "서비스 난이도", "enum", LEVELS, 8),
        Col("support_level", "지원 등급", "enum", SUPPORT_LEVELS, 8, "1차: 누가 지원해도 무관 / 2차: 고급 엔지니어 필요"),
        Col("remote_access", "원격 지원", "enum", REMOTE_ACCESS, 8),
        Col("products", "제품 (쉼표로)", "list", PRODUCTS, 18, "쓸 수 있는 값: " + ", ".join(PRODUCTS)),
        Col("product_versions", "제품·버전 메모", "text", width=24),
        Col("business_scope", "업무 범위", "text", width=20),
        Col("annual_amount", "연간 금액(원)", "int", width=14),
        Col("inspection_cycle_note", "점검 시기", "text", width=16),
        Col("support_count_note", "지원 횟수", "text", width=14),
        Col("address", "고객사 위치", "text", width=24),
        Col("visit_procedure", "방문 시 출입 절차", "text", width=24),
        Col("support_method", "지원 빈도·방법", "text", width=24),
        Col("inspection_method", "정기점검 방법", "text", width=24),
        Col("incident_procedure", "장애 시 조치 절차", "text", width=24),
        Col("contact_temperament", "고객 담당자 성향", "text", width=20),
        Col("system_env_note", "대상 시스템 환경·구성", "text", width=24),
        Col("extra_requirements", "계약 외 추가 지원 요건", "text", width=20),
        Col("site_notes", "사이트 특이사항·미해결 이슈", "text", width=24),
        Col("notes", "기타 메모", "text", width=20),
        Col("updated_at", "_수정시각", "hidden"),
    ),
)

SYSTEMS = Sheet(
    "시스템",
    "customer_systems",
    (
        Col("id", "ID (고치지 마세요)", "id", width=10),
        Col("customer_id", "고객사ID (고치지 마세요)", "id", width=10, note="새 행은 '고객사' 시트의 ID를 복사해 넣으세요."),
        Col("_customer", "고객사명 (참고)", "ro", width=20),
        Col("business_name", "업무명", "text", width=18),
        Col("environment", "환경", "enum", ENVIRONMENTS, 8),
        Col("hostname", "호스트명", "text"),
        Col("os", "OS", "text"),
        Col("product", "제품 *", "enum", PRODUCTS, 10),
        Col("version", "버전", "text", width=12),
        Col("edition", "에디션", "enum", EDITIONS, 8),
        Col("license_count", "라이선스 수", "int", width=10),
        Col("cpu", "CPU", "text", width=10),
        Col("memory", "메모리", "text", width=10),
        Col("java_version", "Java", "text", width=12),
        Col("install_path", "설치 경로", "text", width=22),
        Col("log_path", "로그 경로", "text", width=22),
        Col("dump_path", "덤프 경로", "text", width=22),
        Col("note", "비고", "text", width=20),
        Col("_action", "처리", "enum", ROW_ACTIONS, 8, "지울 행만 '삭제'. 비워 두면 그대로 두거나 고친 값을 반영합니다."),
        Col("updated_at", "_수정시각", "hidden"),
    ),
)

CONTACTS = Sheet(
    "고객 담당자",
    "customer_contacts",
    (
        Col("id", "ID (고치지 마세요)", "id", width=10),
        Col("customer_id", "고객사ID (고치지 마세요)", "id", width=10, note="새 행은 '고객사' 시트의 ID를 복사해 넣으세요."),
        Col("_customer", "고객사명 (참고)", "ro", width=20),
        Col("name", "이름 *", "text", width=10),
        Col("title", "직책", "text", width=10),
        Col("organization", "소속", "text", width=16),
        Col("phone", "전화", "text", width=15),
        Col("email", "메일", "text", width=24),
        Col("is_primary", "주 담당 (Y)", "bool", ("Y", ""), 8),
        Col("_state", "재직/이전", "enum", CONTACT_STATE, 8, "그만두거나 바뀐 담당자는 '이전'으로 바꾸세요. 지우지 않고 이력으로 남깁니다."),
        Col("note", "비고", "text", width=20),
        Col("updated_at", "_수정시각", "hidden"),
    ),
)

CONTRACTS = Sheet(
    "계약",
    "contracts",
    (
        Col("id", "ID (고치지 마세요)", "id", width=10),
        Col("customer_id", "고객사ID (고치지 마세요)", "id", width=10, note="새 행은 '고객사' 시트의 ID를 복사해 넣으세요."),
        Col("_customer", "고객사명 (참고)", "ro", width=20),
        Col("contract_no", "계약번호", "text"),
        Col("contract_type", "유형", "text", width=8, note="MA / WA / PS / 퍼콜 등"),
        Col("contractor", "계약처(중간업체)", "text", width=16),
        Col("end_user", "최종 고객", "text", width=16),
        Col("description", "계약 내용", "text", width=24),
        Col("start_date", "시작일", "date", width=12),
        Col("end_date", "종료일", "date", width=12),
        Col("period_text", "기간 원문", "text", width=16),
        Col("amount", "금액(원)", "int", width=14),
        Col("products", "제품", "text", width=14),
        Col("billing_note", "청구 방식 메모", "text", width=18),
        Col("sales_team", "영업팀", "text"),
        Col("auto_renew", "자동 갱신 (Y)", "bool", ("Y", ""), 8),
        Col("note", "비고", "text", width=20),
        Col("_action", "처리", "enum", ROW_ACTIONS, 8, "지울 행만 '삭제'."),
        Col("updated_at", "_수정시각", "hidden"),
    ),
)

SHEETS: tuple[Sheet, ...] = (CUSTOMERS, SYSTEMS, CONTACTS, CONTRACTS)


# ── 값 변환 ────────────────────────────────────────────────────────────────


def to_cell(col: Col, value):
    """
    DB 값 하나를 엑셀 칸에 넣을 값으로 바꾼다.

    인자: col — 열 정의, value — DB 에서 읽은 값 (None 가능)
    돌려주는 값: 엑셀에 쓸 값 (문자열·정수·None)
    """
    if value is None:
        return None
    if col.kind == "list":
        return ", ".join(value) if value else None
    if col.kind == "bool":
        return "Y" if value else None
    if col.kind == "int":
        return int(value)
    if col.kind == "date":
        return str(value)[:10]  # DB 는 '2026-11-30' 문자열로 준다
    return str(value)


def from_cell(col: Col, raw):
    """
    엑셀 칸 값을 DB 에 넣을 값으로 바꾼다. 잘못된 값이면 ValueError (메시지는 사람이 읽는 문장).

    인자: col — 열 정의, raw — openpyxl 이 읽은 값 (문자열·숫자·날짜·None)
    돌려주는 값: DB 값. 빈칸은 None (list 는 빈 목록, bool 은 False)
    """
    if isinstance(raw, str):
        raw = raw.strip()
    empty = raw is None or raw == ""
    if col.kind == "list":
        if empty:
            return []
        items = [x.strip() for x in re.split(r"[,/·\n]+", str(raw)) if x.strip()]
        bad = [x for x in items if col.choices and x not in col.choices]
        if bad:
            raise ValueError(f"'{col.header}' 에 쓸 수 없는 값: {', '.join(bad)} (가능: {', '.join(col.choices)})")
        return list(dict.fromkeys(items))  # 같은 값은 한 번만, 순서 유지
    if col.kind == "bool":
        if empty:
            return False
        if str(raw).upper() in ("Y", "YES", "O", "TRUE", "1", "예"):
            return True
        if str(raw).upper() in ("N", "NO", "X", "FALSE", "0", "아니오"):
            return False
        raise ValueError(f"'{col.header}' 는 Y 또는 빈칸이어야 합니다 (지금: {raw})")
    if empty:
        return None
    if col.kind == "int":
        if isinstance(raw, (int, float)) and not isinstance(raw, bool):
            if float(raw) != int(raw):
                raise ValueError(f"'{col.header}' 는 정수여야 합니다 (지금: {raw})")
            return int(raw)
        digits = re.sub(r"[,\s원]", "", str(raw))
        if not re.fullmatch(r"-?\d+", digits):
            raise ValueError(f"'{col.header}' 는 숫자여야 합니다 (지금: {raw})")
        return int(digits)
    if col.kind == "date":
        if isinstance(raw, dt.datetime):
            return raw.date().isoformat()
        if isinstance(raw, dt.date):
            return raw.isoformat()
        s = str(raw).replace(".", "-").replace("/", "-")
        try:
            return dt.date.fromisoformat(s).isoformat()
        except ValueError:
            raise ValueError(f"'{col.header}' 는 날짜(YYYY-MM-DD)여야 합니다 (지금: {raw})") from None
    if col.kind == "enum":
        v = str(raw)
        if col.choices and v not in col.choices:
            raise ValueError(f"'{col.header}' 에 쓸 수 없는 값: {v} (가능: {', '.join(c for c in col.choices if c)})")
        return v
    # 엑셀이 숫자로 읽은 글(예: 전화번호 앞자리, 버전 9)을 "9.0" 처럼 바꾸지 않게 정수면 정수 모양으로 돌려준다
    if isinstance(raw, float) and raw.is_integer():
        return str(int(raw))
    return str(raw)
