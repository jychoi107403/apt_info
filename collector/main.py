"""
main.py
서울 아파트 단지 정보 및 매매/전세 실거래가 수집기의 메인 실행 파일입니다.

[사용 예시]
  1) 현재 어디까지 수집되었는지 현황 및 예상 용량 확인:
     python collector/main.py --mode status

  2) 빠른 연결 테스트 (강남구 최근 1개월만 수집):
     python collector/main.py --mode test

  3) 매일 자동 수집용 (서울 25개 구, 이번 달 + 지난 달 업데이트 + 좌표 보완):
     python collector/main.py --mode daily

  4) 과거 데이터 이어받기 (예: 2026년 7월부터 과거로 24개월 치, 400MB 안전선 자동 정지):
     python collector/main.py --mode backfill --start-ym 202607 --months 24 --max-mb 400

  5) 서울 전체 공동주택 단지 정보(세대수/주차/좌표) 일괄 수집:
     python collector/main.py --mode apartments
"""

import argparse
import time
from datetime import date

from config import SEOUL_GU_CODES, validate_config
from fetch_apartments import (
    collect_all_seoul_apartments,
    fill_all_missing_coordinates,
    fill_missing_coordinates,
)
from fetch_rents import fetch_rent_trades_month
from fetch_trades import fetch_sale_trades_month
from supabase_client import SupabaseRestClient


def get_ymds_from(months: int, start_ym: str | None = None) -> list[str]:
    """
    start_ym(예: '202607')부터 과거 방향으로 months개월의 'YYYYMM' 목록을 반환합니다.
    start_ym이 없으면 오늘(이번 달)부터 시작합니다.
    """
    if start_ym:
        clean = start_ym.replace("-", "").strip()
        if len(clean) != 6 or not clean.isdigit():
            raise ValueError(f"--start-ym은 YYYYMM 형식이어야 합니다. (예: 202607, 입력값: {start_ym})")
        year = int(clean[:4])
        month = int(clean[4:6])
        if not (1 <= month <= 12):
            raise ValueError(f"월(MM)은 01~12 사이여야 합니다. (입력값: {start_ym})")
    else:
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


def print_status(db: SupabaseRestClient) -> dict:
    """현재 Supabase 수집 현황과 이어받기 추천 명령어를 보기 좋게 출력합니다."""
    st = db.get_collection_status()
    free_limit_mb = 500.0
    usage_pct = min((st["estimated_mb"] / free_limit_mb) * 100, 999.0)

    print("\n" + "=" * 62)
    print("📊 서울 아파트 Supabase 데이터 수집 현황")
    print("=" * 62)
    print(
        f"🏢 아파트 단지 (apartments) : {st['apt_total']:,}개 "
        f"(세대수 {st['apt_with_hh']:,}개 / 좌표 {st['apt_with_coords']:,}개)"
    )
    print(
        f"🏠 매매 실거래 (sale_trades): {st['sale_count']:,}건 "
        f"({st['sale_oldest'] or '-'} ~ {st['sale_newest'] or '-'})"
    )
    print(
        f"🔑 전월세 거래 (rent_trades): {st['rent_count']:,}건 "
        f"({st['rent_oldest'] or '-'} ~ {st['rent_newest'] or '-'})"
    )
    print(
        f"💾 예상 DB 사용량           : 약 {st['estimated_mb']:.1f} MB "
        f"(무료 한도 500 MB 대비 약 {usage_pct:.1f}%)"
    )
    print("=" * 62)

    # 가장 오래된 날짜 기준으로 다음 이어받기 시작 연월 안내
    oldest_dates = [d for d in (st["sale_oldest"], st["rent_oldest"]) if d]
    if oldest_dates:
        oldest = min(oldest_dates)  # 예: '2026-07-01'
        resume_ym = oldest[:7].replace("-", "")
        print(f"💡 이어받기 추천 명령어 (400MB 안전선 도달 시 자동 중지):")
        print(f"   python collector/main.py --mode backfill --start-ym {resume_ym} --months 36 --max-mb 400")
    print()
    return st


