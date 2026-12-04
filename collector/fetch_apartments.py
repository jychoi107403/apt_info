"""
fetch_apartments.py
1) 국토교통부 공동주택 단지 목록(V4) 및 기본정보(V5) API로 세대수, 동수, 주차대수, 도로명주소를 수집합니다.
   - 공공데이터포털 간헐적 오류(HTTP_ERROR 04)에 대비해 자동 재시도(최대 4회)와 페이지네이션(100건 단위)을 적용합니다.
   - 이미 세대수가 저장된 단지는 자동으로 건너뛰어(이어받기) 빠르게 수집합니다.
2) 카카오 로컬 API로 좌표(위도/경도)가 비어 있는 아파트 단지의 좌표를 채워 넣습니다.
"""

import time
import urllib.parse
import xml.etree.ElementTree as ET
from typing import Any
import requests

from config import (
    APT_BASIS_URLS,
    APT_LIST_URLS,
    DATA_GO_KR_API_KEY,
    KAKAO_ADDRESS_SEARCH_URL,
    KAKAO_KEYWORD_SEARCH_URL,
    KAKAO_REST_API_KEY,
    SEOUL_GU_CODES,
)
from supabase_client import SupabaseRestClient


def _decoded_service_key() -> str:
    """사용자가 Encoding 키를 넣든 Decoding 키를 넣든 이중 인코딩 오류를 방지합니다."""
    return urllib.parse.unquote(DATA_GO_KR_API_KEY)


def _to_int(value: Any) -> int | None:
    """문자열에서 숫자만 안전하게 정수로 변환합니다."""
    if value is None:
        return None
    cleaned = str(value).replace(",", "").strip()
    if not cleaned:
        return None
    try:
        return int(float(cleaned))
    except ValueError:
        return None


def _request_with_retry(
    url: str,
    params: dict[str, Any],
    max_retries: int = 4,
    timeout: int = 15,
) -> requests.Response | None:
    """
    공공데이터포털 K-APT 서버의 간헐적 HTTP_ERROR(코드 04) 및 네트워크 지연을
    자동으로 재시도(1초 -> 2초 -> 4초 대기)하여 안정적으로 응답을 받아옵니다.
    """
    for attempt in range(1, max_retries + 1):
        try:
            resp = requests.get(url, params=params, timeout=timeout)
            text = resp.text.strip()
            # 일시적인 HTTP_ERROR / 게이트웨이 오류인 경우 재시도
            is_temp_error = (
                resp.status_code >= 500
                or "HTTP_ERROR" in text
                or "SERVICE_ACCESS_DENIED" in text
                or not text
            )
            if resp.status_code == 200 and not is_temp_error:
                return resp
        except requests.RequestException:
            pass

        if attempt < max_retries:
            time.sleep(attempt * 1.2)
    return None


def _parse_items_and_total(resp: requests.Response) -> tuple[list[dict[str, Any]], int]:
    """공공데이터포털의 JSON 또는 XML 응답에서 (item 목록, 전체 건수)를 추출합니다."""
    text = resp.text.strip()
    if not text:
        return [], 0

    # 1) JSON 응답 처리
    if text.startswith("{"):
        data = resp.json()
        if "OpenAPI_ServiceResponse" in data:
            return [], 0
        body = data.get("response", {}).get("body", {})
        total_count = _to_int(body.get("totalCount")) or 0
        items = body.get("items")
        if items is None:
            items = body.get("item", [])
        if isinstance(items, dict):
            if "item" in items:
                items = items["item"]
            else:
                return [items], max(total_count, 1)
        if isinstance(items, dict):
            return [items], max(total_count, 1)
        item_list = items if isinstance(items, list) else []
        return item_list, max(total_count, len(item_list))

    # 2) XML 응답 처리
    root = ET.fromstring(text)
    result_code = root.findtext(".//resultCode") or ""
    if result_code and result_code not in ("00", "000"):
        return [], 0

    total_count = _to_int(root.findtext(".//totalCount")) or 0
    result: list[dict[str, Any]] = []
    for item_el in root.findall(".//item"):
        row = {child.tag: (child.text or "").strip() for child in item_el}
        result.append(row)
    return result, max(total_count, len(result))


def _fetch_all_apt_list_for_gu(gu_code: str) -> list[dict[str, Any]]:
    """
    특정 자치구의 공동주택 단지 목록을 100건씩 페이지 단위로 안전하게 모두 가져옵니다.
    """
    service_key = _decoded_service_key()
    list_url = APT_LIST_URLS[0]  # 최신 AptListService4/getSigunguAptList4
    all_items: list[dict[str, Any]] = []
    page_no = 1
    num_of_rows = 100

    while True:
        resp = _request_with_retry(
            list_url,
            params={
                "serviceKey": service_key,
                "sigunguCode": gu_code,
                "pageNo": page_no,
                "numOfRows": num_of_rows,
            },
        )
        if resp is None:
            break

        items, total_count = _parse_items_and_total(resp)
        if not items:
            break

        all_items.extend(items)
        if len(all_items) >= total_count or len(items) < num_of_rows:
            break

        page_no += 1
        time.sleep(0.2)

    return all_items


