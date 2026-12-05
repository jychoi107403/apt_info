"""
fetch_history_lake.py
2006년 ~ 현재 서울 25개 자치구 아파트 매매·전월세 원천 데이터를
1) Cloudflare R2(무료 10GB)에 연월별 압축 JSON(raw/sale/YYYY/YYYYMM.json.gz)으로 영구 보관하고,
2) 자치구별·월별 핵심 통계(평균가, 중위가, ㎡당가, 최고/최저가, 거래량, 전세가율)를 계산해
   Supabase(monthly_gu_history)에 초경량(약 0.8MB)으로 저장하는 데이터 레이크 파이프라인입니다.
"""

import statistics
import time
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import date
from typing import Any
import requests

from config import APT_RENT_URLS, APT_SALE_URLS, DATA_GO_KR_API_KEY, SEOUL_GU_CODES
from r2_client import CloudflareR2Client
from supabase_client import SupabaseRestClient


class DailyQuotaExceededError(RuntimeError):
    """공공데이터포털 일일 트래픽 한도 초과(코드 22) 발생 시 안전 중지용 예외"""


def _decoded_service_key() -> str:
    return urllib.parse.unquote(DATA_GO_KR_API_KEY)


def _get_tag(item: ET.Element, *tag_names: str) -> str:
    for name in tag_names:
        el = item.find(name)
        if el is not None and el.text is not None:
            return el.text.strip()
    return ""


def _fetch_api_xml_items(
    session: requests.Session,
    urls: list[str],
    gu_code: str,
    deal_ymd: str,
    max_retries: int = 4,
) -> list[ET.Element]:
    """공공데이터 실거래가 API를 호출해 XML item 목록을 반환합니다. (재시도 + 한도초과 감지)"""
    params = {
        "serviceKey": _decoded_service_key(),
        "LAWD_CD": gu_code,
        "DEAL_YMD": deal_ymd,
        "pageNo": 1,
        "numOfRows": 2000,
    }

    for attempt in range(1, max_retries + 1):
        for url in urls:
            try:
                resp = session.get(url, params=params, timeout=20)
                text = resp.text.strip()
                if (
                    "LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR" in text
                    or "<returnReasonCode>22</returnReasonCode>" in text
                ):
                    raise DailyQuotaExceededError(
                        "공공데이터포털 일일 호출 한도에 도달했습니다. 내일 같은 명령어를 실행하면 중단된 달부터 자동으로 이어받습니다!"
                    )
                if resp.status_code == 200 and "<response>" in text:
                    root = ET.fromstring(text)
                    code = root.findtext(".//resultCode") or ""
                    if code in ("00", "000"):
                        return root.findall(".//item")
            except DailyQuotaExceededError:
                raise
            except Exception:
                continue
        if attempt < max_retries:
            time.sleep(attempt * 1.2)
    return []


def _collect_sale_month_raw(session: requests.Session, deal_ymd: str) -> list[dict[str, Any]]:
    """특정 연월(YYYYMM) 서울 25개 구 전체의 매매 원천 데이터를 수집합니다."""
    records: list[dict[str, Any]] = []
    for gu_code, gu_name in SEOUL_GU_CODES.items():
        items = _fetch_api_xml_items(session, APT_SALE_URLS, gu_code, deal_ymd)
        for item in items:
            amount_str = _get_tag(item, "dealAmount", "거래금액").replace(",", "")
            area_str = _get_tag(item, "excluUseAr", "전용면적")
            cancel_type = _get_tag(item, "cdealType", "해제여부")
            if not (amount_str and area_str):
                continue
            try:
                amount = int(amount_str)
                area = round(float(area_str), 2)
            except ValueError:
                continue

            records.append(
                {
                    "gu_code": gu_code,
                    "gu_name": gu_name,
                    "dong_name": _get_tag(item, "umdNm", "법정동"),
                    "apt_name": _get_tag(item, "aptNm", "아파트"),
                    "jibun": _get_tag(item, "jibun", "지번"),
                    "area_m2": area,
                    "deal_amount": amount,
                    "deal_year": _get_tag(item, "dealYear", "년"),
                    "deal_month": _get_tag(item, "dealMonth", "월"),
                    "deal_day": _get_tag(item, "dealDay", "일"),
                    "floor": _get_tag(item, "floor", "층"),
                    "build_year": _get_tag(item, "buildYear", "건축년도"),
                    "deal_type": _get_tag(item, "dealingGbn", "거래유형"),
                    "is_canceled": cancel_type == "O",
                }
            )
        time.sleep(0.06)
    return records


