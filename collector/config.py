"""
config.py
서울 25개 자치구 법정동 코드, 공공데이터 API 주소, 환경변수(.env)를 관리하는 설정 파일입니다.
"""

import os
from pathlib import Path
from dotenv import load_dotenv

# collector/.env 파일이 있으면 자동으로 읽어옵니다.
# (GitHub Actions에서 실행할 때는 GitHub Secrets의 환경변수를 자동으로 사용합니다.)
ENV_PATH = Path(__file__).resolve().parent / ".env"
if ENV_PATH.exists():
    load_dotenv(dotenv_path=ENV_PATH)

# ----------------------------------------------------------------------------
# 1. 환경변수 (비밀 키) 불러오기
# ----------------------------------------------------------------------------
def _clean_env(name: str) -> str:
    """환경변수 앞뒤의 공백이나 따옴표를 안전하게 제거합니다."""
    return os.getenv(name, "").strip().strip('"').strip("'")


SUPABASE_URL = _clean_env("SUPABASE_URL").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = _clean_env("SUPABASE_SERVICE_ROLE_KEY")
DATA_GO_KR_API_KEY = _clean_env("DATA_GO_KR_API_KEY")
KAKAO_REST_API_KEY = _clean_env("KAKAO_REST_API_KEY")

# Cloudflare R2 원천 데이터 레이크 설정 (선택: archive / reprocess 모드에서 사용)
_raw_r2_endpoint = _clean_env("R2_ENDPOINT_URL").rstrip("/")
if _raw_r2_endpoint and not _raw_r2_endpoint.startswith(("http://", "https://")):
    _raw_r2_endpoint = f"https://{_raw_r2_endpoint}"
R2_ENDPOINT_URL = _raw_r2_endpoint
R2_ACCESS_KEY_ID = _clean_env("R2_ACCESS_KEY_ID")
R2_SECRET_ACCESS_KEY = _clean_env("R2_SECRET_ACCESS_KEY")
R2_BUCKET_NAME = _clean_env("R2_BUCKET_NAME") or "seoul-apt-raw"


def validate_r2_config() -> None:
    """Cloudflare R2 접속에 필요한 환경변수가 모두 입력되었는지 검사합니다."""
    missing = []
    if not R2_ENDPOINT_URL or "여기에_" in R2_ENDPOINT_URL:
        missing.append("R2_ENDPOINT_URL")
    if not R2_ACCESS_KEY_ID or "여기에_" in R2_ACCESS_KEY_ID:
        missing.append("R2_ACCESS_KEY_ID")
    if not R2_SECRET_ACCESS_KEY or "여기에_" in R2_SECRET_ACCESS_KEY:
        missing.append("R2_SECRET_ACCESS_KEY")

    if missing:
        raise ValueError(
            f"[R2 설정 오류] 다음 환경변수가 비어 있습니다: {', '.join(missing)}\n"
            f"collector/.env 파일에 Cloudflare R2 키 3가지를 추가해 주세요."
        )


def validate_config(require_kakao: bool = False) -> None:
    """필수 API 키가 모두 입력되었는지 실행 전에 미리 검사합니다."""
    missing = []
    if not SUPABASE_URL:
        missing.append("SUPABASE_URL")
    if not SUPABASE_SERVICE_ROLE_KEY or "여기에_" in SUPABASE_SERVICE_ROLE_KEY:
        missing.append("SUPABASE_SERVICE_ROLE_KEY")
    if not DATA_GO_KR_API_KEY or "여기에_" in DATA_GO_KR_API_KEY:
        missing.append("DATA_GO_KR_API_KEY")
    if require_kakao and (not KAKAO_REST_API_KEY or "여기에_" in KAKAO_REST_API_KEY):
        missing.append("KAKAO_REST_API_KEY")

    if missing:
        raise ValueError(
            f"[설정 오류] 다음 환경변수가 비어 있거나 예시 값 그대로입니다: {', '.join(missing)}\n"
            f"collector/.env 파일을 열어 실제 API 키를 입력해 주세요."
        )


# ----------------------------------------------------------------------------
# 2. 서울시 25개 자치구 법정동 5자리 코드 (공공데이터포털 LAWD_CD 파라미터용)
# ----------------------------------------------------------------------------
SEOUL_GU_CODES: dict[str, str] = {
    "11110": "종로구",
    "11140": "중구",
    "11170": "용산구",
    "11200": "성동구",
    "11215": "광진구",
    "11230": "동대문구",
    "11260": "중랑구",
    "11290": "성북구",
    "11305": "강북구",
    "11320": "도봉구",
    "11350": "노원구",
    "11380": "은평구",
    "11410": "서대문구",
    "11440": "마포구",
    "11470": "양천구",
    "11500": "강서구",
    "11530": "구로구",
    "11545": "금천구",
    "11560": "영등포구",
    "11590": "동작구",
    "11620": "관악구",
    "11650": "서초구",
    "11680": "강남구",
    "11710": "송파구",
    "11740": "강동구",
}

# ----------------------------------------------------------------------------
# 3. 공공데이터포털 국토교통부 Open API 엔드포인트 목록
#    (공공데이터포털 버전 업그레이드에 대비해 최신 버전을 우선 시도합니다)
# ----------------------------------------------------------------------------
# 아파트 매매 실거래가 (기본 자료 -> 상세 자료 순으로 시도)
APT_SALE_URLS = [
    "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade",
    "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev",
]

# 아파트 전월세 실거래가
APT_RENT_URLS = [
    "https://apis.data.go.kr/1613000/RTMSDataSvcAptRent/getRTMSDataSvcAptRent",
]

# 공동주택 단지 목록제공 서비스 (시군구별 단지 목록 - V4 최신 오퍼레이션명 getSigunguAptList4)
APT_LIST_URLS = [
    "https://apis.data.go.kr/1613000/AptListService4/getSigunguAptList4",
    "https://apis.data.go.kr/1613000/AptListService3/getSigunguAptList3",
    "https://apis.data.go.kr/1613000/AptListService2/getSigunguAptList",
]

# 공동주택 기본 정보제공 서비스 (세대수, 동수, 주차대수, 사용승인일)
APT_BASIS_URLS = [
    "https://apis.data.go.kr/1613000/AptBasisInfoServiceV5/getAphusBassInfoV5",
    "https://apis.data.go.kr/1613000/AptBasisInfoServiceV4/getAphusBassInfoV4",
    "https://apis.data.go.kr/1613000/AptBasisInfoServiceV3/getAphusBassInfoV3",
    "https://apis.data.go.kr/1613000/AptBasisInfoServiceV2/getAphusBassInfoV2",
    "https://apis.data.go.kr/1613000/AptBasisInfoService1/getAphusBassInfo",
]

# 카카오 로컬 API (주소/키워드 -> 위도/경도 변환)
KAKAO_ADDRESS_SEARCH_URL = "https://dapi.kakao.com/v2/local/search/address.json"
KAKAO_KEYWORD_SEARCH_URL = "https://dapi.kakao.com/v2/local/search/keyword.json"
