-- ============================================================================
-- 003_create_rent_trades_table.sql
-- 목적: 서울 아파트 전세/월세 실거래가 테이블 생성
-- 설명: 공공데이터포털에서 수집한 전월세 실거래 내역을 저장합니다.
--       monthly_rent(월세)가 0인 경우를 '전세'로 구분해 매매가와 정확히 비교합니다.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.rent_trades (
    -- 내부 고유 번호
    id BIGSERIAL PRIMARY KEY,

    -- 중복 저장 방지용 고유 해시값 (Python에서 거래 정보를 조합해 SHA-256으로 생성)
    trade_hash TEXT NOT NULL UNIQUE,

    -- apartments(단지 마스터) 테이블과의 연결 고리
    apartment_id BIGINT REFERENCES public.apartments(id) ON DELETE SET NULL,

    -- 위치 및 아파트명
    gu_code VARCHAR(5) NOT NULL,
    gu_name VARCHAR(20) NOT NULL,
    dong_name VARCHAR(40) NOT NULL,
    apt_name VARCHAR(100) NOT NULL,
    jibun VARCHAR(30),

    -- 전용면적 (㎡ 단위)
    area_m2 NUMERIC(8, 2) NOT NULL,

    -- 보증금/전세금 (만원 단위 정수, 예: 70000 = 7억 원)
    deposit INTEGER NOT NULL,

    -- 월세 금액 (만원 단위 정수, 0이면 순수 전세)
    monthly_rent INTEGER NOT NULL DEFAULT 0,

    -- 거래 구분 ('전세' 또는 '월세')
    rent_type VARCHAR(10) NOT NULL CHECK (rent_type IN ('전세', '월세')),

    -- 계약 구분 (예: 신규, 갱신)
    contract_type VARCHAR(20),

    -- 계약 날짜 (연/월/일 및 날짜 타입)
    deal_year SMALLINT NOT NULL,
    deal_month SMALLINT NOT NULL,
    deal_day SMALLINT NOT NULL,
    deal_date DATE NOT NULL,

    -- 거래 층수 및 건축연도
    floor SMALLINT,
    build_year INTEGER,

    -- 데이터 생성 및 수정 시각
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 기간별, 구별, 전세/월세별, 단지별 빠른 조회를 위한 인덱스 생성
CREATE INDEX IF NOT EXISTS idx_rent_trades_deal_date ON public.rent_trades (deal_date DESC);
CREATE INDEX IF NOT EXISTS idx_rent_trades_gu_type_date ON public.rent_trades (gu_code, rent_type, deal_date DESC);
CREATE INDEX IF NOT EXISTS idx_rent_trades_apartment_id ON public.rent_trades (apartment_id);
CREATE INDEX IF NOT EXISTS idx_rent_trades_build_year ON public.rent_trades (build_year);
CREATE INDEX IF NOT EXISTS idx_rent_trades_area ON public.rent_trades (area_m2);

COMMENT ON TABLE public.rent_trades IS '서울 아파트 전세/월세 실거래가 내역';
