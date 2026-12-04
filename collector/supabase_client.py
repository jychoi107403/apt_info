"""
supabase_client.py
Supabase REST API(PostgREST)를 직접 호출하여 데이터를 안전하게 저장하고 조회하는 모듈입니다.
- requests.Session()으로 TCP/SSL 연결을 재사용하여 WinError 10054 연결 끊김을 예방합니다.
- 일시적 네트워크 오류나 5xx 서버 오류 발생 시 최대 5회 자동 재시도(Retry)합니다.
"""

import time
from typing import Any
import requests
from config import SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY


class SupabaseRestClient:
    """Supabase 데이터베이스와 통신하는 고안정성 경량 클라이언트"""

    def __init__(self) -> None:
        self.base_url = f"{SUPABASE_URL}/rest/v1"
        self.session = requests.Session()
        # Supabase 신형 Secret Key(sb_secret_...)와 구형 JWT service_role 키(eyJ...)를 모두 지원합니다.
        self.headers = {
            "apikey": SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type": "application/json",
        }
        if not SUPABASE_SERVICE_ROLE_KEY.startswith("sb_"):
            self.headers["Authorization"] = f"Bearer {SUPABASE_SERVICE_ROLE_KEY}"
        self.session.headers.update(self.headers)

    def _request_with_retry(
        self,
        method: str,
        url: str,
        max_retries: int = 5,
        timeout: int = 30,
        **kwargs: Any,
    ) -> requests.Response:
        """
        WinError 10054(원격 호스트 연결 끊김), 타임아웃, 일시적 5xx 서버 오류가 발생하면
        세션을 재정비하고 최대 5회까지 자동으로 재시도합니다.
        """
        last_exc: Exception | None = None
        for attempt in range(1, max_retries + 1):
            try:
                resp = self.session.request(method, url, timeout=timeout, **kwargs)
                if resp.status_code < 500 and resp.status_code != 429:
                    return resp
                last_exc = RuntimeError(f"HTTP {resp.status_code}: {resp.text[:200]}")
            except (requests.ConnectionError, requests.Timeout, requests.RequestException) as exc:
                last_exc = exc
                # 끊긴 소켓을 깔끔하게 닫고 새 세션을 준비합니다.
                self.session.close()
                self.session = requests.Session()
                self.session.headers.update(self.headers)

            if attempt < max_retries:
                wait_sec = attempt * 1.5
                print(f"    ↻ Supabase 연결 재시도 ({attempt}/{max_retries - 1}, {wait_sec:.1f}초 대기)...")
                time.sleep(wait_sec)

        raise RuntimeError(f"[Supabase 통신 실패 - {max_retries}회 재시도 초과] {last_exc}")

    def upsert_rows(
        self,
        table: str,
        rows: list[dict[str, Any]],
        on_conflict: str,
        batch_size: int = 300,
    ) -> int:
        """
        여러 행의 데이터를 batch_size개씩 나누어 안전하게 Upsert(없으면 추가, 있으면 갱신)합니다.
        """
        if not rows:
            return 0

        total_saved = 0
        url = f"{self.base_url}/{table}"
        headers = {
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }

        for i in range(0, len(rows), batch_size):
            chunk = rows[i : i + batch_size]
            # PostgREST 배치 저장 시 모든 행의 JSON 키가 동일해야 하므로 누락된 키는 None으로 통일
            all_keys = {k for r in chunk for k in r.keys()}
            normalized_chunk = [{k: r.get(k, None) for k in all_keys} for r in chunk]
            resp = self._request_with_retry(
                "POST",
                url,
                params={"on_conflict": on_conflict},
                headers=headers,
                json=normalized_chunk,
                timeout=30,
            )
            if not resp.ok:
                raise RuntimeError(
                    f"[Supabase 저장 오류] 테이블={table}, 상태코드={resp.status_code}, 내용={resp.text[:300]}"
                )
            total_saved += len(chunk)

        return total_saved

    def fetch_apartments_map(self, gu_code: str) -> dict[tuple[str, str], int]:
        """
        특정 자치구의 아파트 목록을 조회해 {(법정동명, 아파트명): apartment_id} 딕셔너리로 반환합니다.
        """
        url = f"{self.base_url}/apartments"
        mapping: dict[tuple[str, str], int] = {}
        offset = 0
        page_size = 1000

        while True:
            resp = self._request_with_retry(
                "GET",
                url,
                params={
                    "select": "id,dong_name,apt_name",
                    "gu_code": f"eq.{gu_code}",
                    "limit": page_size,
                    "offset": offset,
                },
                timeout=30,
            )
            if not resp.ok:
                raise RuntimeError(f"[Supabase 조회 오류] {resp.status_code}: {resp.text[:200]}")

            data = resp.json()
            if not data:
                break

            for row in data:
                key = (row["dong_name"].strip(), row["apt_name"].strip())
                mapping[key] = row["id"]

            if len(data) < page_size:
                break
            offset += page_size

        return mapping

    def fetch_filled_apt_codes(self, gu_code: str) -> set[str]:
        """특정 자치구에서 이미 세대수(total_households)가 채워진 단지코드(apt_code) 목록을 반환합니다."""
        url = f"{self.base_url}/apartments"
        resp = self._request_with_retry(
            "GET",
            url,
            params={
                "select": "apt_code",
                "gu_code": f"eq.{gu_code}",
                "total_households": "not.is.null",
                "apt_code": "not.is.null",
                "limit": 1000,
            },
            timeout=30,
        )
        if not resp.ok:
            return set()
        return {row["apt_code"] for row in resp.json() if row.get("apt_code")}

    def fetch_apartments_without_coords(self, limit: int = 300) -> list[dict[str, Any]]:
        """아직 위도/경도(카카오맵 좌표)가 채워지지 않은 아파트 단지를 조회합니다."""
        url = f"{self.base_url}/apartments"
        resp = self._request_with_retry(
            "GET",
            url,
            params={
                "select": "id,gu_name,dong_name,apt_name,jibun,road_address",
                "latitude": "is.null",
                "limit": limit,
            },
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(f"[Supabase 조회 오류] {resp.status_code}: {resp.text[:200]}")
        return resp.json()

    def update_apartment_coords(self, apt_id: int, latitude: float, longitude: float) -> None:
        """특정 아파트 단지의 위도/경도 좌표를 업데이트합니다."""
        url = f"{self.base_url}/apartments"
        resp = self._request_with_retry(
            "PATCH",
            url,
            params={"id": f"eq.{apt_id}"},
            headers={"Prefer": "return=minimal"},
            json={"latitude": latitude, "longitude": longitude},
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"[좌표 업데이트 오류] id={apt_id}, {resp.status_code}: {resp.text[:200]}")

    def get_table_count(self, table: str, extra_params: dict[str, Any] | None = None) -> int:
        """특정 테이블의 전체 행 수를 Content-Range 헤더로 0.1초 만에 정확히 조회합니다."""
        url = f"{self.base_url}/{table}"
        params = {"select": "id", "limit": 1}
        if extra_params:
            params.update(extra_params)
        resp = self._request_with_retry(
            "GET",
            url,
            params=params,
            headers={"Prefer": "count=exact"},
            timeout=20,
        )
        if not resp.ok:
            return 0
        content_range = resp.headers.get("Content-Range", "")
        if "/" in content_range:
            total_str = content_range.split("/")[-1]
            if total_str.isdigit():
                return int(total_str)
        return 0

    def get_date_range(self, table: str) -> tuple[str | None, str | None]:
        """실거래가 테이블에서 (가장 오래된 거래일, 가장 최신 거래일)을 조회합니다."""
        url = f"{self.base_url}/{table}"
        oldest_resp = self._request_with_retry(
            "GET", url, params={"select": "deal_date", "order": "deal_date.asc", "limit": 1}
        )
        newest_resp = self._request_with_retry(
            "GET", url, params={"select": "deal_date", "order": "deal_date.desc", "limit": 1}
        )
        oldest = oldest_resp.json()[0]["deal_date"] if oldest_resp.ok and oldest_resp.json() else None
        newest = newest_resp.json()[0]["deal_date"] if newest_resp.ok and newest_resp.json() else None
        return oldest, newest

    def get_collection_status(self) -> dict[str, Any]:
        """현재 Supabase에 어디까지 데이터가 수집되었는지 종합 현황을 반환합니다."""
        apt_total = self.get_table_count("apartments")
        apt_with_coords = self.get_table_count("apartments", {"latitude": "not.is.null"})
        apt_with_hh = self.get_table_count("apartments", {"total_households": "not.is.null"})

        sale_count = self.get_table_count("sale_trades")
        sale_oldest, sale_newest = self.get_date_range("sale_trades")

        rent_count = self.get_table_count("rent_trades")
        rent_oldest, rent_newest = self.get_date_range("rent_trades")

        # PostgreSQL 행 + 인덱스(해시/날짜/구코드 등) 평균 용량 추정:
        # apartments 약 1.2KB/행, sale_trades & rent_trades 약 0.95KB/행
        estimated_mb = (apt_total * 1.2 + (sale_count + rent_count) * 0.95) / 1024.0

        return {
            "apt_total": apt_total,
            "apt_with_coords": apt_with_coords,
            "apt_with_hh": apt_with_hh,
            "sale_count": sale_count,
            "sale_oldest": sale_oldest,
            "sale_newest": sale_newest,
            "rent_count": rent_count,
            "rent_oldest": rent_oldest,
            "rent_newest": rent_newest,
            "estimated_mb": round(estimated_mb, 1),
        }

    def refresh_analytics_views(self) -> None:
        """수집 완료 후 웹사이트용 초고속 요약 테이블(Materialized View)을 최신 데이터로 갱신합니다."""
        url = f"{self.base_url}/rpc/refresh_analytics_views"
        resp = self._request_with_retry("POST", url, json={}, timeout=60)
        if resp.ok:
            print("  ⚡ 웹사이트용 분석 요약 뷰(Materialized View) 최신화 완료!")
        else:
            print(f"  ℹ️ 요약 뷰 갱신 건너뜀 (005 SQL 미적용 시 정상): {resp.status_code}")