def fetch_k_apt_info_for_gu(db: SupabaseRestClient, gu_code: str, gu_name: str) -> int:
    """
    특정 자치구의 공동주택 단지 목록과 기본정보(세대수, 동수, 주차대수 등)를 수집해
    apartments 테이블에 Upsert 합니다.
    """
    service_key = _decoded_service_key()
    basis_url = APT_BASIS_URLS[0]  # 최신 AptBasisInfoServiceV5/getAphusBassInfoV5

    apt_list = _fetch_all_apt_list_for_gu(gu_code)
    if not apt_list:
        print(f"  ⚠️ [{gu_name}] 공공데이터 서버 일시 오류로 목록 조회 실패 (잠시 후 재실행 시 자동 보완)")
        return 0

    # 이미 세대수까지 채워진 단지는 기본정보 API를 다시 호출하지 않고 건너뜁니다.
    already_filled = db.fetch_filled_apt_codes(gu_code)
    rows_to_upsert: list[dict[str, Any]] = []
    skipped = 0

    for idx, apt in enumerate(apt_list, start=1):
        kapt_code = str(apt.get("kaptCode") or "").strip()
        apt_name = str(apt.get("kaptName") or "").strip()
        dong_name = str(apt.get("as3") or apt.get("bjdName") or "").strip()

        if not apt_name or not dong_name:
            continue

        if kapt_code and kapt_code in already_filled:
            skipped += 1
            continue

        row: dict[str, Any] = {
            "apt_code": kapt_code or None,
            "gu_code": gu_code,
            "gu_name": gu_name,
            "dong_name": dong_name,
            "apt_name": apt_name,
            "road_address": None,
            "total_households": None,
            "total_buildings": None,
            "parking_count": None,
            "build_year": None,
        }

        if kapt_code:
            b_resp = _request_with_retry(
                basis_url,
                params={"serviceKey": service_key, "kaptCode": kapt_code},
                max_retries=3,
                timeout=12,
            )
            if b_resp is not None:
                b_items, _ = _parse_items_and_total(b_resp)
                if b_items:
                    info = b_items[0]
                    row["road_address"] = info.get("doroJuso") or info.get("kaptAddr") or None
                    row["total_households"] = _to_int(info.get("kaptdaCnt"))
                    row["total_buildings"] = _to_int(info.get("kaptDongCnt"))

                    p_ground = _to_int(info.get("kaptdPcnt")) or 0
                    p_under = _to_int(info.get("kaptdPcntu")) or 0
                    if p_ground + p_under > 0:
                        row["parking_count"] = p_ground + p_under

                    use_date = str(info.get("kaptUsedate") or "").strip()
                    if len(use_date) >= 4 and use_date[:4].isdigit():
                        row["build_year"] = int(use_date[:4])

            time.sleep(0.08)

        rows_to_upsert.append(row)
        if idx % 50 == 0:
            print(f"    ... [{gu_name}] {idx}/{len(apt_list)} 단지 처리 중")

    if not rows_to_upsert:
        print(f"  ✅ [{gu_name}] 이미 모두 수집됨 (기존 {skipped}건 유지)")
        return 0

    deduped = {(r["gu_code"], r["dong_name"], r["apt_name"]): r for r in rows_to_upsert}
    saved = db.upsert_rows(
        table="apartments",
        rows=list(deduped.values()),
        on_conflict="gu_code,dong_name,apt_name",
    )
    print(f"  ✅ [{gu_name}] 신규/갱신 {saved}건 저장 완료 (기존 {skipped}건 건너뜀)")
    return saved


def geocode_address_kakao(
    query: str,
    session: requests.Session | None = None,
) -> tuple[float, float] | None:
    """카카오 로컬 API를 사용해 주소 또는 단지명으로 (위도, 경도)를 조회합니다."""
    if not KAKAO_REST_API_KEY or "여기에_" in KAKAO_REST_API_KEY:
        return None

    client = session or requests
    headers = {"Authorization": f"KakaoAK {KAKAO_REST_API_KEY}"}

    # 1차 시도: 정확한 주소 검색
    try:
        resp = client.get(
            KAKAO_ADDRESS_SEARCH_URL,
            headers=headers,
            params={"query": query, "size": 1},
            timeout=10,
        )
        if resp.ok:
            docs = resp.json().get("documents", [])
            if docs:
                return float(docs[0]["y"]), float(docs[0]["x"])
    except Exception:
        pass

    # 2차 시도: 아파트 키워드 검색
    try:
        resp = client.get(
            KAKAO_KEYWORD_SEARCH_URL,
            headers=headers,
            params={"query": query, "size": 1},
            timeout=10,
        )
        if resp.ok:
            docs = resp.json().get("documents", [])
            if docs:
                return float(docs[0]["y"]), float(docs[0]["x"])
    except Exception:
        pass

    return None


