"""
고쳐 쓴 "고객사 현행화 엑셀"을 운영 DB 와 비교해 비교표를 만들고, --apply 면 반영한다.

사용법 (저장소 폴더에서)
  python scripts/import/customers_apply.py <엑셀>                 비교표만 만든다 (DB 는 읽기만)
  python scripts/import/customers_apply.py <엑셀> --apply         비교표대로 반영한 뒤, 다시 읽어 남은 차이가 0 인지 확인
  python scripts/import/customers_apply.py <엑셀> --env .env.development.local   노트북 내부 구성 대상
  python scripts/import/customers_apply.py --help

엑셀: customers_export.py 가 만든 파일을 사람이 고친 것 (시트·머리글은 customer_sheet.py 정의).
비교 기준: 엑셀을 만든 원본 파일이 아니라 "지금의 DB" 다. 그래서 원본에 덮어 저장해도 된다.

무엇을 반영하나
  고객사      칸 변경, 영업 담당(이름 → 직원 명단), 종료일 입력 → 계약 종료(점검 취소 포함, DB 함수),
             종료일 삭제 → 계약 재개, ID 없는 새 줄 → 고객사 추가 + 나를 정 담당으로 배정
  시스템·계약  칸 변경, 새 줄 추가, '처리=삭제' → 삭제
  고객 담당자  칸 변경, 재직/이전 변경, 새 줄 추가 (지우지 않는다 — 이전 담당자로 이력 보존)
  엑셀에서 줄이 빠진 것은 아무것도 하지 않고 비교표에 "빠진 행"으로만 알린다.

안전장치
  - 칸 값이 틀리면(목록에 없는 값, 날짜 모양 등) 어느 시트 몇 번째 줄인지 알려 주고 반영하지 않는다.
  - 내 담당이 아닌 고객사 ID 는 거부한다.
  - 숨김 칸 '_수정시각'이 지금 DB 와 다르면(엑셀을 만든 뒤 화면에서 누가 고침) 그 행은 "충돌"로 빼고 반영하지 않는다.
    --force 를 주면 엑셀 값으로 덮어쓴다.
  - 반영은 여러 번의 API 호출이라 한 트랜잭션이 아니다. 그래서 반영 전에 백업(npm run backup)을 하고,
    반영 뒤 다시 비교해 남은 차이를 보여 준다. 중간에 실패하면 같은 명령을 다시 실행하면 남은 것만 반영된다.

실행 계정: 이 PC 의 일반 사용자. DB 접속은 --env 파일의 SUPABASE_SECRET_KEY (값은 화면에 찍지 않는다).
전제: Python 3.10 이상, openpyxl.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import urllib.parse
import urllib.request
import warnings
from dataclasses import dataclass, field
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")
sys.path.insert(0, str(Path(__file__).resolve().parent))
from customer_sheet import CONTACTS, CONTRACTS, CUSTOMERS, SHEETS, SYSTEMS, Col, Sheet, from_cell, to_cell  # noqa: E402
from customers_export import Db, fetch, in_list, read_env  # noqa: E402

DEFAULT_ENV = ".env.local"
DEFAULT_ENGINEER = "이충호"
OUT_DIR = Path(r"C:\work\doc\claude_code\기술지원시스템")
KST = dt.timezone(dt.timedelta(hours=9))


# ── 자료 구조 ──────────────────────────────────────────────────────────────


@dataclass
class Change:
    """반영할 변경 하나."""

    sheet: str  # 시트 이름
    kind: str  # update | insert | delete | end | resume
    row: int  # 엑셀 줄 번호 (사람에게 알려 주는 용도)
    label: str  # 사람이 읽는 대상 이름 (고객사명 / "고객사명 · 제품 버전" 등)
    id: str | None = None  # 대상 DB 행 (insert 는 None)
    values: dict = field(default_factory=dict)  # DB 칸 → 새 값
    before: dict = field(default_factory=dict)  # DB 칸 → 이전 값 (update 비교표용)
    headers: dict = field(default_factory=dict)  # DB 칸 → 엑셀 머리글 (비교표용)


@dataclass
class Plan:
    """비교 결과 전체."""

    changes: list[Change] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)  # 고쳐야 반영할 수 있는 것 (하나라도 있으면 반영 안 함)
    conflicts: list[str] = field(default_factory=list)  # 엑셀을 만든 뒤 화면에서 바뀐 행 (빼고 반영)
    missing: list[str] = field(default_factory=list)  # DB 에는 있는데 엑셀에 없는 행 (아무것도 하지 않음)


# ── 엑셀 읽기 ──────────────────────────────────────────────────────────────


def read_workbook(path: Path) -> tuple[dict[str, list[dict]], list[str]]:
    """
    엑셀을 시트별 [{'_row': 줄 번호, DB칸: 원래 칸 값...}] 로 읽는다. 값 변환은 아직 하지 않는다.
    머리글 글자로 열을 찾으므로 사람이 열 순서를 바꿔도 된다. 필요한 머리글이 없으면 오류 문장을 돌려준다.
    빈 줄(모든 칸이 비어 있음)은 건너뛴다.
    """
    from openpyxl import load_workbook

    errors: list[str] = []
    out: dict[str, list[dict]] = {}
    with warnings.catch_warnings():
        # 엑셀로 저장하면 붙는 "Data Validation extension" 안내는 읽기에 영향이 없어 숨긴다
        warnings.simplefilter("ignore")
        wb = load_workbook(path, data_only=True)
    for sheet in SHEETS:
        if sheet.name not in wb.sheetnames:
            errors.append(f"'{sheet.name}' 시트가 없습니다. 내보낸 파일의 시트 이름을 바꾸지 마세요.")
            continue
        ws = wb[sheet.name]
        header = {str(c.value).strip(): i for i, c in enumerate(ws[1]) if c.value is not None}
        lost = [c.header for c in sheet.cols if c.header not in header]
        if lost:
            errors.append(f"'{sheet.name}' 시트에 머리글이 없습니다: {', '.join(lost)}. 머리글은 고치지 마세요.")
            continue
        rows = []
        for n, values in enumerate(ws.iter_rows(min_row=2, values_only=True), 2):
            if all(v is None or (isinstance(v, str) and not v.strip()) for v in values):
                continue
            row = {"_row": n}
            for c in sheet.cols:
                i = header[c.header]
                row[c.key] = values[i] if i < len(values) else None
            rows.append(row)
        out[sheet.name] = rows
    wb.close()
    return out, errors


# ── 비교 (순수 함수, 시험 대상) ────────────────────────────────────────────


def norm(v):
    """
    비교용으로 값을 맞춘다: 빈 글·빈 목록·False 는 None, 글은 앞뒤 공백 제거.
    False 를 None 과 같게 보는 이유: 엑셀의 예/아니오 칸은 '아니오'를 빈칸으로 쓰므로,
    DB 값이 비어 있는(NULL) 행과 False 인 행을 다르게 보면 고치지 않은 줄이 변경으로 잡힌다.
    """
    if v is None or v is False or v == [] or v == "":
        return None
    if isinstance(v, str):
        return v.strip() or None
    return v


def same_time(a, b) -> bool:
    """두 수정 시각이 같은 순간인지 (표기 차이: 'T'/' ', '+00:00'/'Z', 소수점 자릿수를 무시)."""
    if not a or not b:
        return a == b
    def parse(s):
        s = str(s).replace(" ", "T").replace("Z", "+00:00")
        return dt.datetime.fromisoformat(s)
    try:
        return parse(a) == parse(b)
    except ValueError:
        return str(a) == str(b)


def build_plan(sheets: dict[str, list[dict]], db: dict, sales_ids: dict[str, list[str]], today: str, force: bool = False) -> Plan:
    """
    엑셀(read_workbook 결과)과 지금 DB(customers_export.fetch 결과)를 비교해 할 일을 만든다.

    인자: sales_ids — 영업 이름 → 직원 id 목록 (동명이인 확인용), today — 'YYYY-MM-DD' (새 담당 시작일)
         force — True 면 충돌 행도 반영 대상에 넣는다
    """
    plan = Plan()
    cur = {s.name: {r["id"]: r for r in db[key]} for s, key in ((CUSTOMERS, "customers"), (SYSTEMS, "systems"), (CONTACTS, "contacts"), (CONTRACTS, "contracts"))}
    my_customers = set(cur[CUSTOMERS.name])
    cname = {k: v["name"] for k, v in cur[CUSTOMERS.name].items()}
    rep_name = db["sales_names"]

    for sheet in SHEETS:
        seen: set[str] = set()  # 제대로 읽은 줄의 ID (같은 ID 두 줄 확인용)
        seen_all: set[str] = set()  # 오류가 있든 없든 엑셀에 있는 줄의 ID (빠진 행 계산용)
        for x in sheets.get(sheet.name, []):
            where = f"{sheet.name} {x['_row']}번째 줄"
            # 오류가 있는 줄도 엑셀에 있는 줄이므로, "엑셀에서 빠진 행"으로 세지 않게 ID 부터 기록한다
            raw_id = x.get("id")
            if raw_id not in (None, ""):
                seen_all.add(str(raw_id).strip())
            # 1) 칸 값 변환 (틀리면 오류로 모은다)
            vals: dict = {}
            bad = False
            for c in sheet.cols:
                if c.kind in ("ro", "hidden") or c.key in ("id",):
                    continue
                try:
                    vals[c.key] = from_cell(c, x.get(c.key))
                except ValueError as e:
                    plan.errors.append(f"{where}: {e}")
                    bad = True
            if bad:
                continue
            rid = from_cell(Col("id", "ID", "id"), x.get("id"))
            if rid and rid in seen:
                plan.errors.append(f"{where}: 같은 ID 가 두 줄에 있습니다 ({rid}).")
                continue
            if rid:
                seen.add(rid)
            # 고객사ID 확인 (자식 시트)
            if sheet is not CUSTOMERS:
                cid = vals.get("customer_id")
                if not cid:
                    plan.errors.append(f"{where}: '고객사ID' 가 비어 있습니다. '고객사' 시트의 ID 를 복사해 넣으세요.")
                    continue
                if cid not in my_customers:
                    plan.errors.append(f"{where}: 고객사ID {cid} 는 내 담당 고객사가 아닙니다.")
                    continue
            # 영업 담당 이름 → id
            if sheet is CUSTOMERS:
                name = vals.pop("_sales_rep", None)
                if name:
                    ids = sales_ids.get(name, [])
                    if len(ids) != 1:
                        plan.errors.append(f"{where}: 영업 담당 '{name}' 을(를) 직원 명단에서 {'찾을 수 없습니다' if not ids else '하나로 정할 수 없습니다(동명이인)'}.")
                        continue
                    vals["sales_rep_id"] = ids[0]
                else:
                    vals["sales_rep_id"] = None
            action = vals.pop("_action", None)
            state = vals.pop("_state", None)
            if sheet is CONTACTS:
                vals["is_active"] = state != "이전"
            headers = {c.key: c.header for c in sheet.cols}
            headers.update({"sales_rep_id": "영업 담당", "is_active": "재직/이전"})

            # 2) 새 줄
            if not rid:
                if action == "삭제":
                    continue  # 새 줄에 삭제 표시 → 무시
                required = {"customers": "name", "customer_systems": "product", "customer_contacts": "name", "contracts": None}[sheet.table]
                if required and not vals.get(required):
                    plan.errors.append(f"{where}: 새 줄에 필수 칸 '{headers[required]}' 이(가) 비어 있습니다.")
                    continue
                if sheet is CUSTOMERS and vals.get("ended_on"):
                    plan.errors.append(f"{where}: 새 고객사에 종료일을 넣을 수 없습니다.")
                    continue
                label = vals.get("name") if sheet is CUSTOMERS else f"{cname.get(vals['customer_id'])} · {describe(sheet, vals)}"
                # 같은 엑셀을 두 번 반영하면 새 줄이 또 들어간다. 이미 같은 행이 있으면 막는다.
                twin = next((r for r in cur[sheet.name].values() if same_row(sheet, r, vals)), None)
                if twin is not None:
                    plan.errors.append(f"{where}: 이미 같은 행이 있습니다 ({label}). 이미 반영한 엑셀을 다시 쓰는 중이면 새로 내보낸 파일을 쓰세요.")
                    continue
                ins = {k: v for k, v in vals.items() if v not in (None, [], False) or k in ("is_active",)}
                ins.pop("ended_on", None), ins.pop("ended_reason", None)
                plan.changes.append(Change(sheet.name, "insert", x["_row"], label, None, ins, {}, headers))
                continue

            # 3) 기존 줄
            old = cur[sheet.name].get(rid)
            if old is None and action == "삭제":
                continue  # 지울 행이 이미 없다 = 이미 지웠다 (같은 엑셀을 다시 실행한 경우). 할 일 없음
            if old is None:
                plan.errors.append(f"{where}: ID {rid} 가 지금 DB(내 담당 범위)에 없습니다. 지워졌거나 다른 고객사의 행입니다.")
                continue
            if sheet is not CUSTOMERS and vals["customer_id"] != old["customer_id"]:
                plan.errors.append(f"{where}: 고객사ID 를 바꿀 수 없습니다 (다른 고객사로 옮기려면 지우고 새 줄로 넣으세요).")
                continue
            label = old["name"] if sheet is CUSTOMERS else f"{cname.get(old['customer_id'])} · {describe(sheet, old)}"
            conflict = not same_time(x.get("updated_at"), old.get("updated_at"))

            if action == "삭제":
                if sheet is CONTACTS or sheet is CUSTOMERS:
                    plan.errors.append(f"{where}: 이 시트에서는 삭제할 수 없습니다.")
                    continue
                ch = Change(sheet.name, "delete", x["_row"], label, rid, {}, {}, headers)
            else:
                diff = {}
                for k, v in vals.items():
                    if k in ("customer_id", "ended_on", "ended_reason"):
                        continue
                    if norm(v) != norm(old.get(k)):
                        diff[k] = v
                ch = None
                if sheet is CUSTOMERS:
                    ended = old.get("status") == "ended"
                    if not ended and vals.get("ended_on"):
                        if conflict and not force:
                            plan.conflicts.append(f"{where} ({label}): 엑셀을 만든 뒤 화면에서 바뀌어 계약 종료를 반영하지 않았습니다.")
                        else:
                            plan.changes.append(Change(sheet.name, "end", x["_row"], label, rid,
                                                       {"ended_on": vals["ended_on"], "ended_reason": vals.get("ended_reason")}, {}, headers))
                    elif ended and not vals.get("ended_on") and old.get("ended_on"):
                        plan.changes.append(Change(sheet.name, "resume", x["_row"], label, rid, {}, {}, headers))
                    elif ended:
                        for k in ("ended_on", "ended_reason"):
                            if norm(vals.get(k)) != norm(old.get(k)):
                                diff[k] = vals.get(k)
                    elif vals.get("ended_reason"):
                        plan.errors.append(f"{where}: 종료 사유만 있고 종료일이 없습니다. 종료일을 넣거나 사유를 지우세요.")
                        continue
                if not diff:
                    continue
                ch = Change(sheet.name, "update", x["_row"], label, rid, diff, {k: old.get(k) for k in diff}, headers)
                if "sales_rep_id" in diff:  # 비교표에는 id 대신 이름을 보여 준다
                    ch.before["sales_rep_id"] = rep_name.get(old.get("sales_rep_id"), old.get("sales_rep_id"))
            if conflict and not force:
                plan.conflicts.append(f"{where} ({label}): 엑셀을 만든 뒤 화면에서 바뀌어 반영하지 않았습니다. 다시 내보내 고치거나 --force 를 쓰세요.")
                continue
            plan.changes.append(ch)

        # 엑셀의 새 줄(ID 없음)과 같은 행은 "빠진 행"이 아니다 (이미 반영한 엑셀을 다시 실행한 경우 DB 에 그 행이 있다)
        new_rows = [x for x in sheets.get(sheet.name, []) if x.get("id") in (None, "")]
        for rid, old in cur[sheet.name].items():
            if rid not in seen_all and not any(same_row(sheet, old, typed(sheet, x)) for x in new_rows):
                label = old["name"] if sheet is CUSTOMERS else f"{cname.get(old['customer_id'])} · {describe(sheet, old)}"
                plan.missing.append(f"{sheet.name}: {label}")
    return plan


def typed(sheet: Sheet, x: dict) -> dict:
    """엑셀 한 줄을 비교용 DB 값으로 바꾼다. 값이 틀린 칸은 None 으로 둔다 (같은 행 찾기에만 쓰므로)."""
    out = {}
    for c in sheet.cols:
        try:
            out[c.key] = from_cell(c, x.get(c.key))
        except ValueError:
            out[c.key] = None
    return out


def same_row(sheet: Sheet, r: dict, vals: dict) -> bool:
    """
    새 줄(vals)이 이미 DB 에 있는 행(r)과 같은 것인지. 다시 실행해 같은 행이 두 번 들어가는 것을 막는 기준이다.
      고객사: 이름 / 시스템: 고객사·제품·버전·호스트명·업무명 / 담당자: 고객사·이름 / 계약: 계약번호(없으면 고객사·시작일·내용)
    """
    def eq(*keys):
        return all(norm(r.get(k)) == norm(vals.get(k)) for k in keys)
    if sheet is CUSTOMERS:
        return eq("name")
    if sheet is SYSTEMS:
        return eq("customer_id", "product", "version", "hostname", "business_name")
    if sheet is CONTACTS:
        return eq("customer_id", "name")
    if vals.get("contract_no"):
        return eq("contract_no")
    return eq("customer_id", "start_date", "description")


def describe(sheet: Sheet, r: dict) -> str:
    """자식 행을 사람이 알아보는 짧은 이름으로. 예: 'WAS 9.0.5.12 (운영)', '홍길동', 'MA-2026-01'"""
    if sheet is SYSTEMS:
        s = " ".join(str(v) for v in (r.get("product"), r.get("version")) if v)
        return s + (f" ({r['environment']})" if r.get("environment") else "") + (f" {r['business_name']}" if r.get("business_name") else "")
    if sheet is CONTACTS:
        return str(r.get("name") or "")
    return str(r.get("contract_no") or r.get("description") or r.get("start_date") or "계약")


# ── 비교표 ─────────────────────────────────────────────────────────────────


def show(v, sales_names: dict, key: str = "") -> str:
    """비교표에 보여 줄 값. 영업 담당 id 는 이름으로, 재직 여부는 재직/이전으로."""
    if key == "is_active":
        return "재직" if v else "이전"
    if v in (None, "", []):
        return "(빈칸)"
    if isinstance(v, list):
        return ", ".join(v)
    if isinstance(v, bool):
        return "예" if v else "아니오"
    return str(sales_names.get(v, v))


def review_markdown(plan: Plan, meta: dict, sales_names: dict) -> str:
    """사람이 읽는 비교표(마크다운)."""
    count = lambda k: sum(1 for c in plan.changes if c.kind == k)
    L = [
        "# 고객사 현행화 비교표",
        "",
        *(f"- {k}: {v}" for k, v in meta.items()),
        "",
        "## 요약",
        "",
        f"- 반영할 변경: **{len(plan.changes)}건** (칸 변경 {count('update')}, 추가 {count('insert')}, 삭제 {count('delete')}, 계약 종료 {count('end')}, 계약 재개 {count('resume')})",
        f"- 오류(고쳐야 반영 가능): {len(plan.errors)}건",
        f"- 충돌(엑셀을 만든 뒤 화면에서 바뀜, 반영 안 함): {len(plan.conflicts)}건",
        f"- 엑셀에서 빠진 행(아무것도 하지 않음): {len(plan.missing)}건",
        "",
    ]
    if plan.errors:
        L += ["## 오류", "", *(f"- {e}" for e in plan.errors), ""]
    if plan.conflicts:
        L += ["## 충돌", "", *(f"- {e}" for e in plan.conflicts), ""]
    L += ["## 반영할 변경", ""]
    if not plan.changes:
        L.append("없음")
    for sheet in SHEETS:
        items = [c for c in plan.changes if c.sheet == sheet.name]
        if not items:
            continue
        L += [f"### {sheet.name}", "", "| 줄 | 대상 | 변경 | 이전 값 | 새 값 |", "|---|---|---|---|---|"]
        for c in items:
            cell = lambda s: str(s).replace("|", "／").replace("\n", " ")
            if c.kind == "update":
                for k, v in c.values.items():
                    L.append(f"| {c.row} | {cell(c.label)} | {cell(c.headers.get(k, k).rstrip(" *"))} | {cell(show(c.before.get(k), sales_names, k))} | {cell(show(v, sales_names, k))} |")
            elif c.kind == "insert":
                L.append(f"| {c.row} | {cell(c.label)} | 추가 | | {cell(', '.join(f'{c.headers.get(k, k).rstrip(" *")}={show(v, sales_names, k)}' for k, v in c.values.items() if k != 'customer_id'))} |")
            elif c.kind == "delete":
                L.append(f"| {c.row} | {cell(c.label)} | **삭제** | | |")
            elif c.kind == "end":
                L.append(f"| {c.row} | {cell(c.label)} | **계약 종료** | 계약중 | {c.values['ended_on']} {cell(c.values.get('ended_reason') or '')} (종료일 뒤 미실시 점검 취소) |")
            elif c.kind == "resume":
                L.append(f"| {c.row} | {cell(c.label)} | **계약 재개** | 계약종료 | 계약중 |")
        L.append("")
    if plan.missing:
        L += ["## 엑셀에서 빠진 행 (반영하지 않음)", "", *(f"- {m}" for m in plan.missing), ""]
    return "\n".join(L)


# ── 반영 ───────────────────────────────────────────────────────────────────


class Writer(Db):
    """Db(읽기)에 쓰기(PATCH·POST·DELETE·RPC)를 더한 도우미."""

    def send(self, method: str, path: str, body=None, params: dict | None = None):
        url = self.base + path + ("?" + urllib.parse.urlencode(params) if params else "")
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        headers = {**self.headers, "Content-Type": "application/json", "Prefer": "return=representation"}
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=30) as res:  # noqa: S310
                text = res.read().decode("utf-8")
                return json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            raise RuntimeError(f"{method} {path}: {e.code} {e.read().decode('utf-8', 'replace')[:300]}") from None


def apply_plan(w: Writer, plan: Plan, my_staff_id: str, my_profile_id: str | None, today: str) -> list[str]:
    """
    비교표의 변경을 차례로 반영한다. 돌려주는 값: 실패 문장 목록 (비어 있으면 모두 성공).
    실패해도 멈추지 않고 나머지를 계속한다 (다시 실행하면 남은 것만 다시 시도된다).
    순서: 고객사 칸 → 계약 종료·재개 → 새 고객사(+정 담당 배정) → 시스템·담당자·계약
    """
    failed: list[str] = []
    table = {s.name: s.table for s in SHEETS}
    order = {"update": 0, "end": 1, "resume": 1, "insert": 2, "delete": 3}
    sheet_order = {s.name: i for i, s in enumerate(SHEETS)}
    for c in sorted(plan.changes, key=lambda c: (sheet_order[c.sheet], order[c.kind])):
        try:
            if c.kind == "update":
                body = dict(c.values)
                if c.sheet == CUSTOMERS.name and my_profile_id:
                    body["updated_by"] = my_profile_id
                got = w.send("PATCH", table[c.sheet], body, {"id": f"eq.{c.id}"})
                if not got:
                    raise RuntimeError("바뀐 행이 없습니다 (권한 또는 ID 확인)")
            elif c.kind == "end":
                w.send("POST", "rpc/end_customer_contract", {"p_id": c.id, "p_ended_on": c.values["ended_on"], "p_reason": c.values.get("ended_reason")})
            elif c.kind == "resume":
                w.send("POST", "rpc/resume_customer_contract", {"p_id": c.id})
            elif c.kind == "insert":
                body = dict(c.values)
                if c.sheet == CUSTOMERS.name:
                    body["status"] = "active"
                    if my_profile_id:
                        body["updated_by"] = my_profile_id
                got = w.send("POST", table[c.sheet], body)
                if c.sheet == CUSTOMERS.name:
                    # 새 고객사는 나를 정 담당으로 배정한다 (그래야 다음 내보내기에 나온다)
                    w.send("POST", "engineer_assignments", {"customer_id": got[0]["id"], "staff_id": my_staff_id, "role": "primary", "started_on": today})
            elif c.kind == "delete":
                got = w.send("DELETE", table[c.sheet], None, {"id": f"eq.{c.id}"})
                if not got:
                    raise RuntimeError("지워진 행이 없습니다")
        except Exception as e:  # noqa: BLE001 — 한 건 실패가 나머지를 막지 않게 문장으로 모은다
            failed.append(f"{c.sheet} {c.row}번째 줄 ({c.label}) {c.kind}: {e}")
    return failed


# ── 명령줄 ─────────────────────────────────────────────────────────────────


def sales_lookup(db: Db) -> dict[str, list[str]]:
    """영업 직원 이름 → id 목록 (재직·비활성 모두. 비활성 담당이 그대로 남아 있는 고객사가 있어서)."""
    out: dict[str, list[str]] = {}
    for s in db.get("staff", {"select": "id,name", "kind": "eq.sales"}):
        out.setdefault(s["name"], []).append(s["id"])
    return out


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="customers_apply.py", description="고쳐 쓴 고객사 현행화 엑셀을 DB 와 비교하고, --apply 면 반영합니다.")
    p.add_argument("xlsx", type=Path, help="고쳐 쓴 엑셀 파일")
    p.add_argument("--env", default=DEFAULT_ENV, help=f"DB 접속 정보 파일 (기본 {DEFAULT_ENV} = 운영, 노트북은 .env.development.local)")
    p.add_argument("--engineer", default=DEFAULT_ENGINEER, help=f"담당 엔지니어 이름 (기본 {DEFAULT_ENGINEER})")
    p.add_argument("--apply", action="store_true", help="비교표대로 반영한다 (없으면 비교표만)")
    p.add_argument("--force", action="store_true", help="충돌 행(엑셀을 만든 뒤 화면에서 바뀐 행)도 엑셀 값으로 덮어쓴다")
    p.add_argument("--out", type=Path, help="비교표 파일 (기본: C:\\work\\doc\\claude_code\\기술지원시스템\\현행화_비교표_<날짜시각>.md)")
    return p


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    if not args.xlsx.is_file():
        print(f"엑셀 파일이 없습니다: {args.xlsx}. 경로를 확인하세요.", file=sys.stderr)
        return 2
    env_path = Path(args.env)
    if not env_path.is_file():
        print(f"접속 정보 파일이 없습니다: {env_path}. 저장소 폴더에서 실행하거나 --env 로 경로를 주세요.", file=sys.stderr)
        return 2
    env = read_env(env_path)
    url, key = env.get("NEXT_PUBLIC_SUPABASE_URL"), env.get("SUPABASE_SECRET_KEY")
    if not url or not key or not key.isascii():
        print(f"{env_path} 의 NEXT_PUBLIC_SUPABASE_URL·SUPABASE_SECRET_KEY 를 확인하세요.", file=sys.stderr)
        return 2

    sheets, read_errors = read_workbook(args.xlsx)
    if read_errors:
        print("엑셀 구조 문제로 멈춥니다 (DB 는 건드리지 않았습니다):\n  " + "\n  ".join(read_errors), file=sys.stderr)
        return 1
    w = Writer(url, key)
    now = dt.datetime.now(KST)
    today = now.date().isoformat()
    try:
        data = fetch(w, args.engineer)
        me = w.get("staff", {"select": "id,profile_id", "name": f"eq.{args.engineer}", "kind": "eq.engineer"})[0]
        sales = sales_lookup(w)
    except (ValueError, OSError) as e:
        print(f"DB 를 읽지 못했습니다: {e}", file=sys.stderr)
        return 1

    plan = build_plan(sheets, data, sales, today, args.force)
    meta = {"엑셀": str(args.xlsx), "대상 DB": urllib.parse.urlparse(url).hostname or "", "담당 엔지니어": args.engineer, "비교 시각": f"{now:%Y-%m-%d %H:%M} (한국 시간)"}
    names = {**data["sales_names"], **{v[0]: k for k, v in sales.items() if len(v) == 1}}
    out = args.out or OUT_DIR / f"현행화_비교표_{now:%Y%m%d_%H%M}.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(review_markdown(plan, meta, names), encoding="utf-8")
    print(f"비교표: {out}")
    print(f"  반영할 변경 {len(plan.changes)}건, 오류 {len(plan.errors)}건, 충돌 {len(plan.conflicts)}건, 엑셀에서 빠진 행 {len(plan.missing)}건")
    for e in plan.errors[:10]:
        print(f"  오류: {e}")

    if not args.apply:
        print("비교만 했습니다. 비교표를 확인한 뒤 반영하려면 끝에 --apply 를 붙이세요.")
        return 1 if plan.errors else 0
    if plan.errors:
        print("오류가 있어 반영하지 않았습니다. 엑셀을 고친 뒤 다시 실행하세요.", file=sys.stderr)
        return 1
    if not plan.changes:
        print("반영할 변경이 없습니다.")
        return 0

    failed = apply_plan(w, plan, me["id"], me.get("profile_id"), today)
    # 다시 읽어 비교: 반영이 다 됐다면 남은 변경은 0 이어야 한다 (충돌로 뺀 것은 남는다)
    after = build_plan(sheets, fetch(w, args.engineer), sales, today, force=True)
    # 새 줄은 이제 "이미 같은 행이 있음" 오류로 잡히므로 남은 변경에 들어가지 않는다 (after.errors 는 보지 않는다)
    left = [c for c in after.changes if not any(c.label in x for x in plan.conflicts)]
    print(f"반영: 성공 {len(plan.changes) - len(failed)}건, 실패 {len(failed)}건")
    for f in failed:
        print(f"  실패: {f}", file=sys.stderr)
    print(f"다시 비교: 남은 변경 {len(left)}건" + (" — 모두 반영됐습니다." if not left else " — 같은 명령을 다시 실행하면 남은 것을 다시 시도합니다."))
    return 0 if not failed and not left else 1


if __name__ == "__main__":
    sys.exit(main())
