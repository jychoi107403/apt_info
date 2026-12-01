"""
fetch_rents.py
국토교통부 '아파트 전월세 실거래가' API에서 데이터를 수집하여 Supabase(rent_trades)에 저장합니다.
월세가 0원인 거래는 '전세', 0원 초과인 거래는 '월세'로 자동 분류합니다.
"""

import hashlib
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import date
from typing import Any
import requests

from config import APT_RENT_URLS, DATA_GO_KR_API_KEY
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


def _make_rent_hash(
    gu_code: str,
    dong_name: str,
    apt_name: str,
    area_m2: str,
    deal_date: str,
    floor: str,
    deposit: int,
    monthly_rent: int,
    jibun: str,
) -> str:
    """동일 전월세 거래 중복 저장을 방지하기 위한 SHA-256 고유 해시값을 생성합니다."""
    raw = f"RENT|{gu_code}|{dong_name}|{apt_name}|{area_m2}|{deal_date}|{floor}|{deposit}|{monthly_rent}|{jibun}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def fetch_rent_trades_month(
    db: SupabaseRestClient,
    gu_code: str,
    gu_name: str,
    deal_ymd: str,
) -> int:
    """
    특정 자치구(gu_code)와 계약연월(deal_ymd, 예: '202611')의 전월세 실거래가를 수집해 저장합니다.
    """
    params = {
        "serviceKey": _decoded_service_key(),
        "LAWD_CD": gu_code,
        "DEAL_YMD": deal_ymd,
        "pageNo": 1,
        "numOfRows": 1000,
    }

    xml_text = ""
    last_error = ""
    for url in APT_RENT_URLS:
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
        print(f"  ⚠️ [전월세] {gu_name}({deal_ymd}) 조회 실패: {last_error}")
        return 0

    root = ET.fromstring(xml_text)
    items = root.findall(".//item")
    if not items:
        return 0

    apt_candidates: dict[tuple[str, str], dict[str, Any]] = {}
    parsed_records: list[dict[str, Any]] = []

    for item in items:
        dong_name = _get_tag(item, "umdNm", "법정동")
        apt_name = _get_tag(item, "aptNm", "아파트")
        jibun = _get_tag(item, "jibun", "지번")
        area_str = _get_tag(item, "excluUseAr", "전용면적")
        deposit_str = _get_tag(item, "deposit", "보증금액").replace(",", "")
        monthly_str = _get_tag(item, "monthlyRent", "월세금액").replace(",", "") or "0"
        year_str = _get_tag(item, "dealYear", "년")
        month_str = _get_tag(item, "dealMonth", "월")
        day_str = _get_tag(item, "dealDay", "일")
        floor_str = _get_tag(item, "floor", "층")
        build_year_str = _get_tag(item, "buildYear", "건축년도")
        contract_type = _get_tag(item, "contractType", "계약구분") or None

        if not (dong_name and apt_name and area_str and deposit_str and year_str and month_str and day_str):
            continue

        try:
            deposit = int(deposit_str)
            monthly_rent = int(monthly_str)
            area_m2 = round(float(area_str), 2)
            d_year = int(year_str)
            d_month = int(month_str)
            d_day = int(day_str)
            deal_date_str = date(d_year, d_month, d_day).isoformat()
            floor_val = int(floor_str) if floor_str.lstrip("-").isdigit() else None
            build_year_val = int(build_year_str) if build_year_str.isdigit() else None
        except ValueError:
            continue

        # 월세가 0이면 '전세', 0보다 크면 '월세'로 자동 구분
        rent_type = "전세" if monthly_rent == 0 else "월세"

        trade_hash = _make_rent_hash(
            gu_code, dong_name, apt_name, f"{area_m2:.2f}", deal_date_str, str(floor_val), deposit, monthly_rent, jibun
        )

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
                "deposit": deposit,
                "monthly_rent": monthly_rent,
                "rent_type": rent_type,
                "contract_type": contract_type,
                "deal_year": d_year,
                "deal_month": d_month,
                "deal_day": d_day,
                "deal_date": deal_date_str,
                "floor": floor_val,
                "build_year": build_year_val,
            }
        )

    if not parsed_records:
        return 0

    existing_map = db.fetch_apartments_map(gu_code)
    new_apts = [v for k, v in apt_candidates.items() if k not in existing_map]
    if new_apts:
        db.upsert_rows("apartments", new_apts, on_conflict="gu_code,dong_name,apt_name")
        existing_map = db.fetch_apartments_map(gu_code)

    deduped_rents: dict[str, dict[str, Any]] = {}
    for rec in parsed_records:
        rec["apartment_id"] = existing_map.get((rec["dong_name"], rec["apt_name"]))
        deduped_rents[rec["trade_hash"]] = rec

    saved = db.upsert_rows("rent_trades", list(deduped_rents.values()), on_conflict="trade_hash")
    return saved
