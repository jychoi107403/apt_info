"""
r2_client.py
Cloudflare R2(무료 10GB 오브젝트 스토리지)에 서울 아파트 원천 데이터를
gzip 압축 JSON 형태로 영구 보관하고 다시 꺼내오는 클라이언트입니다.
"""

import gzip
import json
from typing import Any
import boto3
from botocore.exceptions import ClientError

from config import (
    R2_ACCESS_KEY_ID,
    R2_BUCKET_NAME,
    R2_ENDPOINT_URL,
    R2_SECRET_ACCESS_KEY,
    validate_r2_config,
)


class CloudflareR2Client:
    """S3 호환 프로토콜을 통해 Cloudflare R2 버킷과 통신하는 클라이언트"""

    def __init__(self) -> None:
        validate_r2_config()
        self.bucket = R2_BUCKET_NAME
        self.s3 = boto3.client(
            service_name="s3",
            endpoint_url=R2_ENDPOINT_URL,
            aws_access_key_id=R2_ACCESS_KEY_ID,
            aws_secret_access_key=R2_SECRET_ACCESS_KEY,
            region_name="auto",
        )

    def object_exists(self, key: str) -> bool:
        """해당 경로(key)의 원천 파일이 이미 R2에 저장되어 있는지 확인합니다."""
        try:
            self.s3.head_object(Bucket=self.bucket, Key=key)
            return True
        except ClientError:
            return False

    def upload_json_gz(self, key: str, payload: Any) -> int:
        """
        파이썬 데이터를 UTF-8 JSON으로 직렬화한 뒤 gzip 압축하여 R2에 업로드합니다.
        반환값: 압축 후 업로드된 파일 크기(바이트)
        """
        raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        gz_bytes = gzip.compress(raw_bytes, compresslevel=6)
        self.s3.put_object(
            Bucket=self.bucket,
            Key=key,
            Body=gz_bytes,
            ContentType="application/json",
            ContentEncoding="gzip",
        )
        return len(gz_bytes)

    def download_json_gz(self, key: str) -> Any:
        """R2에 저장된 gzip 압축 JSON 원천 파일을 읽어 파이썬 객체로 반환합니다."""
        resp = self.s3.get_object(Bucket=self.bucket, Key=key)
        gz_bytes = resp["Body"].read()
        raw_bytes = gzip.decompress(gz_bytes)
        return json.loads(raw_bytes.decode("utf-8"))

    def list_keys(self, prefix: str = "raw/") -> list[str]:
        """R2 버킷 내 특정 접두사(prefix) 아래의 모든 파일 경로 목록을 반환합니다."""
        keys: list[str] = []
        paginator = self.s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self.bucket, Prefix=prefix):
            for obj in page.get("Contents", []):
                keys.append(obj["Key"])
        return sorted(keys)
