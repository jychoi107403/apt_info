-- ============================================================================
-- 006_create_monthly_gu_history.sql
-- 목적:
--   2006년~현재(21년+ 장기) 서울 25개 자치구별·월별 아파트 매매/전세 집계 테이블 생성
--   원천 데이터는 Cloudflare R2(무료 10GB)에 영구 보관하고,
--   웹사이트에서 0.03초 만에 연도별·월별 상승/하락을 분석할 수 있도록
--   약 0.8MB 크기의 초경량 통계 요약만 Supabase에 저장합니다.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.monthly_gu_history (
    id BIGSERIAL PRIMARY KEY,

    -- 자치구 코드 및 한글명
    gu_code VARCHAR(5) NOT NULL,
    gu_name VARCHAR(20) NOT NULL,

    -- 계약 연도, 월, YYYY-MM 문자열
    deal_year SMALLINT NOT NULL,
    deal_month SMALLINT NOT NULL,
    year_month VARCHAR(7) NOT NULL,

    -- 매매 통계 (만원 단위)
    sale_avg_price INTEGER,          -- 매매 평균가
    sale_median_price INTEGER,       -- 매매 중위가 (초고가/저가 이상치 왜곡 보정)
    sale_max_price INTEGER,          -- 매매 최고가
    sale_min_price INTEGER,          -- 매매 최저가
    sale_avg_price_per_m2 INTEGER,   -- 전용면적 1㎡당 평균 매매가 (평형 차이 보정)
    sale_count INTEGER NOT NULL DEFAULT 0,

    -- 전세 통계 (순수 전세, 만원 단위)
    jeonse_avg_price INTEGER,        -- 전세 평균가
    jeonse_median_price INTEGER,     -- 전세 중위가
    jeonse_avg_price_per_m2 INTEGER, -- 전용면적 1㎡당 평균 전세가
    jeonse_count INTEGER NOT NULL DEFAULT 0,

    -- 전세가율 (%) = (전세 평균가 / 매매 평균가) * 100
    jeonse_ratio_pct NUMERIC(5, 1),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    -- 같은 자치구 + 같은 연월 중복 저장 방지
    CONSTRAINT uq_monthly_gu_history UNIQUE (gu_code, year_month)
);

-- 연도별·월별·자치구별 초고속 조회 인덱스
CREATE INDEX IF NOT EXISTS idx_monthly_gu_history_ym ON public.monthly_gu_history (year_month);
CREATE INDEX IF NOT EXISTS idx_monthly_gu_history_gu_ym ON public.monthly_gu_history (gu_name, year_month);
CREATE INDEX IF NOT EXISTS idx_monthly_gu_history_year ON public.monthly_gu_history (deal_year);

-- ----------------------------------------------------------------------------
-- [보안] 행 수준 보안(RLS): 웹사이트 방문자는 읽기(SELECT)만 허용
-- ----------------------------------------------------------------------------
ALTER TABLE public.monthly_gu_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read access for monthly_gu_history" ON public.monthly_gu_history;
CREATE POLICY "Public read access for monthly_gu_history"
    ON public.monthly_gu_history
    FOR SELECT
    TO anon, authenticated
    USING (true);

GRANT SELECT ON public.monthly_gu_history TO anon, authenticated;

COMMENT ON TABLE public.monthly_gu_history IS '2006~현재 서울 25개 구별·월별 아파트 매매/전세 장기 통계 요약 (Cloudflare R2 원천 연동)';

-- ----------------------------------------------------------------------------
-- [보너스] 현재 Supabase에 이미 수집된 2025-05~현재 데이터를 즉시 초기 반영
-- ----------------------------------------------------------------------------
WITH s AS (
    SELECT
        gu_code,
        gu_name,
        deal_year,
        deal_month,
        TO_CHAR(MAKE_DATE(deal_year, deal_month, 1), 'YYYY-MM') AS year_month,
        ROUND(AVG(deal_amount))::INTEGER AS sale_avg_price,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY deal_amount))::INTEGER AS sale_median_price,
        MAX(deal_amount) AS sale_max_price,
        MIN(deal_amount) AS sale_min_price,
        ROUND(AVG(CASE WHEN area_m2 > 0 THEN deal_amount / area_m2 END))::INTEGER AS sale_avg_price_per_m2,
        COUNT(*)::INTEGER AS sale_count
    FROM public.sale_trades
    WHERE is_canceled = FALSE
    GROUP BY gu_code, gu_name, deal_year, deal_month
),
r AS (
    SELECT
        gu_code,
        gu_name,
        deal_year,
        deal_month,
        TO_CHAR(MAKE_DATE(deal_year, deal_month, 1), 'YYYY-MM') AS year_month,
        ROUND(AVG(deposit))::INTEGER AS jeonse_avg_price,
        ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY deposit))::INTEGER AS jeonse_median_price,
        ROUND(AVG(CASE WHEN area_m2 > 0 THEN deposit / area_m2 END))::INTEGER AS jeonse_avg_price_per_m2,
        COUNT(*)::INTEGER AS jeonse_count
    FROM public.rent_trades
    WHERE rent_type = '전세'
    GROUP BY gu_code, gu_name, deal_year, deal_month
)
INSERT INTO public.monthly_gu_history (
    gu_code, gu_name, deal_year, deal_month, year_month,
    sale_avg_price, sale_median_price, sale_max_price, sale_min_price, sale_avg_price_per_m2, sale_count,
    jeonse_avg_price, jeonse_median_price, jeonse_avg_price_per_m2, jeonse_count, jeonse_ratio_pct
)
SELECT
    COALESCE(s.gu_code, r.gu_code),
    COALESCE(s.gu_name, r.gu_name),
    COALESCE(s.deal_year, r.deal_year),
    COALESCE(s.deal_month, r.deal_month),
    COALESCE(s.year_month, r.year_month),
    s.sale_avg_price,
    s.sale_median_price,
    s.sale_max_price,
    s.sale_min_price,
    s.sale_avg_price_per_m2,
    COALESCE(s.sale_count, 0),
    r.jeonse_avg_price,
    r.jeonse_median_price,
    r.jeonse_avg_price_per_m2,
    COALESCE(r.jeonse_count, 0),
    CASE
        WHEN s.sale_avg_price > 0 AND r.jeonse_avg_price > 0
        THEN ROUND((r.jeonse_avg_price::NUMERIC / s.sale_avg_price::NUMERIC) * 100, 1)
        ELSE NULL
    END
FROM s
FULL OUTER JOIN r
    ON s.gu_code = r.gu_code
   AND s.year_month = r.year_month
ON CONFLICT (gu_code, year_month) DO UPDATE SET
    sale_avg_price = EXCLUDED.sale_avg_price,
    sale_median_price = EXCLUDED.sale_median_price,
    sale_max_price = EXCLUDED.sale_max_price,
    sale_min_price = EXCLUDED.sale_min_price,
    sale_avg_price_per_m2 = EXCLUDED.sale_avg_price_per_m2,
    sale_count = EXCLUDED.sale_count,
    jeonse_avg_price = EXCLUDED.jeonse_avg_price,
    jeonse_median_price = EXCLUDED.jeonse_median_price,
    jeonse_avg_price_per_m2 = EXCLUDED.jeonse_avg_price_per_m2,
    jeonse_count = EXCLUDED.jeonse_count,
    jeonse_ratio_pct = EXCLUDED.jeonse_ratio_pct,
    updated_at = NOW();
