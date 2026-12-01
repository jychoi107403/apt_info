-- ============================================================================
-- 002_create_sale_trades_table.sql
-- 목적: 서울 아파트 매매 실거래가 테이블 생성
-- 설명: 공공데이터포털에서 수집한 아파트 매매 실거래 내역을 저장합니다.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.sale_trades (
    -- 내부 고유 번호
    id BIGSERIAL PRIMARY KEY,

    -- 중복 저장 방지용 고유 해시값 (Python에서 거래 정보를 조합해 SHA-256으로 생성)
    -- 같은 거래를 다시 수집하더라도 중복 행이 생기지 않고 안전하게 업데이트(Upsert)됩니다.
    trade_hash TEXT NOT NULL UNIQUE,

    -- apartments(단지 마스터) 테이블과의 연결 고리 (세대수/좌표 정보와 빠르게 결합하기 위함)
    apartment_id BIGINT REFERENCES public.apartments(id) ON DELETE SET NULL,

    -- 위치 및 아파트명
    gu_code VARCHAR(5) NOT NULL,
    gu_name VARCHAR(20) NOT NULL,
    dong_name VARCHAR(40) NOT NULL,
    apt_name VARCHAR(100) NOT NULL,
    jibun VARCHAR(30),

    -- 전용면적 (㎡ 단위, 예: 84.99)
    area_m2 NUMERIC(8, 2) NOT NULL,

    -- 거래금액 (만원 단위 정수, 예: 150000 = 15억 원)
    deal_amount INTEGER NOT NULL,

    -- 계약 날짜 (연/월/일 및 날짜 타입)
    deal_year SMALLINT NOT NULL,
    deal_month SMALLINT NOT NULL,
    deal_day SMALLINT NOT NULL,
    deal_date DATE NOT NULL,

    -- 거래 층수 및 건축연도
    floor SMALLINT,
    build_year INTEGER,

    -- 거래유형 (예: 중개거래, 직거래)
    deal_type VARCHAR(20),

    -- 거래 해제(취소) 여부 및 해제일 (실거래가 취소 반영용)
    is_canceled BOOLEAN NOT NULL DEFAULT FALSE,
    cancel_date VARCHAR(20),

    -- 데이터 생성 및 수정 시각
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 기간별, 구별, 단지별, 면적별 빠른 조회를 위한 인덱스 생성
CREATE INDEX IF NOT EXISTS idx_sale_trades_deal_date ON public.sale_trades (deal_date DESC);
CREATE INDEX IF NOT EXISTS idx_sale_trades_gu_date ON public.sale_trades (gu_code, deal_date DESC);
CREATE INDEX IF NOT EXISTS idx_sale_trades_apartment_id ON public.sale_trades (apartment_id);
CREATE INDEX IF NOT EXISTS idx_sale_trades_build_year ON public.sale_trades (build_year);
CREATE INDEX IF NOT EXISTS idx_sale_trades_area ON public.sale_trades (area_m2);
CREATE INDEX IF NOT EXISTS idx_sale_trades_canceled ON public.sale_trades (is_canceled);

COMMENT ON TABLE public.sale_trades IS '서울 아파트 매매 실거래가 내역';
