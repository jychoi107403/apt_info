"""
main.py
서울 아파트 단지 정보 및 매매/전세 실거래가 수집기의 메인 실행 파일입니다.

[사용 예시]
  1) 빠른 연결 테스트 (강남구 최근 1개월만 수집):
     python collector/main.py --mode test

  2) 매일 자동 수집용 (서울 25개 구, 이번 달 + 지난 달 업데이트 + 좌표 보완):
     python collector/main.py --mode daily

  3) 과거 데이터 초기 적재 (예: 서울 25개 구 최근 12개월 치):
     python collector/main.py --mode backfill --months 12

  4) 서울 전체 공동주택 단지 정보(세대수/주차/좌표) 일괄 수집:
     python collector/main.py --mode apartments
"""

import argparse
import time
from datetime import date

from config import SEOUL_GU_CODES, validate_config
from fetch_apartments import collect_all_seoul_apartments, fill_missing_coordinates
from fetch_rents import fetch_rent_trades_month
from fetch_trades import fetch_sale_trades_month
from supabase_client import SupabaseRestClient


def get_recent_ymds(months: int) -> list[str]:
    """오늘 기준으로 최근 N개월의 'YYYYMM' 문자열 목록을 반환합니다."""
    today = date.today()
    year = today.year
    month = today.month
    result: list[str] = []

    for _ in range(months):
        result.append(f"{year}{month:02d}")
        month -= 1
        if month == 0:
            month = 12
            year -= 1
    return result


def collect_trades_and_rents(
    db: SupabaseRestClient,
    gu_codes: list[str],
    ymds: list[str],
) -> None:
    """지정된 자치구와 연월 목록의 매매/전월세 실거래가를 순차적으로 수집합니다."""
    total_sales = 0
    total_rents = 0

    for ymd in ymds:
        print(f"\n📅 [{ymd}] 서울 {len(gu_codes)}개 자치구 실거래가 수집 시작")
        for gu_code in gu_codes:
            gu_name = SEOUL_GU_CODES[gu_code]
            sales = fetch_sale_trades_month(db, gu_code, gu_name, ymd)
            rents = fetch_rent_trades_month(db, gu_code, gu_name, ymd)
            total_sales += sales
            total_rents += rents
            print(f"  - {gu_name}({gu_code}): 매매 {sales}건, 전월세 {rents}건 저장")
            time.sleep(0.1)

    print(f"\n🎉 수집 완료! 총 매매 {total_sales}건, 전월세 {total_rents}건 저장되었습니다.")


def main() -> None:
    parser = argparse.ArgumentParser(description="서울 아파트 정보 및 실거래가 수집기")
    parser.add_argument(
        "--mode",
        choices=["test", "daily", "backfill", "apartments"],
        default="test",
        help="실행 모드 선택 (test / daily / backfill / apartments)",
    )
    parser.add_argument(
        "--months",
        type=int,
        default=6,
        help="backfill 모드에서 수집할 최근 개월 수 (기본값: 6개월)",
    )
    args = parser.parse_args()

    # 1. 필수 환경변수 검사
    validate_config(require_kakao=False)
    db = SupabaseRestClient()

    # 2. 모드별 실행
    if args.mode == "test":
        # 강남구(11680) 최근 1개월만 빠르게 테스트하여 API와 DB 연결을 검증합니다.
        # (실거래가 신고 시차를 고려해 지난 달 데이터를 테스트합니다)
        ymds = get_recent_ymds(2)
        test_ymd = ymds[1] if len(ymds) > 1 else ymds[0]
        print(f"🧪 [테스트 모드] 강남구({test_ymd}) 매매/전월세 및 좌표 변환을 테스트합니다.")
        collect_trades_and_rents(db, gu_codes=["11680"], ymds=[test_ymd])
        fill_missing_coordinates(db, limit=20)

    elif args.mode == "daily":
        # 실거래 신고 기한(30일)을 고려해 이번 달 + 지난 달(2개월 치)을 매일 갱신합니다.
        ymds = get_recent_ymds(2)
        print(f"🤖 [일일 자동 수집 모드] 대상 연월: {', '.join(ymds)}")
        collect_trades_and_rents(db, gu_codes=list(SEOUL_GU_CODES.keys()), ymds=ymds)
        fill_missing_coordinates(db, limit=200)

    elif args.mode == "backfill":
        ymds = get_recent_ymds(args.months)
        print(f"📦 [과거 데이터 적재 모드] 최근 {args.months}개월 ({ymds[-1]} ~ {ymds[0]})")
        collect_trades_and_rents(db, gu_codes=list(SEOUL_GU_CODES.keys()), ymds=ymds)
        fill_missing_coordinates(db, limit=500)

    elif args.mode == "apartments":
        collect_all_seoul_apartments(db)


if __name__ == "__main__":
    main()
