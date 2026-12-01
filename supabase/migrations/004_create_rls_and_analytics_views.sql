-- ============================================================================
-- 004_create_rls_and_analytics_views.sql
-- 목적:
--   1) 강력한 보안 설정 (RLS: 웹사이트 방문자는 읽기 전용, 쓰기는 비밀키 가진 수집기만 허용)
--   2) 지도/그래프/랭킹 화면에서 구별·세대수별·건축연도별 매매/전세를 빠르게 비교하기 위한 분석 뷰 생성
-- ============================================================================

-- ----------------------------------------------------------------------------
-- [보안 1단계] 모든 테이블에 행 수준 보안(RLS: Row Level Security) 활성화
-- ----------------------------------------------------------------------------
ALTER TABLE public.apartments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sale_trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rent_trades ENABLE ROW LEVEL SECURITY;

-- 기존 정책이 있다면 충돌 방지를 위해 먼저 제거
DROP POLICY IF EXISTS "Public read access for apartments" ON public.apartments;
DROP POLICY IF EXISTS "Public read access for sale_trades" ON public.sale_trades;
DROP POLICY IF EXISTS "Public read access for rent_trades" ON public.rent_trades;

-- ----------------------------------------------------------------------------
-- [보안 2단계] 일반 사용자(웹사이트 방문자)에게는 '읽기(SELECT)' 권한만 허용
-- (INSERT, UPDATE, DELETE 정책을 만들지 않으므로 외부에서 데이터를 임의로 변조/삭제할 수 없습니다.
--  오직 service_role 비밀 키를 사용하는 Python 수집기만 데이터를 저장/수정할 수 있습니다.)
-- ----------------------------------------------------------------------------
CREATE POLICY "Public read access for apartments"
    ON public.apartments
    FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "Public read access for sale_trades"
    ON public.sale_trades
    FOR SELECT
    TO anon, authenticated
    USING (true);

CREATE POLICY "Public read access for rent_trades"
    ON public.rent_trades
    FOR SELECT
    TO anon, authenticated
    USING (true);

-- ----------------------------------------------------------------------------
-- [분석 뷰 1] 단지별 최근 1년 매매·전세 종합 요약 뷰 (지도 마커 & 랭킹 보드용)
-- security_invoker = true 옵션을 주어 뷰 조회 시에도 위 RLS 보안 규칙을 철저히 따르도록 설정
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_apartment_summary
WITH (security_invoker = true) AS
WITH recent_sales AS (
    -- 취소되지 않은 최근 1년간 매매 거래 집계
    SELECT
        apartment_id,
        ROUND(AVG(deal_amount))::INTEGER AS avg_sale_price,
        MAX(deal_amount) AS max_sale_price,
        MIN(deal_amount) AS min_sale_price,
        COUNT(*)::INTEGER AS sale_count,
        MAX(deal_date) AS latest_sale_date
    FROM public.sale_trades
    WHERE is_canceled = FALSE
      AND deal_date >= (CURRENT_DATE - INTERVAL '1 year')
      AND apartment_id IS NOT NULL
    GROUP BY apartment_id
),
recent_jeonses AS (
    -- 최근 1년간 순수 전세(월세=0) 거래 집계
    SELECT
        apartment_id,
        ROUND(AVG(deposit))::INTEGER AS avg_jeonse_price,
        MAX(deposit) AS max_jeonse_price,
        MIN(deposit) AS min_jeonse_price,
        COUNT(*)::INTEGER AS jeonse_count,
        MAX(deal_date) AS latest_jeonse_date
    FROM public.rent_trades
    WHERE rent_type = '전세'
      AND deal_date >= (CURRENT_DATE - INTERVAL '1 year')
      AND apartment_id IS NOT NULL
    GROUP BY apartment_id
)
SELECT
    a.id,
    a.apt_code,
    a.gu_code,
    a.gu_name,
    a.dong_name,
    a.apt_name,
    a.road_address,
    a.build_year,
    a.total_households,
    a.latitude,
    a.longitude,

    -- 세대수(가구수) 구간 라벨 자동 분류
    CASE
        WHEN a.total_households IS NULL THEN '미확인'
        WHEN a.total_households < 300 THEN '300세대 미만'
        WHEN a.total_households < 1000 THEN '300~999세대'
        ELSE '1,000세대 이상'
    END AS household_group,

    -- 건축연도(연식) 구간 라벨 자동 분류
    CASE
        WHEN a.build_year IS NULL THEN '미확인'
        WHEN (EXTRACT(YEAR FROM CURRENT_DATE) - a.build_year) <= 5 THEN '5년 이하 신축'
        WHEN (EXTRACT(YEAR FROM CURRENT_DATE) - a.build_year) <= 15 THEN '6~15년 준신축'
        WHEN (EXTRACT(YEAR FROM CURRENT_DATE) - a.build_year) <= 30 THEN '16~30년 구축'
        ELSE '30년 초과 노후'
    END AS age_group,

    -- 매매 요약
    rs.avg_sale_price,
    rs.max_sale_price,
    rs.min_sale_price,
    COALESCE(rs.sale_count, 0) AS sale_count,
    rs.latest_sale_date,

    -- 전세 요약
    rj.avg_jeonse_price,
    rj.max_jeonse_price,
    rj.min_jeonse_price,
    COALESCE(rj.jeonse_count, 0) AS jeonse_count,
    rj.latest_jeonse_date,

    -- 전세가율 (%) = (평균 전세가 / 평균 매매가) * 100
    CASE
        WHEN rs.avg_sale_price > 0 AND rj.avg_jeonse_price > 0
        THEN ROUND((rj.avg_jeonse_price::NUMERIC / rs.avg_sale_price::NUMERIC) * 100, 1)
        ELSE NULL
    END AS jeonse_ratio_pct