def _collect_rent_month_raw(session: requests.Session, deal_ymd: str) -> list[dict[str, Any]]:
    """특정 연월(YYYYMM) 서울 25개 구 전체의 전월세 원천 데이터를 수집합니다."""
    records: list[dict[str, Any]] = []
    for gu_code, gu_name in SEOUL_GU_CODES.items():
        items = _fetch_api_xml_items(session, APT_RENT_URLS, gu_code, deal_ymd)
        for item in items:
            deposit_str = _get_tag(item, "deposit", "보증금액").replace(",", "")
            monthly_str = _get_tag(item, "monthlyRent", "월세금액").replace(",", "") or "0"
            area_str = _get_tag(item, "excluUseAr", "전용면적")
            if not (deposit_str and area_str):
                continue
            try:
                deposit = int(deposit_str)
                monthly_rent = int(monthly_str)
                area = round(float(area_str), 2)
            except ValueError:
                continue

            records.append(
                {
                    "gu_code": gu_code,
                    "gu_name": gu_name,
                    "dong_name": _get_tag(item, "umdNm", "법정동"),
                    "apt_name": _get_tag(item, "aptNm", "아파트"),
                    "jibun": _get_tag(item, "jibun", "지번"),
                    "area_m2": area,
                    "deposit": deposit,
                    "monthly_rent": monthly_rent,
                    "rent_type": "전세" if monthly_rent == 0 else "월세",
                    "contract_type": _get_tag(item, "contractType", "계약구분"),
                    "deal_year": _get_tag(item, "dealYear", "년"),
                    "deal_month": _get_tag(item, "dealMonth", "월"),
                    "deal_day": _get_tag(item, "dealDay", "일"),
                    "floor": _get_tag(item, "floor", "층"),
                    "build_year": _get_tag(item, "buildYear", "건축년도"),
                }
            )
        time.sleep(0.06)
    return records


