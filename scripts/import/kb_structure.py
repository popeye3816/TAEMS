"""
작업일지의 긴 문단을 지식베이스에서 읽기 쉬운 모양(마크다운)으로 나눈다. worklog.py 가 쓴다.

왜 필요한가
  작업일지의 "결론"은 하루 작업을 한 문단에 몰아 쓴 것이라, 그대로 해결 방법 칸에 넣으면
  원인·조치·시험 결과·남은 일이 한 덩어리가 되어 읽히지 않는다 (2026-12-04 사용자 지적).

무엇을 하는가 (사람이 다시 쓰는 것이 아니라 규칙으로 나눈다 — 매일 자동 등록에서도 똑같이 돌아야 하므로)
  1. 문장 단위로 나눈다. 괄호 안의 마침표, 버전 번호(9.0.5.12)의 점은 자르지 않는다.
  2. 문장마다 종류를 정한다.
       원인   "원인은 …", "… 이 원인", "원인 분석: …"          → 원인 칸
       검증   "시험 87건 통과", "… 미검증"                    → 추가 설명의 '시험·검증'
       남은 일 "미해결: a, b"                               → 추가 설명의 '남은 일' (항목마다 한 줄)
       그 밖   조치·결과                                    → 해결 방법 (글머리표)
  3. "추가(같은 날):", "11/30 개편:" 같은 앞머리는 굵게 보여 어디서 일이 이어졌는지 드러낸다.

순수 함수만 있다 (파일·DB 를 건드리지 않음). 시험: scripts/import/tests/test_kb_structure.py
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# 한 줄(글머리표) 앞머리로 볼 이름의 최대 길이. "11/30 개편", "추가(같은 날)" 정도가 들어가고,
# "명령 묶음은 PC 가짜 로그로만 확인" 같은 문장 앞부분은 들어가지 않게 짧게 둔다.
LABEL_MAX = 14

# 원인 문장을 알아보는 규칙. 앞쪽에 나와야 원인 문장으로 본다 ("원인을 찾아 달라" 같은 질문 문장 오인 방지).
CAUSE_PATTERNS = [
    re.compile(r"^(근본\s*)?원인(은|:|：|\s*(확정|판단|분석|추정)|이\s)"),  # 원인은 …, 원인: …, 원인 분석: …
    re.compile(r"^.{0,40}\s원인\s*(분석|확정)\s*[:：]"),  # PKIX 원인 분석: …
    re.compile(r"(이|가)\s*원인(이었|임|이다|으로 보임|으로 확인|으로 추정)?$"),  # … 것이 원인
    re.compile(r"(이|가)\s*원인(이었|임|이다)?[,(]"),
    re.compile(r"원인\s*(방향\s*)?확정"),
    re.compile(r"^.{0,60}원인은\s"),  # 즉 원인은 …, 버튼 비활성 원인은 …, 확정 원인은 …
    re.compile(r"(이|가)\s*원인(으로|이어서|이며|이었고|이라)"),  # … 누락이 원인으로 … 실행해 해결
    re.compile(r"(이|가)\s*원인\s*(추정|으로 추정)"),
]
# 원인 낱말이 있어도 원인을 밝힌 문장이 아닌 것 ("원인 미확정", "원인 아님", "원인 후보에서 제외")
NOT_CAUSE = re.compile(r"원인\s*(은\s*)?(미확정|미조사|미확인|불명|아님|이 아님|후보)|원인을\s|원인이던|원인과\s")
# 시험·검증 문장. "시험"으로 시작하거나 "N건 통과", "미검증" 이 들어 있으면 검증으로 본다.
VERIFY_PATTERNS = [
    re.compile(r"^(단위|통합|사용자|화면|재)?\s*시험\s*[:：(]?"),
    re.compile(r"시험[^.]{0,60}\d+\s*(건|항목)[^.]{0,20}(통과|실패)"),
    re.compile(r"미검증"),
]
# 해결 방법이 이 문장 수보다 길면 "추가 작업·날짜"가 시작되는 곳에서 소제목으로 묶는다.
# 짧은 글까지 묶으면 소제목 하나에 한 줄씩 붙어 오히려 어수선하다.
GROUP_MIN = 8
# 묶음을 시작하는 앞머리: "추가", "추가(같은 날)", "이어서", "11/30 개편", "12/03" 처럼 날짜로 시작
GROUP_START = re.compile(r"^(추가|이어서|후속|\d{1,2}/\d{1,2})")

# 남은 일. "미해결: …" 처럼 앞머리로 쓴 것만 (문장 가운데의 '미해결'은 해결 방법에 둔다)
TODO_PATTERN = re.compile(r"^(미해결|남은\s*일|다음\s*할\s*일)\s*[:：]\s*")


@dataclass
class Structured:
    """나눈 결과. 각 값은 마크다운 글 (없으면 빈 글)."""

    cause: str = ""
    solution: str = ""
    verify: list[str] = field(default_factory=list)
    todo: list[str] = field(default_factory=list)


def split_top(text: str, seps: tuple[str, ...], nested: bool = True) -> list[str]:
    """
    괄호·따옴표·백틱 밖에 있는 구분자에서만 나눈다.

    인자: text — 나눌 글, seps — 구분자들 (예: (", ",)),
          nested — False 면 괄호·따옴표를 따지지 않고 나눈다 (짝이 안 맞을 때의 대비책, 아래 참고)
    돌려주는 값: 앞뒤 공백을 지운 조각 목록 (빈 조각은 뺀다)
    예: "a(b, c), d" → ["a(b, c)", "d"]

    괄호나 따옴표가 짝이 안 맞으면(예: "(1 확인, 2 적용") 그 뒤를 전부 '괄호 안'으로 보게 되어 하나도 안 나뉜다.
    그래서 끝까지 짝이 안 맞으면 nested=False 로 다시 나눈다.
    """
    out: list[str] = []
    depth = 0  # 괄호 깊이
    quote = ""  # 지금 열려 있는 따옴표·백틱
    start = i = 0
    while i < len(text):
        ch = text[i]
        if nested:
            if quote:
                if ch == quote:
                    quote = ""
                i += 1
                continue
            if ch in "`\"":
                quote = ch
                i += 1
                continue
            if ch in "([{（":
                depth += 1
                i += 1
                continue
            if ch in ")]}）":
                depth = max(0, depth - 1)  # 짝 없는 닫는 괄호("1) 설치")는 무시
                i += 1
                continue
        if depth == 0:
            sep = next((x for x in seps if text.startswith(x, i)), None)
            if sep:
                out.append(text[start:i])
                i += len(sep)
                start = i
                continue
        i += 1
    if nested and (depth > 0 or quote):
        return split_top(text, seps, nested=False)
    out.append(text[start:])
    return [p.strip() for p in out if p.strip()]


def split_sentences(text: str) -> list[str]:
    """
    문단을 문장으로 나눈다.

    자르는 곳: 괄호·따옴표 밖의 "마침표 + 공백(또는 줄바꿈)" — 단, 마침표 앞이 숫자면 자르지 않는다
             (버전 "8.5.5.11 에서", 목록 "1. 설치" 보호). 줄바꿈도 문장 경계로 본다.
    돌려주는 값: 끝의 마침표를 뗀 문장 목록
    """
    sentences: list[str] = []
    for line in text.splitlines():
        if not line.strip():
            continue
        # 마침표 뒤에 공백이 오는 자리를 표시해 두고 split_top 으로 괄호 밖에서만 자른다
        marked = re.sub(r"(?<=[^\d\s])\.\s+", ".\u0000", line)
        for s in split_top(marked, ("\u0000",)):
            s = s.replace("\u0000", " ").strip()
            if s.endswith(".") and not re.search(r"\d\.$", s):
                s = s[:-1].rstrip()
            if s:
                sentences.append(s)
    return sentences


def kind_of(sentence: str) -> str:
    """문장 종류: 'cause' | 'verify' | 'todo' | 'solution'. 위의 규칙을 위에서부터 본다."""
    if TODO_PATTERN.match(sentence):
        return "todo"
    if not NOT_CAUSE.search(sentence) and any(p.search(sentence) for p in CAUSE_PATTERNS):
        return "cause"
    if any(p.search(sentence) for p in VERIFY_PATTERNS):
        return "verify"
    return "solution"


def bold_label(sentence: str) -> str:
    """
    "추가(같은 날): 내용" 처럼 짧은 앞머리가 있으면 "**추가(같은 날)**: 내용" 으로 바꾼다.
    앞머리가 길거나(문장 일부) 시각·주소(11:20, C:\\, https:)이면 그대로 둔다.
    """
    m = re.match(r"^([^:：`]{1,%d})[:：]\s+(.+)$" % LABEL_MAX, sentence)
    if not m:
        return sentence
    label = m.group(1).strip()
    # 시각(09:48)·드라이브(C:)·주소(https:)는 앞머리가 아니다
    if re.search(r"\d$", label) or re.fullmatch(r"[A-Za-z]", label) or label.lower() in ("http", "https"):
        return sentence
    return f"**{label}**: {m.group(2)}"


# 이 길이보다 긴 문장이 "머리말: a, b, c" 꼴이면 a·b·c 를 하위 글머리표로 펼친다
EXPLODE_MIN = 200


def explode(line: str) -> str:
    """
    긴 나열 문장을 하위 글머리표로 펼친다.

    예: "실제 WAS 로 설치해 확인: A 바뀜, B 결과, C 실패" (200자 넘을 때)
        → "실제 WAS 로 설치해 확인:\\n  - A 바뀜\\n  - B 결과\\n  - C 실패"
    조건: 괄호 밖 첫 ": " 앞(머리말)이 160자 이하이고, 뒤를 괄호 밖 ", " 로 나눈 조각이 3개 이상일 때만.
    그 밖에는 그대로 돌려준다 (억지로 나누면 문장이 끊겨 오히려 읽기 어렵다).
    """
    if len(line) < EXPLODE_MIN:
        return line
    parts = split_top(line, (": ", "： "))
    if len(parts) < 2 or len(parts[0]) > 160:
        return line
    items = split_top(": ".join(parts[1:]), (", ",))
    if len(items) < 3:
        return line
    return parts[0] + ":\n" + "\n".join(f"  - {x}" for x in items)


def bullets(lines: list[str]) -> str:
    """문장 목록을 마크다운 글머리표로. 한 문장뿐이면 글머리표 없이 그대로 (짧은 글이 오히려 어수선해지지 않게)."""
    if not lines:
        return ""
    if len(lines) == 1:
        return explode(lines[0])
    return "\n".join(f"- {explode(line)}" for line in lines)


def bullets_all(lines: list[str]) -> str:
    """한 줄이어도 글머리표로 (소제목 아래 목록처럼 모양을 맞춰야 할 때). 긴 나열은 하위 글머리표로 펼친다."""
    return "\n".join(f"- {explode(line)}" for line in lines)


def grouped(lines: list[str]) -> str:
    """
    긴 해결 방법을 소제목으로 묶는다.

    인자: lines — bold_label 을 거친 문장들
    돌려주는 값: 마크다운. 첫 묶음은 소제목 없이, 그 뒤 묶음은 "**소제목**" 줄 아래 글머리표.
    소제목: 앞머리가 있으면 그 앞머리("**11/30 개편**: …" → 11/30 개편),
           날짜로 시작하는 문장이면 그 날짜("12/03 덤프 분석 …" → 12/03, 문장은 날짜를 뺀 나머지).
    """
    if len(lines) <= GROUP_MIN:
        return bullets(lines)
    groups: list[tuple[str, list[str]]] = [("", [])]
    for line in lines:
        m = re.match(r"^\*\*(.+?)\*\*: (.+)$", line)
        label, body = (m.group(1), m.group(2)) if m else ("", line)
        if label and GROUP_START.match(label):
            groups.append((label, [body]))
            continue
        d = re.match(r"^(\d{1,2}/\d{1,2})\s+(.+)$", line)
        if d:
            groups.append((d.group(1), [d.group(2)]))
            continue
        groups[-1][1].append(line)
    parts: list[str] = []
    for title, items in groups:
        if not items:
            continue
        body = bullets_all(items)
        parts.append(f"**{title}**\n\n{body}" if title else body)
    return "\n\n".join(parts)


def structure(conclusion: str) -> Structured:
    """
    작업일지 '결론'을 원인·해결·검증·남은 일로 나눈다.

    인자: conclusion — 가리기(masking) 가 끝난 결론 글. 문단은 빈 줄로 나뉘어 있을 수 있다
          ("추가(같은 날): …" 줄은 worklog.parse_worklog 가 빈 줄을 두고 붙여 둔다).
    돌려주는 값: Structured
    """
    out = Structured()
    cause: list[str] = []
    solution: list[str] = []
    for sentence in split_sentences(conclusion or ""):
        kind = kind_of(sentence)
        if kind == "todo":
            rest = TODO_PATTERN.sub("", sentence)
            out.todo += split_top(rest, (", ", "; ", "，"))
        elif kind == "cause":
            # "원인은 …" 의 앞말은 칸 이름(원인)과 겹치므로 뗀다
            cause.append(re.sub(r"^(근본\s*)?원인(은|:|：)\s*", "", sentence))
        elif kind == "verify":
            out.verify.append(bold_label(sentence))
        else:
            solution.append(bold_label(sentence))
    out.cause = bullets(cause)
    out.solution = grouped(solution)
    return out


def tidy_question(question: str) -> str:
    """증상(질문) 칸: 짧으면 그대로, 문장이 여러 개이고 길면 글머리표로 나눈다."""
    sentences = split_sentences(question or "")
    if len(sentences) <= 1 or len(question) < 150:
        return (question or "").strip()
    return bullets([bold_label(s) for s in sentences])