FROM public.apartments a
LEFT JOIN recent_sales rs ON a.id = rs.apartment_id
LEFT JOIN recent_jeonses rj ON a.id = rj.apartment_id;

-- ----------------------------------------------------------------------------
-- [분석 뷰 2] 자치구별·월별 매매 vs 전세 가격 추이 비교 뷰 (시계열 그래프용)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_monthly_gu_comparison
WITH (security_invoker = true) AS
WITH monthly_sales AS (
    SELECT
        gu_code,
        gu_name,
        deal_year,
        deal_month,
        TO_CHAR(MAKE_DATE(deal_year, deal_month, 1), 'YYYY-MM') AS year_month,
        ROUND(AVG(deal_amount))::INTEGER AS avg_sale_price,
        COUNT(*)::INTEGER AS sale_count
    FROM public.sale_trades
    WHERE is_canceled = FALSE
    GROUP BY gu_code, gu_name, deal_year, deal_month
),
monthly_jeonses AS (
    SELECT
        gu_code,
        gu_name,
        deal_year,
        deal_month,
        TO_CHAR(MAKE_DATE(deal_year, deal_month, 1), 'YYYY-MM') AS year_month,
        ROUND(AVG(deposit))::INTEGER AS avg_jeonse_price,
        COUNT(*)::INTEGER AS jeonse_count
    FROM public.rent_trades
    WHERE rent_type = '전세'
    GROUP BY gu_code, gu_name, deal_year, deal_month
)
SELECT
    COALESCE(ms.gu_code, mj.gu_code) AS gu_code,
    COALESCE(ms.gu_name, mj.gu_name) AS gu_name,
    COALESCE(ms.deal_year, mj.deal_year) AS deal_year,
    COALESCE(ms.deal_month, mj.deal_month) AS deal_month,
    COALESCE(ms.year_month, mj.year_month) AS year_month,
    ms.avg_sale_price,
    COALESCE(ms.sale_count, 0) AS sale_count,
    mj.avg_jeonse_price,
    COALESCE(mj.jeonse_count, 0) AS jeonse_count,
    CASE
        WHEN ms.avg_sale_price > 0 AND mj.avg_jeonse_price > 0
        THEN ROUND((mj.avg_jeonse_price::NUMERIC / ms.avg_sale_price::NUMERIC) * 100, 1)
        ELSE NULL
    END AS jeonse_ratio_pct
FROM monthly_sales ms
FULL OUTER JOIN monthly_jeonses mj
    ON ms.gu_code = mj.gu_code
   AND ms.deal_year = mj.deal_year
   AND ms.deal_month = mj.deal_month
ORDER BY year_month DESC, gu_code ASC;
