"""
Claude 작업일지(월별 Markdown)를 지식베이스 초안으로 바꾼다. DB에는 넣지 않는다.

  python scripts/import/worklog.py              변환해서 .import/ 에 결과 2개를 만든다
  python scripts/import/worklog.py --help       사용법
  python scripts/import/worklog.py --since 2026-11-29 --out .import/auto
                                                작업일이 그날 이후인 항목만 (매일 자동 등록이 쓰는 방식)

무엇을 하는가
  1. 작업일지 폴더의 YYYY-MM.md 를 읽어 항목(## 날짜 | 프로젝트 | 제목)을 하나씩 꺼낸다.
  2. 업무 지식이 아닌 항목(개인 작업, PC 정리 등)은 뺀다.
  3. 비밀번호·IP·메일 등을 가린다 (masking.py). 고객사 이름은 그대로 둔다.
  4. 결과를 두 파일로 쓴다.
       .import/worklog-kb.json    적재용 (kb-load.mjs 가 읽는 형식, 전부 초안)
       .import/worklog-검토.md     사람이 읽는 검토 파일 (요약 표 + 가린 내역 + 변환된 본문)

원본은 건드리지 않는다
  작업일지 파일은 읽기만 한다. 가린 값이 필요하면 각 글의 "원본" 표시를 보고 노트북에서 찾는다.

검토 후 넣고 빼기
  .import/worklog-선택.txt 를 만들어 한 줄에 하나씩 적으면 기본 판단을 뒤집을 수 있다.
      - 2026-10-21 | scp·vi 일괄치환 명령 안내     ← 빼기
      + 2026-10-21 | scp·vi 일괄치환 명령 안내     ← (기본 제외 항목을) 넣기
  날짜와 제목은 검토 파일 표에 있는 그대로 복사한다. 그런 다음 이 스크립트를 다시 실행한다.

적재 (검토가 끝난 뒤, 사용자가 실행)
  node --env-file=.env.local scripts/import/kb-load.mjs .import/worklog-kb.json           미리보기
  node --env-file=.env.local scripts/import/kb-load.mjs .import/worklog-kb.json --apply   적재
  같은 출처(source_note)는 다시 넣지 않으므로 여러 번 실행해도 중복되지 않는다.

실행 계정·전제
  - 작업일지가 있는 노트북에서 일반 사용자로 실행한다 (관리자 권한 필요 없음).
  - Python 3.10 이상, 표준 라이브러리만 사용.
  - 저장소 루트(package.json 이 있는 곳)에서 실행한다. 결과 폴더 .import/ 는 git 제외 대상이다.

시험: python -m unittest discover -s scripts/import/tests -v
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

# 같은 폴더의 masking.py 를 어디서 실행하든 찾을 수 있게 한다
sys.path.insert(0, str(Path(__file__).resolve().parent))
from masking import find_review_values, mask_text  # noqa: E402  (위의 경로 추가 뒤에 불러와야 한다)
from kb_structure import bullets_all, structure, tidy_question  # noqa: E402

# ── 설정 ──────────────────────────────────────────────────────────────────

DEFAULT_WORKLOG_DIR = Path(r"C:\work\doc\claude_code\작업일지")
DEFAULT_OUT_DIR = Path(".import")
DEFAULT_AUTHOR = "이충호"  # 작업일지 작성자. kb-load.mjs 가 이 이름의 사용자 계정을 작성자로 연결한다.

# DB의 kb_articles.category(분류=제품) 와 topic(주제) 이 허용하는 값.
# supabase/migrations/20261129000000_kb_taxonomy.sql 의 check 조건, src/lib/kb-fields.ts 와 같아야 한다.
KB_CATEGORIES = ("WebSphere", "Liberty", "IHS", "JENNIFER", "OS", "DB", "네트워크", "보안", "기타")
KB_TOPICS = ("설치·구성", "장애 해결", "성능·튜닝", "인증서·보안", "운영·점검", "이전·패치", "개념", "기타")

# 기본으로 빼는 프로젝트와 그 이유. 엔지니어가 참고할 업무 지식이 아닌 것들이다.
# 이 중 필요한 항목은 worklog-선택.txt 에 "+ 날짜 | 제목" 으로 적어 다시 넣을 수 있다.
EXCLUDED_PROJECTS = {
    "기타": "개인 작업·PC 설정",
    "도구": "Claude·PC 정리 등 작업 환경",
    "기술지원시스템": "이 시스템 자체의 개발 기록",
    "지식베이스": "이 시스템 자체의 개발 기록",
    "기술지원": "업무 관리 체계(지식 아님)",
    "local-ai": "개인 도구 개발 기록",
    "TechNote AI": "개인 도구 개발 기록",
    "CI/CD": "개인 학습 계획",
}

# 프로젝트 이름이 고객사인 경우 → 시스템에 등록된 고객사 이름.
# kb-load.mjs 는 이름이 같거나 한쪽이 다른 쪽을 포함할 때만 연결하므로, 줄임말은 여기서 풀어 준다.
# 여기에 없는 프로젝트(JENNIFER, Liberty, KMS 등)는 고객사 없이 들어간다.
#   - 국회기록원: 계약상 국회도서관 고객사에 포함돼 있다 (2026-11-30 사용자 확인) → 국회도서관으로 연결
#   - K2코리아: 영업이 제안 중인 곳으로 아직 고객사가 아니다 (2026-11-30 사용자 확인) → 연결하지 않는다
CUSTOMER_OF_PROJECT = {
    "국회도서관": "국회도서관",
    "국회기록원": "국회도서관",
    "한화손보": "한화손해보험",
    "한화생명": "한화생명",
}

# 분류(제품)를 정하는 낱말. 위에서부터 차례로 보고 처음 걸리는 분류를 쓴다.
# 순서에 뜻이 있다:
#   - 제니퍼 관련 글에도 "WAS"라는 말이 흔히 나오므로 JENNIFER 를 먼저 본다.
#   - Liberty 글에도 "IHS", "WAS" 가 흔히 나오므로 Liberty 를 IHS·WebSphere 보다 먼저 본다.
#   - IHS 는 WebSphere 보다 먼저 본다 ("WAS 앞단 IHS 인증서 교체" 같은 글이 IHS 로 가도록).
#   - 다른 회사 WAS(JEUS·JBoss·Tomcat)는 따로 분류가 없어 '기타'로 간다 (맨 아래 기본값).
CATEGORY_WORDS: list[tuple[str, tuple[str, ...]]] = [
    ("JENNIFER", ("jennifer", "제니퍼", "apm", "x-view", "xview")),
    ("Liberty", ("liberty", "리버티", "uniops", "hazelcast", "collective", "관리센터", "admin center", "lwas", "lweb", "lplug")),
    ("IHS", ("ihs", "http server", "plugin-cfg", "플러그인", "웹서버")),
    ("WebSphere", ("websphere", "웹스피어", "was", "dmgr", "wsadmin", "twas", "tweb")),
    ("DB", ("postgresql", "oracle", "db2", "tibero", "데이터소스", "datasource", "jdbc")),
    ("보안", ("인증서", "certificate", "ssl", "tls", "keystore", "취약점")),
    ("네트워크", ("방화벽", "포트", "telnet", "라우팅", "dns", "hosts")),
    ("OS", ("aix", "linux", "리눅스", "selinux", "ulimit", "systemd", "crontab")),
]

# 제품 칸에 넣을 이름. 분류와 같은 방식으로 처음 걸리는 것을 쓴다.
PRODUCT_WORDS: list[tuple[str, tuple[str, ...]]] = [
    ("JENNIFER", ("jennifer", "제니퍼")),
    ("UniOps for Liberty", ("uniops",)),
    ("Liberty", ("liberty", "리버티")),
    ("WebSphere", ("websphere", "웹스피어", "was nd", "was base")),
    ("IHS", ("ihs",)),
    ("JBoss", ("jboss",)),
    ("JEUS", ("jeus",)),
]

# 낱말로 분류·제품을 정하지 못했을 때 프로젝트 이름으로 정하는 기본값 (분류, 제품).
# 고객사별로 우리가 지원하는 제품이 정해져 있어서 가능한 추정이다. 틀린 것은 검토 때 화면에서 고친다.
PROJECT_DEFAULT: dict[str, tuple[str, str | None]] = {
    "한화손보": ("JENNIFER", "JENNIFER"),
    "한화생명": ("JENNIFER", "JENNIFER"),
    "K2코리아": ("JENNIFER", "JENNIFER"),
    "국회도서관": ("Liberty", None),  # 국회도서관 작업은 대부분 WAS ND → Liberty 이전
    "국회기록원": ("WebSphere", None),
    "KMS": ("WebSphere", "WebSphere"),
}

# 주제를 정하는 낱말. 분류와 같은 방식으로 위에서부터 처음 걸리는 것을 쓴다.
# 순서에 뜻이 있다: "인증서 교체 후 기동 실패" 는 장애이지만 찾는 사람은 '인증서'로 찾으므로 인증서를 먼저 본다.
# 아무것도 안 걸리면 '장애 해결' — 작업일지는 대부분 문제를 풀어 간 기록이기 때문이다.
# (supabase/migrations/20261129000000_kb_taxonomy.sql 의 짐작 규칙과 같은 낱말을 쓴다)
TOPIC_WORDS: list[tuple[str, tuple[str, ...]]] = [
    ("인증서·보안", ("인증서", "certificate", "ssl", "tls", "keystore", "kdb", "취약점", "보안")),
    ("이전·패치", ("마이그레이션", "이전", "전환", "업그레이드", "패치", "fix pack", "fixpack", "픽스팩")),
    ("성능·튜닝", ("성능", "튜닝", "oom", "outofmemory", "heap", "힙", "gc", "메모리", "지연", "느림", "hang", "스레드")),
    ("설치·구성", ("설치", "구성", "설정", "install", "이중화", "클러스터", "세션")),
    ("운영·점검", ("점검", "운영", "기동", "중지", "재기동", "로그", "백업", "모니터링", "스크립트")),
    ("개념", ("개념", "구조", "아키텍처", "이해", "기본")),
]
DEFAULT_TOPIC = "장애 해결"

# 항목 머리줄: "## 2026-11-05 | JENNIFER | 제목"
HEADING = re.compile(r"^##\s+(\d{4}-\d{2}-\d{2})\s*\|\s*([^|]*?)\s*\|\s*(.+?)\s*$")
# 항목 안의 줄: "- 질문: 내용"  (라벨에는 "추가(같은 날)" 처럼 괄호가 붙을 수 있다)
BULLET = re.compile(r"^-\s+([^:：]{1,20})[:：]\s*(.*)$")
# 월별 파일 이름: 2026-11.md
MONTH_FILE = re.compile(r"^\d{4}-\d{2}\.md$")


# ── 자료 구조 ─────────────────────────────────────────────────────────────


@dataclass
class Entry:
    """작업일지 항목 하나 (가리기 전의 원본 그대로)."""

    date: str  # 2026-11-05
    project: str  # JENNIFER
    title: str  # 작업 제목
    file: str  # 어느 파일에서 왔는지 (2026-11.md)
    question: str = ""  # - 질문:
    conclusion: str = ""  # - 결론:  (+ "- 추가(…):" 줄을 이어 붙임)
    outputs: str = ""  # - 산출물:
    keywords: list[str] = field(default_factory=list)  # - 키워드:
    session: str = ""  # - 세션:

    @property
    def key(self) -> str:
        """선택 파일과 검토 표에서 항목을 가리키는 이름."""
        return f"{self.date} | {self.title}"


# ── 읽기 ──────────────────────────────────────────────────────────────────


def parse_worklog(text: str, file: str = "") -> list[Entry]:
    """
    월별 작업일지 글 하나를 항목 목록으로 바꾼다.

    인자: text — 파일 내용, file — 파일 이름(출처 표시용)
    돌려주는 값: Entry 목록 (파일에 적힌 순서)

    형식이 조금 달라도 버리지 않는다: 모르는 라벨의 줄("- 추가(같은 날): …")은 결론 뒤에 붙이고,
    "- " 로 시작하지 않는 줄은 바로 앞 칸의 이어지는 내용으로 본다.
    """
    entries: list[Entry] = []
    cur: Entry | None = None
    last = ""  # 바로 앞 줄이 채운 칸 이름 (이어지는 줄을 붙일 곳)
    for line in text.splitlines():
        h = HEADING.match(line)
        if h:
            cur = Entry(date=h.group(1), project=h.group(2), title=h.group(3), file=file)
            entries.append(cur)
            last = ""
            continue
        if cur is None or not line.strip():
            continue  # 첫 항목 앞의 머리말, 빈 줄
        b = BULLET.match(line)
        if b:
            label, value = b.group(1).strip(), b.group(2).strip()
            if label == "질문":
                cur.question, last = value, "question"
            elif label == "결론":
                cur.conclusion, last = value, "conclusion"
            elif label == "산출물":
                cur.outputs, last = ("" if value in ("없음", "-") else value), "outputs"
            elif label == "키워드":
                cur.keywords, last = [k.strip() for k in value.split(",") if k.strip()], ""
            elif label == "세션":
                cur.session, last = value, ""
            else:
                # "추가(같은 날)" 같은 덧붙임 → 결론의 일부로 본다 (라벨도 남겨 맥락을 유지)
                cur.conclusion = f"{cur.conclusion}\n\n{label}: {value}".strip()
                last = "conclusion"
        elif last:
            setattr(cur, last, f"{getattr(cur, last)}\n{line.strip()}".strip())
    return entries


def read_worklog_dir(folder: Path) -> list[Entry]:
    """
    작업일지 폴더의 월별 파일을 모두 읽는다.

    인자: folder — 작업일지 폴더
    돌려주는 값: 날짜순 Entry 목록
    오류: 폴더가 없거나 월별 파일이 하나도 없으면 FileNotFoundError (메시지에 다음 할 일을 적는다)
    """
    if not folder.is_dir():
        raise FileNotFoundError(f"작업일지 폴더가 없습니다: {folder}\n  --worklog 로 폴더 위치를 알려 주세요.")
    files = sorted(f for f in folder.iterdir() if MONTH_FILE.match(f.name))
    if not files:
        raise FileNotFoundError(f"월별 파일(YYYY-MM.md)이 없습니다: {folder}\n  폴더 위치가 맞는지 확인해 주세요.")
    entries: list[Entry] = []
    for f in files:
        entries += parse_worklog(f.read_text(encoding="utf-8"), f.name)
    return entries


def read_selection(path: Path) -> tuple[set[str], set[str], list[str]]:
    """
    선택 파일(worklog-선택.txt)을 읽는다.

    인자: path — 선택 파일 경로 (없어도 된다)
    돌려주는 값: (넣을 항목 이름 모음, 뺄 항목 이름 모음, 형식이 틀린 줄 목록)
    줄 형식: "+ 날짜 | 제목" 또는 "- 날짜 | 제목". '#' 으로 시작하는 줄과 빈 줄은 무시한다.
    """
    include: set[str] = set()
    exclude: set[str] = set()
    bad: list[str] = []
    if not path.is_file():
        return include, exclude, bad
    # utf-8-sig: 메모장이 파일 맨 앞에 붙이는 표시(BOM)가 있어도 첫 줄을 제대로 읽기 위함
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        m = re.match(r"^([+-])\s*(\d{4}-\d{2}-\d{2})\s*\|\s*(.+)$", line)
        if not m:
            bad.append(raw)
            continue
        (include if m.group(1) == "+" else exclude).add(f"{m.group(2)} | {m.group(3).strip()}")
    return include, exclude, bad


# ── 판단 ──────────────────────────────────────────────────────────────────


def _haystack(e: Entry) -> str:
    """분류·제품을 정할 때 살펴볼 글 (프로젝트 + 제목 + 키워드, 소문자)."""
    return " ".join([e.project, e.title, *e.keywords]).lower()


def _first_match(text: str, table: list[tuple[str, tuple[str, ...]]]) -> str | None:
    """표를 위에서부터 보고, 낱말이 하나라도 들어 있는 첫 이름을 돌려준다. 없으면 None."""
    for name, words in table:
        if any(w in text for w in words):
            return name
    return None


def topic_for(e: Entry) -> str:
    """항목의 주제(설치·구성/장애 해결/…)를 정한다. 제목·키워드의 낱말로 보고, 안 걸리면 '장애 해결'."""
    # 프로젝트 이름은 보지 않는다: "국가전략포털 이중화" 같은 프로젝트 이름 때문에 모든 글이 한 주제로 쏠리는 것을 막는다.
    # "에이전트" 안에 "이전" 이라는 글자가 들어 있어 제니퍼 에이전트 글이 모두 '이전·패치'로 가는 문제가 있었다.
    # 낱말을 찾기 전에 "에이전트" 를 영문으로 바꿔 둔다.
    text = " ".join([e.title, *e.keywords]).lower().replace("에이전트", "agent")
    return _first_match(text, TOPIC_WORDS) or DEFAULT_TOPIC


def category_for(e: Entry) -> str:
    """항목의 분류(WebSphere/Liberty/JENNIFER/…)를 정한다. 낱말 → 프로젝트 기본값 → '기타' 순서로 본다."""
    return _first_match(_haystack(e), CATEGORY_WORDS) or PROJECT_DEFAULT.get(e.project, ("기타", None))[0]


def product_for(e: Entry) -> str | None:
    """항목의 제품 이름을 정한다. 낱말 → 프로젝트 기본값 순서로 보고, 알 수 없으면 None (제품 칸을 비워 둔다)."""
    return _first_match(_haystack(e), PRODUCT_WORDS) or PROJECT_DEFAULT.get(e.project, ("기타", None))[1]


def exclusion_reason(e: Entry, include: set[str], exclude: set[str]) -> str | None:
    """
    이 항목을 빼야 하면 이유를, 넣어야 하면 None 을 돌려준다.

    우선순위: 선택 파일의 '-' > 선택 파일의 '+' > 기본 제외 프로젝트 > 내용 없음
    """
    if e.key in exclude:
        return "선택 파일에서 제외"
    if e.key in include:
        return None
    if e.project in EXCLUDED_PROJECTS:
        return EXCLUDED_PROJECTS[e.project]
    if not e.question and not e.conclusion:
        return "질문·결론이 비어 있음"
    return None


# ── 바꾸기 ────────────────────────────────────────────────────────────────


def to_item(e: Entry, author: str | None = DEFAULT_AUTHOR) -> dict:
    """
    항목 하나를 지식베이스 글(kb-load.mjs 가 읽는 형식)로 바꾼다.

    인자: e — 작업일지 항목, author — 작성자 이름(없으면 None)
    돌려주는 값: dict. DB 칸과 1:1 인 값 외에 검토용 값(masked, review, key, project)이 들어 있다.
             kb-load.mjs 는 검토용 값을 무시한다.

    칸 대응 (2026-12-04 개편 — 한 문단을 통째로 넣으면 읽히지 않아서 kb_structure 로 나눈다):
      질문 → 증상(symptom, 길면 글머리표)
      결론 → 원인 문장은 원인(cause), 나머지는 해결 방법(solution, 글머리표·긴 글은 소제목 묶음)
      결론의 시험·검증 문장, "미해결:" 항목, 원본·산출물 → 추가 설명(content)의 소제목 아래
      키워드 → 태그. 원인 문장이 없으면 원인 칸은 비워 두고 검토 때 채운다.
    모든 글은 초안(draft)으로 만든다. 사람이 다듬은 뒤 화면에서 게시한다.
    """
    q = mask_text(e.question)
    c = mask_text(e.conclusion)
    o = mask_text(e.outputs)
    t = mask_text(e.title)
    tags = [mask_text(k).text for k in e.keywords]
    if "미해결" in e.conclusion and "미해결" not in tags:
        tags.append("미해결")  # 결론이 안 난 사례는 태그로 표시해 나중에 찾기 쉽게 한다

    st = structure(c.text)
    content_parts: list[str] = []
    if st.verify:
        content_parts.append("### 시험·검증\n\n" + bullets_all(st.verify))
    if st.todo:
        content_parts.append("### 남은 일\n\n" + bullets_all(st.todo))
    source = [f"Claude 작업일지 {e.file} › {e.date} {t.text}"]
    if o.text:
        source.append(f"산출물(작성자 노트북에 있음): {o.text}")
    content_parts.append("### 원본\n\n" + bullets_all(source))

    return {
        # ── DB에 들어가는 값 ──
        "source_note": f"작업일지 {e.date} {e.title}",  # 중복 적재를 막는 열쇠 (가리지 않은 제목 그대로)
        "kind": "case",
        "status": "draft",
        "title": t.text,
        "category": category_for(e),
        "topic": topic_for(e),
        "product": product_for(e),
        "environment": None,
        "tags": tags[:20],  # 화면의 태그 입력 제한(20개)에 맞춘다
        "symptom": tidy_question(q.text) or None,
        "cause": st.cause or None,
        "solution": st.solution or None,
        "content": "\n\n".join(content_parts),
        "author_name": author,
        "customer_name": CUSTOMER_OF_PROJECT.get(e.project),
        # ── 검토용 값 ──
        "key": e.key,
        "project": e.project,
        "masked": _merge(q.masked, c.masked, o.masked, t.masked),
        # 칸마다 따로 찾으면 같은 호스트명이 여러 번 나오므로, 가린 글을 합쳐서 한 번에 찾는다
        "review": find_review_values("\n".join(x.text or "" for x in (t, q, c, o))),
    }


def _merge(*lists: list[str]) -> list[str]:
    """여러 목록을 순서를 지키며 합치고 같은 말은 한 번만 남긴다."""
    out: list[str] = []
    for items in lists:
        for x in items:
            if x not in out:
                out.append(x)
    return out


def convert(entries: list[Entry], include: set[str], exclude: set[str], author: str | None = DEFAULT_AUTHOR,
            since: str | None = None):
    """
    항목 전체를 "넣을 글"과 "뺀 항목"으로 나눈다.

    인자: since — 'YYYY-MM-DD'. 주면 작업일이 그날보다 앞선 항목은 뺀다 (None 이면 전부 본다).
    돌려주는 값: (글 목록, [(항목, 뺀 이유), …])
    같은 날짜·제목이 두 번 나오면 뒤의 것을 뺀다 (source_note 가 같아 어차피 한 번만 적재되므로 미리 알린다).
    """
    items: list[dict] = []
    skipped: list[tuple[Entry, str]] = []
    seen: set[str] = set()
    for e in entries:
        # 날짜가 'YYYY-MM-DD' 로 같은 모양이라 글자 비교가 곧 날짜 비교다
        if since and e.date < since:
            skipped.append((e, f"{since} 이전 항목"))
            continue
        reason = exclusion_reason(e, include, exclude)
        if reason is None and e.key in seen:
            reason = "같은 날짜·제목이 앞에 있음"
        if reason:
            skipped.append((e, reason))
            continue
        seen.add(e.key)
        items.append(to_item(e, author))
    return items, skipped


# ── 쓰기 ──────────────────────────────────────────────────────────────────


def _cell(s: str | None) -> str:
    """Markdown 표 칸에 넣을 수 있게 줄바꿈과 세로줄을 바꾼다."""
    return (s or "").replace("\n", " ").replace("|", "／")


def review_markdown(items: list[dict], skipped: list[tuple[Entry, str]], unknown_selection: list[str], bad_lines: list[str]) -> str:
    """
    사람이 읽는 검토 파일 내용을 만든다.

    구성: 요약 → 확인이 필요한 글 → 전체 표 → 뺀 항목 → 변환된 본문 전체
    """
    by_cat: dict[str, int] = {}
    for i in items:
        by_cat[i["category"]] = by_cat.get(i["category"], 0) + 1
    by_topic: dict[str, int] = {}
    for i in items:
        by_topic[i["topic"]] = by_topic.get(i["topic"], 0) + 1
    need = [i for i in items if i["review"]]
    hidden = [i for i in items if i["masked"]]

    L: list[str] = [
        "# 작업일지 → 지식베이스 변환 검토",
        "",
        "이 파일은 검토용입니다. 아직 시스템에는 아무것도 들어가지 않았습니다.",
        "",
        "## 1. 요약",
        "",
        f"- 지식베이스 초안으로 만들 글: **{len(items)}건** (전부 초안, 종류는 '문제 해결 사례')",
        f"- 뺀 항목: {len(skipped)}건 (4절 참고)",
        f"- 가린 정보가 있는 글: {len(hidden)}건",
        f"- 사람이 확인해야 할 값이 있는 글: {len(need)}건 (2절 참고)",
        "- 분류(제품)별: " + ", ".join(f"{c} {by_cat[c]}" for c in KB_CATEGORIES if c in by_cat),
        "- 주제별: " + ", ".join(f"{t} {by_topic[t]}" for t in KB_TOPICS if t in by_topic),
        "- 분류·주제는 낱말로 짐작한 값입니다. 틀린 것은 적재한 뒤 화면의 '수정'에서 고칩니다.",
        "",
        "넣고 빼기를 바꾸려면 `.import/worklog-선택.txt` 에 아래처럼 적고 스크립트를 다시 실행합니다.",
        "",
        "```",
        "- 2026-10-21 | 제목     (빼기)",
        "+ 2026-10-21 | 제목     (넣기)",
        "```",
        "",
    ]
    if bad_lines or unknown_selection:
        L += ["### 선택 파일 경고", ""]
        L += [f"- 형식이 틀려 무시한 줄: `{b}`" for b in bad_lines]
        L += [f"- 작업일지에 없는 항목(날짜·제목 확인): `{u}`" for u in unknown_selection]
        L.append("")

    L += [
        "## 2. 확인이 필요한 글",
        "",
        "가리지 않고 남겨 둔 호스트명입니다 (사례를 이해하는 데 필요해 그대로 둡니다). 공인 IP로 보이는 값은 이미 `<IP>` 로 가렸습니다.",
        "",
    ]
    if need:
        L += ["| 날짜·제목 | 확인할 값 |", "|---|---|"]
        L += [f"| {_cell(i['key'])} | {_cell('; '.join(i['review']))} |" for i in need]
    else:
        L.append("없음")
    L += [
        "",
        "## 3. 전체 표",
        "",
        "| 날짜·제목 | 분류 | 주제 | 제품 | 고객사 | 가린 정보 |",
        "|---|---|---|---|---|---|",
    ]
    L += [
        f"| {_cell(i['key'])} | {i['category']} | {i['topic']} | {i['product'] or ''} | {i['customer_name'] or ''} | {_cell(', '.join(i['masked']))} |"
        for i in items
    ]
    L += ["", "## 4. 뺀 항목", "", "| 날짜·제목 | 프로젝트 | 뺀 이유 |", "|---|---|---|"]
    L += [f"| {_cell(e.key)} | {e.project} | {reason} |" for e, reason in skipped]
    L += ["", "## 5. 변환된 본문 (시스템에 들어갈 내용 그대로)", ""]
    for n, i in enumerate(items, 1):
        L += [
            f"### {n}. {i['title']}",
            "",
            f"- 분류: {i['category']} / 주제: {i['topic']} / 제품: {i['product'] or '(없음)'} / 고객사: {i['customer_name'] or '(없음)'}",
            f"- 태그: {', '.join(i['tags'])}",
            f"- 가린 정보: {', '.join(i['masked']) or '없음'}",
            f"- 확인 필요: {'; '.join(i['review']) or '없음'}",
            "",
            f"**증상**: {i['symptom'] or '(비어 있음)'}",
            "",
            f"**해결 방법**: {i['solution'] or '(비어 있음)'}",
            "",
            f"**본문**: {i['content']}",
            "",
        ]
    return "\n".join(L) + "\n"


def write_outputs(out_dir: Path, items: list[dict], review_text: str) -> tuple[Path, Path]:
    """
    결과 파일 2개를 쓴다.

    돌려주는 값: (JSON 경로, 검토 파일 경로)
    쓴 뒤에 다시 읽어 건수가 같은지 확인한다 (디스크가 가득 차 잘린 파일을 적재하는 일을 막기 위함).
    """
    out_dir.mkdir(parents=True, exist_ok=True)
    json_path = out_dir / "worklog-kb.json"
    review_path = out_dir / "worklog-검토.md"
    json_path.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    review_path.write_text(review_text, encoding="utf-8")
    written = json.loads(json_path.read_text(encoding="utf-8"))
    if len(written) != len(items):
        raise OSError(f"결과 파일이 온전히 쓰이지 않았습니다: {json_path}\n  디스크 공간을 확인한 뒤 다시 실행해 주세요.")
    return json_path, review_path


# ── 실행 ──────────────────────────────────────────────────────────────────


def build_parser() -> argparse.ArgumentParser:
    """명령줄 옵션을 정의한다 (--help 에 나오는 설명도 여기서 만든다)."""
    p = argparse.ArgumentParser(
        prog="python scripts/import/worklog.py",
        description="Claude 작업일지를 지식베이스 초안(JSON)과 검토 파일(Markdown)로 바꿉니다. DB에는 넣지 않습니다.",
        epilog="검토가 끝나면: node --env-file=.env.local scripts/import/kb-load.mjs .import/worklog-kb.json",
        add_help=False,
    )
    p.add_argument("-h", "--help", action="help", help="이 사용법을 보여 주고 끝냅니다.")
    p.add_argument("--worklog", type=Path, default=DEFAULT_WORKLOG_DIR, metavar="폴더",
                   help=f"작업일지 폴더 (기본값: {DEFAULT_WORKLOG_DIR})")
    p.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, metavar="폴더",
                   help=f"결과를 쓸 폴더 (기본값: {DEFAULT_OUT_DIR})")
    p.add_argument("--select", type=Path, default=None, metavar="파일",
                   help="넣고 뺄 항목을 적은 파일 (기본값: <결과 폴더>/worklog-선택.txt, 없어도 됩니다)")
    p.add_argument("--author", default=DEFAULT_AUTHOR, metavar="이름",
                   help=f"글 작성자로 연결할 사용자 이름 (기본값: {DEFAULT_AUTHOR})")
    p.add_argument("--since", type=parse_since, default=None, metavar="YYYY-MM-DD",
                   help="작업일이 이 날짜 이후(그날 포함)인 항목만 바꿉니다. 매일 자동 등록이 이미 넣은 옛 글을 다시 보지 않게 쓰입니다.")
    return p


def parse_since(value: str) -> str:
    """
    --since 값을 검사한다. 올바른 달력 날짜(YYYY-MM-DD)면 그대로 돌려주고, 아니면 argparse 오류로 알린다.
    (2026-13-01 처럼 모양만 맞는 값도 거른다: 글자 비교로 거르기 때문에 틀린 날짜는 엉뚱한 결과를 낸다)
    """
    import datetime

    try:
        datetime.date.fromisoformat(value)
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError
    except ValueError:
        raise argparse.ArgumentTypeError(f"날짜 형식이 틀렸습니다: {value} (예: 2026-11-29)") from None
    return value


def main(argv: list[str] | None = None) -> int:
    """
    명령줄에서 실행되는 본체.

    돌려주는 값: 종료 코드 (0 정상, 1 입력 문제 — 메시지에 다음 할 일을 적는다)
    """
    # Windows 콘솔 기본 인코딩(cp949)에서도 한글·기호가 깨지지 않게 출력은 UTF-8 로 고정한다
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    args = build_parser().parse_args(argv)
    select_path = args.select or (args.out / "worklog-선택.txt")
    if args.select and not args.select.is_file():
        print(f"오류: 선택 파일이 없습니다: {args.select}\n  경로를 확인하거나 --select 를 빼고 실행해 주세요.", file=sys.stderr)
        return 1
    try:
        entries = read_worklog_dir(args.worklog)
    except FileNotFoundError as err:
        print(f"오류: {err}", file=sys.stderr)
        return 1

    include, exclude, bad = read_selection(select_path)
    items, skipped = convert(entries, include, exclude, args.author or None, args.since)
    known = {e.key for e in entries}
    unknown = sorted((include | exclude) - known)
    json_path, review_path = write_outputs(args.out, items, review_markdown(items, skipped, unknown, bad))

    print(f"작업일지 {len(entries)}건을 읽었습니다.")
    print(f"  지식베이스 초안으로 변환: {len(items)}건")
    print(f"  뺀 항목: {len(skipped)}건")
    print(f"  가린 정보가 있는 글: {sum(1 for i in items if i['masked'])}건")
    print(f"  확인이 필요한 글: {sum(1 for i in items if i['review'])}건")
    for line in bad:
        print(f"  경고: 선택 파일에서 형식이 틀린 줄을 무시했습니다: {line}")
    for key in unknown:
        print(f"  경고: 선택 파일의 항목이 작업일지에 없습니다(날짜·제목 확인): {key}")
    print(f"검토 파일: {review_path}")
    print(f"적재용 파일: {json_path}")
    print("다음 할 일: 검토 파일을 읽고, 이상이 없으면 kb-load.mjs 로 미리보기를 실행합니다. (DB에는 아직 아무것도 넣지 않았습니다)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
