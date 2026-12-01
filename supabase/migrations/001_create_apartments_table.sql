-- ============================================================================
-- 001_create_apartments_table.sql
-- 목적: 서울 아파트 단지 마스터(기본 정보) 테이블 생성
-- 설명: 세대수, 건축연도, 카카오맵용 위도/경도 등 단지의 변하지 않는 기본 정보를 저장합니다.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.apartments (
    -- 내부 고유 번호 (자동 증가)
    id BIGSERIAL PRIMARY KEY,

    -- 국토교통부 공동주택 단지코드 (예: A10023456, 150세대 미만 등 미등록 단지는 NULL 가능)
    apt_code TEXT UNIQUE,

    -- 서울 자치구 법정동 5자리 코드 (예: 11680 = 강남구)
    gu_code VARCHAR(5) NOT NULL,

    -- 자치구 한글명 (예: 강남구)
    gu_name VARCHAR(20) NOT NULL,

    -- 법정동 한글명 (예: 대치동)
    dong_name VARCHAR(40) NOT NULL,

    -- 아파트 단지명 (예: 은마)
    apt_name VARCHAR(100) NOT NULL,

    -- 지번 주소 및 도로명 주소
    jibun VARCHAR(30),
    road_address TEXT,

    -- 건축연도 (예: 1979) -> 건축연도별 비교 필터의 기준
    build_year INTEGER,

    -- 총 세대수 (예: 4424) -> 가구수(세대수)별 비교 필터의 기준
    total_households INTEGER,

    -- 총 동수 및 총 주차대수 (추가 상세 정보)
    total_buildings INTEGER,
    parking_count INTEGER,

    -- 카카오맵 지도에 마커를 찍기 위한 위도(latitude)와 경도(longitude)
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,

    -- 데이터 생성 시각 및 마지막 수정 시각
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- 같은 구 + 같은 동 + 같은 이름의 아파트가 중복 저장되지 않도록 방지
    CONSTRAINT uq_apartments_gu_dong_name UNIQUE (gu_code, dong_name, apt_name)
);

-- 빠른 검색과 필터링(구별, 건축연도별, 세대수별, 지도 영역별)을 위한 인덱스 생성
CREATE INDEX IF NOT EXISTS idx_apartments_gu_code ON public.apartments (gu_code);
CREATE INDEX IF NOT EXISTS idx_apartments_build_year ON public.apartments (build_year);
CREATE INDEX IF NOT EXISTS idx_apartments_households ON public.apartments (total_households);
CREATE INDEX IF NOT EXISTS idx_apartments_coords ON public.apartments (latitude, longitude);

-- 테이블 및 컬럼 설명 추가 (Supabase 관리자 화면에서 보기 편하도록)
COMMENT ON TABLE public.apartments IS '서울 아파트 단지 마스터 정보 (세대수, 건축연도, 위치 좌표)';
