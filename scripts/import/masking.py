"""
지식베이스로 가져오는 글에서 민감정보를 가리는 공용 모듈.

무엇을 하는가
  - 글 본문에서 "모든 엔지니어가 보면 안 되는 값"을 찾아 가린다.
  - 가리지는 않지만 사람이 한 번 봐야 하는 값(호스트명)을 따로 알려 준다.
  - 공인 IP로 보이는 값도 가린다 (2026-11-29 결정). 버전 번호(5.5.3.16)는 가리지 않는다.

왜 필요한가
  - 지식베이스 글은 로그인한 모든 엔지니어가 본다. 반면 접속정보(IP·계정·비밀번호)는
    고객사 화면의 암호화 필드에서 "담당 엔지니어만" 보도록 설계돼 있다.
    본문에 그 값이 평문으로 들어가면 이 제한이 뚫리므로 가져올 때 가린다.
  - 고객사 이름·제품·버전·증상·원인·조치는 가리지 않는다 (엔지니어가 봐야 하는 내용).

사용법 (다른 스크립트에서)
  from masking import mask_text
  result = mask_text("접속 192.168.0.10, password=abcd")
  result.text      -> "접속 <IP>, password=****"
  result.masked    -> ["사설 IP 1개", "비밀번호 값 1개"]
  result.review    -> []            # 가리지 않았지만 확인이 필요한 값

한계 (규칙으로 찾기 때문에 놓칠 수 있는 것)
  - 문장으로 풀어 쓴 비밀번호 ("비밀번호는 회사이름 뒤에 1234")
  - 규칙에 없는 형식의 호스트명·계정명
  → 그래서 결과는 항상 검토 파일로 먼저 만들고, 사람이 본 뒤에 적재한다.

전제: Python 3.10 이상, 표준 라이브러리만 사용 (추가 설치 없음).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# ── 가리는 규칙 ────────────────────────────────────────────────────────────

# 사설 IP: 10.x.x.x / 172.16~31.x.x / 192.168.x.x
# 끝자리를 x 나 * 로 적은 표기(192.168.0.x)도 대역이 드러나므로 함께 가린다.
# (?<![\d.]) … (?![\d.]) : 더 긴 숫자열(예: 1.10.0.0.5)의 일부를 잘못 잡지 않게 앞뒤를 확인한다.
PRIVATE_IP = re.compile(
    r"(?<![\d.])(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.(?:\d{1,3}|[xX*])\.(?:\d{1,3}|[xX*])(?![\d.])"
)

# 전화번호: 휴대전화(010-1234-5678, 01012345678)와 지역번호가 붙은 유선전화(02-123-4567)
MOBILE = re.compile(r"(?<!\d)01[016789]-?\d{3,4}-?\d{4}(?!\d)")
LANDLINE = re.compile(r"(?<![\d.-])0\d{1,2}-\d{3,4}-\d{4}(?![\d-])")

# 비밀번호: "password=값", "비밀번호: 값" 처럼 이름 뒤에 = 또는 : 로 값이 붙은 형태
# 이름 부분(1번 그룹)과 구분 기호(2번 그룹)는 남기고 값(3번 그룹)만 가린다.
SECRET = re.compile(r"(?i)(\w*(?:password|passwd|pwd)\w*|비밀번호|패스워드|암호)(\s*[:=]\s*)(\S+)")

# 토큰·키: "token=값", "api_key: 값", "Authorization: Bearer 값"
TOKEN = re.compile(
    r"(?i)(\w*(?:token|secret|api[_-]?key|apikey)\w*|토큰)(\s*[:=]\s*)(\S+)"
    r"|(bearer)(\s+)([A-Za-z0-9._~+/=-]{8,})"
)

# 개인키 블록: -----BEGIN … PRIVATE KEY----- 부터 -----END … ----- 까지 통째로
PRIVATE_KEY = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?-----END [A-Z ]*PRIVATE KEY-----", re.S)

# 메일 주소: 고객 담당자 개인정보일 수 있으므로 가린다
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")

# 뜻 없는 긴 문자열(40자 이상, 영문자와 숫자가 섞임): 키·해시·토큰일 가능성이 높다.
# 파일 이름과 경로는 가리지 않는다: 앞이 / \ . 이거나 뒤에 .확장자가 붙으면 제외한다.
# (긴 배포 파일 이름 "…-20260906.ear" 가 키로 오인돼 가려진 일이 있어 넣은 조건)
LONG_OPAQUE = re.compile(
    r"(?<![A-Za-z0-9+/_=\\.-])"                     # 앞: 낱말·경로의 중간이 아님
    r"(?=[A-Za-z0-9+/_=-]*\d)(?=[A-Za-z0-9+/_=-]*[A-Za-z])"  # 숫자와 영문자가 모두 들어 있음
    r"[A-Za-z0-9+/_=-]{40,}"
    r"(?![A-Za-z0-9+/_=-])(?!\.[A-Za-z0-9]{1,5}(?![A-Za-z0-9]))"  # 뒤: .확장자가 아님
)

# ── 공인 IP 후보와, 가리지 않고 "확인 필요"로만 알리는 규칙 ─────────────────

# 점으로 나뉜 숫자 4개. 공인 IP일 수도, 제품 버전(5.5.3.16)일 수도 있다.
# looks_like_version 으로 버전을 걸러 낸 나머지를 공인 IP로 보고 가린다.
DOTTED4 = re.compile(r"(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])")

# 바로 앞에 이런 말이 있으면 버전 번호로 본다 (확인 목록이 버전으로 가득 차지 않게 하기 위함)
VERSION_HINT = re.compile(
    r"(?i)(?:jennifer|제니퍼|liberty|리버티|websphere|was|ihs|nd|base|agent|에이전트|서버|server|뷰|데이터|"
    r"버전|version|ver|v|fix\s*pack|fp|impl|jdk|java|판|본|[-_/(~,·])\s*$"
)

# 호스트명으로 보이는 단어: web01, nalwas1, planadmsvr01 등. 가리지 않고 알리기만 한다.
# (호스트명은 사례를 이해하는 데 필요한 경우가 많아 사람이 판단하도록 둔다)
HOSTNAME = re.compile(r"(?i)(?<![A-Za-z0-9])[a-z]{0,12}(?:was|web|svr|ctl|adm)\d{1,2}(?![A-Za-z0-9])")


@dataclass
class MaskResult:
    """mask_text 가 돌려주는 값."""

    text: str | None  # 가린 뒤의 글 (입력이 None/빈 문자열이면 그대로)
    masked: list[str] = field(default_factory=list)  # 무엇을 몇 개 가렸는지 (사람이 읽는 문장)
    review: list[str] = field(default_factory=list)  # 가리지 않았지만 확인이 필요한 값


def _is_loopback_or_any(parts: tuple[str, ...]) -> bool:
    """127.x.x.x(자기 자신)와 0.0.0.0(모든 주소)은 어느 서버에서나 같은 값이라 비밀이 아니다."""
    return parts[0] == "127" or parts == ("0", "0", "0", "0")


def looks_like_version(parts: tuple[str, ...], before: str) -> bool:
    """
    점으로 나뉜 숫자 4개가 IP가 아니라 제품 버전으로 보이면 True.

    인자: parts — 네 자리 숫자(문자열), before — 그 값 바로 앞의 글(20자 안팎)

    기계가 완전히 구분할 수는 없어 아래 네 가지 경험 규칙을 쓴다.
      1. 한 자리라도 255를 넘으면 IP가 될 수 없다            예: 9.0.5.300
      2. 가운데 두 자리가 0.0 이다 (Liberty 의 버전 모양)      예: 26.0.0.11, 1.0.0.2
      3. 앞 두 자리가 모두 한 자리 수다 (제니퍼·WAS·Java 버전) 예: 5.5.3.16, 9.0.5.12, 8.0.8.65
      4. 바로 앞에 제품·버전을 뜻하는 말이 있다                예: "에이전트 12.34.5.6"
    주의: 규칙 3 때문에 8.8.8.8 같은 주소는 버전으로 본다. 한 자리 수로 시작하는 주소는
         공개 DNS 정도라 위험이 낮다고 보고, 확인 목록이 버전 번호로 가득 차는 것을 막는 쪽을 택했다.
    """
    nums = [int(p) for p in parts]
    if any(n > 255 for n in nums):
        return True
    if nums[1] == 0 and nums[2] == 0:
        return True
    if nums[0] < 10 and nums[1] < 10:
        return True
    return bool(VERSION_HINT.search(before))


def _is_public_ip_candidate(m: re.Match, text: str) -> bool:
    """점으로 나뉜 숫자 4개(m)가 공인 IP로 보이면 True. 자기 자신 주소와 버전 번호는 뺀다."""
    parts = m.groups()
    before = text[max(0, m.start() - 20) : m.start()]  # 바로 앞 20자: 제품·버전 낱말이 있는지 본다
    return not (_is_loopback_or_any(parts) or looks_like_version(parts, before))


def mask_public_ips(text: str) -> tuple[str, int]:
    """
    공인 IP로 보이는 값을 <IP> 로 가린다. (사설 IP를 먼저 가린 뒤에 불러야 한다)

    인자: text — 글
    돌려주는 값: (가린 글, 가린 값의 가짓수)

    왜 가리는가: 처음에는 "확인 필요"로 알리기만 했으나, 2026-11-29 사용자 결정으로
    공인 IP도 지우기로 했다 (지식베이스 본문에 고객 IP를 넣지 않는다는 프로젝트 규칙과 같은 방향).
    버전 번호는 looks_like_version 이 걸러 내므로 가려지지 않는다.
    """
    found: set[str] = set()

    def repl(m: re.Match) -> str:
        if not _is_public_ip_candidate(m, text):
            return m.group(0)  # 버전 번호·자기 자신 주소는 그대로 둔다
        found.add(m.group(0))
        return "<IP>"

    return DOTTED4.sub(repl, text), len(found)


def find_review_values(text: str) -> list[str]:
    """
    가리지는 않지만 사람이 확인해야 할 값을 찾는다.

    인자: text — 글 (mask_text 로 가린 글이면 IP는 이미 없으므로 호스트명만 나온다)
    돌려주는 값: "호스트명으로 보임(가리지 않음): web01" 같은 문장 목록 (같은 값은 한 번만)
    """
    out: list[str] = []
    # 가리지 않은 글을 직접 넘긴 경우를 위한 안전망: 공인 IP로 보이는 값이 남아 있으면 알린다.
    ips: list[str] = []
    for m in DOTTED4.finditer(text):
        if _is_public_ip_candidate(m, text) and m.group(0) not in ips:
            ips.append(m.group(0))
    if ips:
        out.append("공인 IP로 보이는 값이 남아 있음: " + ", ".join(ips))
    hosts = sorted({m.group(0).lower() for m in HOSTNAME.finditer(text)})
    if hosts:
        out.append("호스트명으로 보임(가리지 않음): " + ", ".join(hosts))
    return out


def mask_text(text: str | None) -> MaskResult:
    """
    글 하나에서 민감정보를 가린다.

    인자: text — 원본 글. None 이나 빈 문자열이어도 된다.
    돌려주는 값: MaskResult (가린 글, 가린 내역, 확인 필요 목록)

    순서가 중요하다: 개인키 블록 → 비밀번호·토큰 → 긴 문자열 → 메일 → 사설 IP → 공인 IP → 전화번호.
    범위가 큰 것부터 가려야 뒤 규칙이 이미 가린 자리를 다시 건드리지 않는다.
    """
    if not text:
        return MaskResult(text)
    masked: list[str] = []

    def apply(pattern: re.Pattern, repl, label: str, count_unique: bool = True) -> None:
        """pattern 에 걸린 곳을 repl 로 바꾸고, 몇 개였는지 masked 에 적는다."""
        nonlocal text
        found = [m.group(0) for m in pattern.finditer(text)]
        if not found:
            return
        n = len(set(found)) if count_unique else len(found)
        masked.append(f"{label} {n}개")
        text = pattern.sub(repl, text)

    apply(PRIVATE_KEY, "<개인키 가림>", "개인키")
    # 이름과 구분 기호는 남기고 값만 **** 로. 이미 가려진 값(****)은 세지 않도록 건너뛴다.
    for pattern, label in ((SECRET, "비밀번호 값"), (TOKEN, "토큰·키 값")):
        hits = [m for m in pattern.finditer(text) if (m.group(3) or m.group(m.lastindex)) != "****"]
        if hits:
            masked.append(f"{label} {len(hits)}개")
            text = pattern.sub(_keep_name_hide_value, text)
    apply(LONG_OPAQUE, "<긴 문자열 가림>", "긴 문자열(키·해시로 보임)")
    apply(EMAIL, "<메일>", "메일 주소")
    apply(PRIVATE_IP, "<IP>", "사설 IP")
    # 공인 IP로 보이는 값 (버전 번호는 제외). 사설 IP를 먼저 가려야 여기서 두 번 세지 않는다.
    text, public_count = mask_public_ips(text)
    if public_count:
        masked.append(f"공인 IP로 보이는 값 {public_count}개")
    apply(MOBILE, "010-****-****", "휴대전화 번호")
    apply(LANDLINE, "0**-****-****", "유선전화 번호")
    return MaskResult(text, masked, find_review_values(text))


def _keep_name_hide_value(m: re.Match) -> str:
    """'이름 = 값' 에서 이름과 구분 기호는 그대로 두고 값만 **** 로 바꾼다."""
    groups = [g for g in m.groups() if g is not None]
    # groups 는 [이름, 구분 기호, 값] 순서다 (SECRET·TOKEN 두 규칙 모두 같은 모양)
    return f"{groups[0]}{groups[1]}****"