def aggregate_month_to_gu_rows(
    year: int,
    month: int,
    sale_records: list[dict[str, Any]],
    rent_records: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    한 달 치 서울 원천 데이터(매매 + 전월세)를 자치구별 통계 행(최대 25행)으로 요약합니다.
    평균가, 중위가, 최고가, 최저가, ㎡당 평균가, 거래량, 전세가율을 모두 계산합니다.
    """
    ym_str = f"{year}-{month:02d}"
    sale_by_gu: dict[str, list[dict[str, Any]]] = {}
    jeonse_by_gu: dict[str, list[dict[str, Any]]] = {}

    for rec in sale_records:
        if rec.get("is_canceled"):
            continue
        sale_by_gu.setdefault(rec["gu_code"], []).append(rec)

    for rec in rent_records:
        if rec.get("rent_type") != "전세":
            continue
        jeonse_by_gu.setdefault(rec["gu_code"], []).append(rec)

    summary_rows: list[dict[str, Any]] = []
    for gu_code, gu_name in SEOUL_GU_CODES.items():
        s_list = sale_by_gu.get(gu_code, [])
        j_list = jeonse_by_gu.get(gu_code, [])
        if not s_list and not j_list:
            continue

        sale_avg = sale_med = sale_max = sale_min = sale_pm2 = None
        if s_list:
            amounts = [r["deal_amount"] for r in s_list]
            pm2s = [r["deal_amount"] / r["area_m2"] for r in s_list if r.get("area_m2", 0) > 0]
            sale_avg = round(sum(amounts) / len(amounts))
            sale_med = round(statistics.median(amounts))
            sale_max = max(amounts)
            sale_min = min(amounts)
            sale_pm2 = round(sum(pm2s) / len(pm2s)) if pm2s else None

        jeonse_avg = jeonse_med = jeonse_pm2 = None
        if j_list:
            deposits = [r["deposit"] for r in j_list]
            j_pm2s = [r["deposit"] / r["area_m2"] for r in j_list if r.get("area_m2", 0) > 0]
            jeonse_avg = round(sum(deposits) / len(deposits))
            jeonse_med = round(statistics.median(deposits))
            jeonse_pm2 = round(sum(j_pm2s) / len(j_pm2s)) if j_pm2s else None

        ratio = None
        if sale_avg and jeonse_avg and sale_avg > 0:
            ratio = round((jeonse_avg / sale_avg) * 100.0, 1)

        summary_rows.append(
            {
                "gu_code": gu_code,
                "gu_name": gu_name,
                "deal_year": year,
                "deal_month": month,
                "year_month": ym_str,
                "sale_avg_price": sale_avg,
                "sale_median_price": sale_med,
                "sale_max_price": sale_max,
                "sale_min_price": sale_min,
                "sale_avg_price_per_m2": sale_pm2,
                "sale_count": len(s_list),
                "jeonse_avg_price": jeonse_avg,
                "jeonse_median_price": jeonse_med,
                "jeonse_avg_price_per_m2": jeonse_pm2,
                "jeonse_count": len(j_list),
                "jeonse_ratio_pct": ratio,
            }
        )

    return summary_rows


def _iter_year_months_desc(start_year: int, end_year: int) -> list[tuple[int, int]]:
    """end_year부터 start_year까지 최신 -> 과거 순서로 (year, month) 목록을 생성합니다."""
    today = date.today()
    result: list[tuple[int, int]] = []
    for y in range(end_year, start_year - 1, -1):
        max_m = today.month if y == today.year else 12
        for m in range(max_m, 0, -1):
            result.append((y, m))
    return result


def archive_history_to_r2_and_supabase(
    db: SupabaseRestClient,
    r2: CloudflareR2Client,
    start_year: int,
    end_year: int,
    force: bool = False,
) -> None:
    """
    지정 연도 범위(start_year ~ end_year)의 원천 데이터를 Cloudflare R2에 영구 저장하고,
    월별 구 통계를 Supabase(monthly_gu_history)에 자동 적재합니다.
    이미 R2에 저장된 달은 API를 다시 부르지 않고 R2에서 바로 읽어 이어받기합니다.
    """
    yms = _iter_year_months_desc(start_year, end_year)
    print(f"☁️ [R2 원천 아카이브 + Supabase 장기 집계] {end_year}년 → {start_year}년 (총 {len(yms)}개월)")
    api_session = requests.Session()

    try:
        for idx, (y, m) in enumerate(yms, start=1):
            ymd = f"{y}{m:02d}"
            sale_key = f"raw/sale/{y}/{ymd}.json.gz"
            rent_key = f"raw/rent/{y}/{ymd}.json.gz"

            # 1) 매매 원천 확보 (R2 우선 -> 없으면 공공데이터 API 호출 후 R2 저장)
            if not force and r2.object_exists(sale_key):
                sale_records = r2.download_json_gz(sale_key)
                sale_src = "R2캐시"
            else:
                sale_records = _collect_sale_month_raw(api_session, ymd)
                kb = r2.upload_json_gz(sale_key, sale_records) / 1024
                sale_src = f"API→R2({kb:.0f}KB)"

            # 2) 전월세 원천 확보 (국토부 전월세 데이터는 2011년부터 제공)
            rent_records: list[dict[str, Any]] = []
            rent_src = "미제공(2011이전)"
            if y >= 2011:
                if not force and r2.object_exists(rent_key):
                    rent_records = r2.download_json_gz(rent_key)
                    rent_src = "R2캐시"
                else:
                    rent_records = _collect_rent_month_raw(api_session, ymd)
                    kb = r2.upload_json_gz(rent_key, rent_records) / 1024
                    rent_src = f"API→R2({kb:.0f}KB)"

            # 3) 자치구별·월별 통계 집계 후 Supabase 저장
            summary_rows = aggregate_month_to_gu_rows(y, m, sale_records, rent_records)
            if summary_rows:
                db.upsert_rows("monthly_gu_history", summary_rows, on_conflict="gu_code,year_month")

            print(
                f"  [{idx:3d}/{len(yms)}] {y}-{m:02d} | "
                f"매매 {len(sale_records):5d}건({sale_src}) | "
                f"전월세 {len(rent_records):5d}건({rent_src}) → 집계 {len(summary_rows)}개 구 저장"
            )
    except DailyQuotaExceededError as exc:
        print(f"\n🛑 {exc}")
    finally:
        api_session.close()


def reprocess_from_r2_only(
    db: SupabaseRestClient,
    r2: CloudflareR2Client,
    start_year: int,
    end_year: int,
) -> None:
    """
    공공데이터 API를 전혀 호출하지 않고, 오직 Cloudflare R2에 보관된 원천 파일만 읽어
    Supabase(monthly_gu_history) 통계를 초고속으로 다시 계산해 저장합니다.
    """
    yms = _iter_year_months_desc(start_year, end_year)
    print(f"♻️ [R2 원천 재가공 모드] {end_year}년 → {start_year}년 (API 호출 0회)")
    processed = 0

    for y, m in yms:
        ymd = f"{y}{m:02d}"
        sale_key = f"raw/sale/{y}/{ymd}.json.gz"
        rent_key = f"raw/rent/{y}/{ymd}.json.gz"

        sale_records = r2.download_json_gz(sale_key) if r2.object_exists(sale_key) else []
        rent_records = r2.download_json_gz(rent_key) if r2.object_exists(rent_key) else []
        if not sale_records and not rent_records:
            continue

        summary_rows = aggregate_month_to_gu_rows(y, m, sale_records, rent_records)
        if summary_rows:
            db.upsert_rows("monthly_gu_history", summary_rows, on_conflict="gu_code,year_month")
            processed += 1
            print(f"  ✅ {y}-{m:02d} 재집계 완료 (매매 {len(sale_records):,}건, 전월세 {len(rent_records):,}건)")

    print(f"\n🎉 R2 원천 재가공 완료! 총 {processed}개월 통계가 Supabase에 반영되었습니다.")