def fill_missing_coordinates(db: SupabaseRestClient, limit: int = 300) -> int:
    """좌표(위도/경도)가 아직 없는 아파트 단지를 찾아 카카오 API로 좌표를 채웁니다."""
    if not KAKAO_REST_API_KEY or "여기에_" in KAKAO_REST_API_KEY:
        print("  ℹ️ KAKAO_REST_API_KEY가 설정되지 않아 좌표 변환을 건너뜁니다.")
        return 0

    targets = db.fetch_apartments_without_coords(limit=limit)
    if not targets:
        print("  ✅ 좌표가 비어 있는 아파트 단지가 없습니다.")
        return 0

    kakao_session = requests.Session()
    updated = 0
    print(f"  🗺️ 카카오 지오코딩 시작: 좌표 미등록 단지 {len(targets)}건")
    for idx, apt in enumerate(targets, start=1):
        candidates = []
        if apt.get("road_address"):
            candidates.append(apt["road_address"])
        if apt.get("jibun"):
            candidates.append(f"서울특별시 {apt['gu_name']} {apt['dong_name']} {apt['jibun']}")
        candidates.append(f"서울 {apt['gu_name']} {apt['dong_name']} {apt['apt_name']} 아파트")

        coords = None
        for q in candidates:
            coords = geocode_address_kakao(q, session=kakao_session)
            if coords:
                break

        if coords:
            lat, lng = coords
            db.update_apartment_coords(apt["id"], lat, lng)
            updated += 1

        if idx % 200 == 0:
            print(f"    ... 지오코딩 진행 중: {idx}/{len(targets)}건 (성공 {updated}건)")
        time.sleep(0.03)

    kakao_session.close()
    print(f"  ✅ 카카오 지오코딩 완료: {updated}/{len(targets)}건 좌표 저장")
    return updated


def fill_all_missing_coordinates(db: SupabaseRestClient) -> int:
    """
    좌표가 비어 있는 모든 아파트 단지를 1,000건씩 끝까지 반복하며 카카오 API로 전부 채웁니다.
    검색 결과가 없는 단지가 무한 반복되지 않도록 시도한 ID를 기억합니다.
    """
    if not KAKAO_REST_API_KEY or "여기에_" in KAKAO_REST_API_KEY:
        print("  ℹ️ KAKAO_REST_API_KEY가 설정되지 않아 좌표 변환을 건너뜁니다.")
        return 0

    kakao_session = requests.Session()
    attempted_ids: set[int] = set()
    total_updated = 0
    total_processed = 0
    batch_num = 0

    while True:
        batch_num += 1
        targets = db.fetch_apartments_without_coords(limit=1000)
        fresh_targets = [a for a in targets if a["id"] not in attempted_ids]
        if not fresh_targets:
            break

        print(f"\n🗺️ [배치 #{batch_num}] 좌표 미등록 단지 {len(fresh_targets)}건 변환 시작")
        batch_updated = 0
        for idx, apt in enumerate(fresh_targets, start=1):
            attempted_ids.add(apt["id"])
            total_processed += 1

            candidates = []
            if apt.get("road_address"):
                candidates.append(apt["road_address"])
            if apt.get("jibun"):
                candidates.append(f"서울특별시 {apt['gu_name']} {apt['dong_name']} {apt['jibun']}")
            candidates.append(f"서울 {apt['gu_name']} {apt['dong_name']} {apt['apt_name']} 아파트")
            candidates.append(f"서울 {apt['gu_name']} {apt['dong_name']} {apt['apt_name']}")

            coords = None
            for q in candidates:
                coords = geocode_address_kakao(q, session=kakao_session)
                if coords:
                    break

            if coords:
                lat, lng = coords
                db.update_apartment_coords(apt["id"], lat, lng)
                batch_updated += 1
                total_updated += 1

            if idx % 200 == 0:
                print(f"    ... 진행: {idx}/{len(fresh_targets)} (배치 성공 {batch_updated}건 / 누적 {total_updated}건)")
            time.sleep(0.025)

        print(f"  ✅ [배치 #{batch_num}] 완료: {batch_updated}/{len(fresh_targets)}건 좌표 저장")
        # 500건 이상 채웠을 때마다 중간에 한 번씩 요약 뷰를 갱신해 웹사이트에 즉시 반영
        db.refresh_analytics_views()

    kakao_session.close()
    print(f"\n🎉 전체 카카오 지오코딩 완료! 총 {total_updated:,}/{total_processed:,}개 단지 좌표 저장")
    return total_updated


def collect_all_seoul_apartments(db: SupabaseRestClient, gu_codes: list[str] | None = None) -> None:
    """서울 전체(또는 지정된 구)의 공동주택 단지 정보와 좌표를 수집합니다."""
    target_codes = gu_codes or list(SEOUL_GU_CODES.keys())
    print(f"🏢 공동주택 단지 정보 수집 시작 (대상 자치구: {len(target_codes)}개)")
    for gu_code in target_codes:
        gu_name = SEOUL_GU_CODES[gu_code]
        fetch_k_apt_info_for_gu(db, gu_code, gu_name)
        time.sleep(0.5)
    fill_missing_coordinates(db, limit=1500)
