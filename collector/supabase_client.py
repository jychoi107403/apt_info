"""
supabase_client.py
Supabase REST API(PostgREST)를 직접 호출하여 데이터를 안전하게 저장하고 조회하는 모듈입니다.
외부 무거운 SDK 없이 표준 requests만 사용하므로 모든 Python 버전에서 빠르고 안정적으로 동작합니다.
"""

from typing import Any
import requests
from config import SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY


class SupabaseRestClient:
    """Supabase 데이터베이스와 통신하는 경량 클라이언트"""

    def __init__(self) -> None:
        self.base_url = f"{SUPABASE_URL}/rest/v1"
        # Supabase 신형 Secret Key(sb_secret_...)와 구형 JWT service_role 키(eyJ...)를 모두 지원합니다.
        # 신형 sb_secret_ 키는 JWT가 아니므로 Authorization: Bearer 헤더 없이 apikey 헤더만 보내야 정상 인증됩니다.
        self.headers = {
            "apikey": SUPABASE_SERVICE_ROLE_KEY,
            "Content-Type": "application/json",
        }
        if not SUPABASE_SERVICE_ROLE_KEY.startswith("sb_"):
            self.headers["Authorization"] = f"Bearer {SUPABASE_SERVICE_ROLE_KEY}"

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
            **self.headers,
            # 중복 키가 있으면 덮어쓰고(merge-duplicates), 응답 본문은 최소화(minimal)해 속도를 높입니다.
            "Prefer": "resolution=merge-duplicates,return=minimal",
        }

        for i in range(0, len(rows), batch_size):
            chunk = rows[i : i + batch_size]
            # PostgREST 배치 저장 시 모든 행의 JSON 키가 동일해야 하므로 누락된 키는 None으로 통일
            all_keys = {k for r in chunk for k in r.keys()}
            normalized_chunk = [{k: r.get(k, None) for k in all_keys} for r in chunk]
            resp = requests.post(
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
        매매/전세 실거래가를 저장할 때 apartment_id를 자동으로 연결하기 위해 사용합니다.
        """
        url = f"{self.base_url}/apartments"
        mapping: dict[tuple[str, str], int] = {}
        offset = 0
        page_size = 1000

        while True:
            resp = requests.get(
                url,
                params={
                    "select": "id,dong_name,apt_name",
                    "gu_code": f"eq.{gu_code}",
                    "limit": page_size,
                    "offset": offset,
                },
                headers=self.headers,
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
        resp = requests.get(
            url,
            params={
                "select": "apt_code",
                "gu_code": f"eq.{gu_code}",
                "total_households": "not.is.null",
                "apt_code": "not.is.null",
                "limit": 1000,
            },
            headers=self.headers,
            timeout=30,
        )
        if not resp.ok:
            return set()
        return {row["apt_code"] for row in resp.json() if row.get("apt_code")}

    def fetch_apartments_without_coords(self, limit: int = 300) -> list[dict[str, Any]]:
        """아직 위도/경도(카카오맵 좌표)가 채워지지 않은 아파트 단지를 조회합니다."""
        url = f"{self.base_url}/apartments"
        resp = requests.get(
            url,
            params={
                "select": "id,gu_name,dong_name,apt_name,jibun,road_address",
                "latitude": "is.null",
                "limit": limit,
            },
            headers=self.headers,
            timeout=30,
        )
        if not resp.ok:
            raise RuntimeError(f"[Supabase 조회 오류] {resp.status_code}: {resp.text[:200]}")
        return resp.json()

    def update_apartment_coords(self, apt_id: int, latitude: float, longitude: float) -> None:
        """특정 아파트 단지의 위도/경도 좌표를 업데이트합니다."""
        url = f"{self.base_url}/apartments"
        resp = requests.patch(
            url,
            params={"id": f"eq.{apt_id}"},
            headers={**self.headers, "Prefer": "return=minimal"},
            json={"latitude": latitude, "longitude": longitude},
            timeout=15,
        )
        if not resp.ok:
            raise RuntimeError(f"[좌표 업데이트 오류] id={apt_id}, {resp.status_code}: {resp.text[:200]}")