def collect_trades_and_rents(
    db: SupabaseRestClient,
    gu_codes: list[str],
    ymds: list[str],
    max_mb: float | None = None,
) -> None:
    """지정된 자치구와 연월 목록의 매매/전월세 실거래가를 순차적으로 수집합니다."""
    total_sales = 0
    total_rents = 0

    for ymd in ymds:
        # 안전 용량 상한(--max-mb) 검사: 무료 한도 초과 방지
        if max_mb is not None and max_mb > 0:
            st = db.get_collection_status()
            if st["estimated_mb"] >= max_mb:
                print(
                    f"\n🛑 [안전 자동 중지] 예상 DB 용량({st['estimated_mb']:.1f} MB)이 "
                    f"설정한 상한({max_mb:.0f} MB)에 도달하여 수집을 안전하게 마칩니다."
                )
                break

        print(f"\n📅 [{ymd}] 서울 {len(gu_codes)}개 자치구 실거래가 수집 시작")
        for gu_code in gu_codes:
            gu_name = SEOUL_GU_CODES[gu_code]
            try:
                sales = fetch_sale_trades_month(db, gu_code, gu_name, ymd)
                rents = fetch_rent_trades_month(db, gu_code, gu_name, ymd)
                total_sales += sales
                total_rents += rents
                print(f"  - {gu_name}({gu_code}): 매매 {sales}건, 전월세 {rents}건 저장")
            except Exception as exc:
                print(f"  ⚠️ {gu_name}({gu_code}) [{ymd}] 일시 오류로 건너뜀: {exc}")
            time.sleep(0.1)

    print(f"\n🎉 수집 완료! 총 매매 {total_sales:,}건, 전월세 {total_rents:,}건 저장되었습니다.")


def main() -> None:
    parser = argparse.ArgumentParser(description="서울 아파트 정보 및 실거래가 수집기")
    parser.add_argument(
        "--mode",
        choices=["status", "test", "daily", "backfill", "apartments", "geocode", "archive", "reprocess"],
        default="status",
        help="실행 모드 선택 (status / test / daily / backfill / apartments / geocode / archive / reprocess)",
    )
    parser.add_argument(
        "--start-year",
        type=int,
        default=2016,
        help="archive / reprocess 모드 시작 연도 (예: 2006)",
    )
    parser.add_argument(
        "--end-year",
        type=int,
        default=date.today().year,
        help="archive / reprocess 모드 종료 연도 (기본값: 올해)",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="archive 모드에서 R2에 이미 있는 파일도 API로 다시 덮어쓸지 여부",
    )
    parser.add_argument(
        "--months",
        type=int,
        default=6,
        help="backfill 모드에서 수집할 개월 수 (기본값: 6개월)",
    )
    parser.add_argument(
        "--start-ym",
        type=str,
        default=None,
        help="backfill 이어받기 시작 연월 (YYYYMM 형식, 예: 202607)",
    )
    parser.add_argument(
        "--max-mb",
        type=float,
        default=400.0,
        help="안전 용량 상한(MB). Supabase 무료 한도 500MB 기준 기본값 400MB (무제한은 0)",
    )
    args = parser.parse_args()

    # 1. 필수 환경변수 검사
    validate_config(require_kakao=False)
    db = SupabaseRestClient()

    # 2. 모드별 실행
    if args.mode == "status":
        print_status(db)

    elif args.mode == "test":
        ymds = get_ymds_from(2)
        test_ymd = ymds[1] if len(ymds) > 1 else ymds[0]
        print(f"🧪 [테스트 모드] 강남구({test_ymd}) 매매/전월세 및 좌표 변환을 테스트합니다.")
        collect_trades_and_rents(db, gu_codes=["11680"], ymds=[test_ymd])
        fill_missing_coordinates(db, limit=20)

    elif args.mode == "daily":
        ymds = get_ymds_from(2)
        print(f"🤖 [일일 자동 수집 모드] 대상 연월: {', '.join(ymds)}")
        collect_trades_and_rents(db, gu_codes=list(SEOUL_GU_CODES.keys()), ymds=ymds)
        fill_missing_coordinates(db, limit=200)
        db.refresh_analytics_views()

    elif args.mode == "backfill":
        ymds = get_ymds_from(args.months, start_ym=args.start_ym)
        print(
            f"📦 [과거 데이터 이어받기 모드] {ymds[0]} → {ymds[-1]} "
            f"(총 {len(ymds)}개월, 안전 용량 상한: {args.max_mb:.0f} MB)"
        )
        collect_trades_and_rents(
            db,
            gu_codes=list(SEOUL_GU_CODES.keys()),
            ymds=ymds,
            max_mb=args.max_mb if args.max_mb > 0 else None,
        )
        fill_missing_coordinates(db, limit=500)
        db.refresh_analytics_views()
        print_status(db)

    elif args.mode == "apartments":
        collect_all_seoul_apartments(db)
        db.refresh_analytics_views()
        print_status(db)

    elif args.mode == "geocode":
        fill_all_missing_coordinates(db)
        db.refresh_analytics_views()
        print_status(db)

    elif args.mode == "archive":
        from fetch_history_lake import archive_history_to_r2_and_supabase
        from r2_client import CloudflareR2Client

        r2 = CloudflareR2Client()
        archive_history_to_r2_and_supabase(
            db, r2, start_year=args.start_year, end_year=args.end_year, force=args.force
        )

    elif args.mode == "reprocess":
        from fetch_history_lake import reprocess_from_r2_only
        from r2_client import CloudflareR2Client

        r2 = CloudflareR2Client()
        reprocess_from_r2_only(db, r2, start_year=args.start_year, end_year=args.end_year)


if __name__ == "__main__":
    main()
