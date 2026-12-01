"""
fetch_trades.py
국토교통부 '아파트 매매 실거래가' API에서 데이터를 수집하여 Supabase(sale_trades)에 저장합니다.
"""

import hashlib
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import date
from typing import Any
import requests

from config import APT_SALE_URLS, DATA_GO_KR_API_KEY
from supabase_client import SupabaseRestClient


def _decoded_service_key() -> str:
    return urllib.parse.unquote(DATA_GO_KR_API_KEY)


def _get_tag(item: ET.Element, *tag_names: str) -> str:
    """신규 API 영문 태그와 구버전 한글 태그를 모두 안전하게 읽어옵니다."""
    for name in tag_names:
        el = item.find(name)
        if el is not None and el.text is not None:
            return el.text.strip()
    return ""


def _make_trade_hash(
    gu_code: str,
    dong_name: str,
    apt_name: str,
    area_m2: str,
    deal_date: str,
    floor: str,
    deal_amount: int,
    jibun: str,
) -> str:
    """
    동일 거래 중복 저장을 방지하기 위한 SHA-256 고유 해시값을 생성합니다.
    """
    raw = f"SALE|{gu_code}|{dong_name}|{apt_name}|{area_m2}|{deal_date}|{floor}|{deal_amount}|{jibun}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def fetch_sale_trades_month(
    db: SupabaseRestClient,
    gu_code: str,
    gu_name: str,
    deal_ymd: str,
) -> int:
    """
    특정 자치구(gu_code)와 계약연월(deal_ymd, 예: '202611')의 매매 실거래가를 수집해 저장합니다.
    """
    params = {
        "serviceKey": _decoded_service_key(),
        "LAWD_CD": gu_code,
        "DEAL_YMD": deal_ymd,
        "pageNo": 1,
        "numOfRows": 1000,
    }

    # 기본 자료 / 상세 자료 엔드포인트 중 정상 응답하는 주소를 사용
    xml_text = ""
    last_error = ""
    for url in APT_SALE_URLS:
        try:
            resp = requests.get(url, params=params, timeout=20)
            if resp.status_code == 200 and "<response>" in resp.text:
                root_check = ET.fromstring(resp.text)
                code = root_check.findtext(".//resultCode") or ""
                if code in ("00", "000"):
                    xml_text = resp.text
                    break
                last_error = f"{code}: {root_check.findtext('.//resultMsg')}"
        except Exception as e:
            last_error = str(e)

    if not xml_text:
        print(f"  ⚠️ [매매] {gu_name}({deal_ymd}) 조회 실패: {last_error}")
        return 0

    root = ET.fromstring(xml_text)
    items = root.findall(".//item")
    if not items:
        return 0

    # 1) 실거래가에 등장한 아파트 단지를 apartments 테이블에 먼저 확보 (소규모 단지 누락 방지)
    apt_candidates: dict[tuple[str, str], dict[str, Any]] = {}
    parsed_records: list[dict[str, Any]] = []

    for item in items:
        dong_name = _get_tag(item, "umdNm", "법정동")
        apt_name = _get_tag(item, "aptNm", "아파트")
        jibun = _get_tag(item, "jibun", "지번")
        area_str = _get_tag(item, "excluUseAr", "전용면적")
        amount_str = _get_tag(item, "dealAmount", "거래금액").replace(",", "")
        year_str = _get_tag(item, "dealYear", "년")
        month_str = _get_tag(item, "dealMonth", "월")
        day_str = _get_tag(item, "dealDay", "일")
        floor_str = _get_tag(item, "floor", "층")
        build_year_str = _get_tag(item, "buildYear", "건축년도")
        deal_type = _get_tag(item, "dealingGbn", "거래유형") or None
        cancel_type = _get_tag(item, "cdealType", "해제여부")
        cancel_date = _get_tag(item, "cdealDay", "해제사유발생일") or None

        if not (dong_name and apt_name and area_str and amount_str and year_str and month_str and day_str):
            continue

        try:
            deal_amount = int(amount_str)
            area_m2 = round(float(area_str), 2)
            d_year = int(year_str)
            d_month = int(month_str)
            d_day = int(day_str)
            deal_date_str = date(d_year, d_month, d_day).isoformat()
            floor_val = int(floor_str) if floor_str.lstrip("-").isdigit() else None
            build_year_val = int(build_year_str) if build_year_str.isdigit() else None
        except ValueError:
            continue

        is_canceled = cancel_type == "O"
        trade_hash = _make_trade_hash(
            gu_code, dong_name, apt_name, f"{area_m2:.2f}", deal_date_str, str(floor_val), deal_amount, jibun
        )

        # 단지 마스터 후보 등록
        apt_key = (dong_name, apt_name)
        if apt_key not in apt_candidates:
            apt_candidates[apt_key] = {
                "gu_code": gu_code,
                "gu_name": gu_name,
                "dong_name": dong_name,
                "apt_name": apt_name,
                "jibun": jibun or None,
                "build_year": build_year_val,
            }

        parsed_records.append(
            {
                "trade_hash": trade_hash,
                "gu_code": gu_code,
                "gu_name": gu_name,
                "dong_name": dong_name,
                "apt_name": apt_name,
                "jibun": jibun or None,
                "area_m2": area_m2,
                "deal_amount": deal_amount,
                "deal_year": d_year,
                "deal_month": d_month,
                "deal_day": d_day,
                "deal_date": deal_date_str,
                "floor": floor_val,
                "build_year": build_year_val,
                "deal_type": deal_type,
                "is_canceled": is_canceled,
                "cancel_date": cancel_date,
            }
        )

    if not parsed_records:
        return 0

    # 2) apartments 테이블에 신규 단지 Upsert 후 apartment_id 매핑 조회
    existing_map = db.fetch_apartments_map(gu_code)
    new_apts = [v for k, v in apt_candidates.items() if k not in existing_map]
    if new_apts:
        db.upsert_rows("apartments", new_apts, on_conflict="gu_code,dong_name,apt_name")
        existing_map = db.fetch_apartments_map(gu_code)

    # 3) 각 매매 거래에 apartment_id 연결 및 trade_hash 중복 제거
    deduped_trades: dict[str, dict[str, Any]] = {}
    for rec in parsed_records:
        rec["apartment_id"] = existing_map.get((rec["dong_name"], rec["apt_name"]))
        deduped_trades[rec["trade_hash"]] = rec

    saved = db.upsert_rows("sale_trades", list(deduped_trades.values()), on_conflict="trade_hash")
    return saved
