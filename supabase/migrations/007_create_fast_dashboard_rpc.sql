-- ============================================================================
-- 007_create_fast_dashboard_rpc.sql
-- 목적:
--   메인 페이지 초기 로딩 시 발생하던 16회 직렬 HTTP 왕복(약 8.7초, 7.8MB)을
--   단 1회의 PostgreSQL RPC 호출(gzip 압축 약 400KB, 0.3초대)로 획기적으로 단축합니다.
-- 원리:
--   1) PostgREST의 max_rows=1000 제한을 우회하여 Materialized View와 장기 집계 데이터를
--      단 1개의 JSON 객체로 묶어 반환합니다.
--   2) 화면에 실제로 사용하는 컬럼만 프로젝션하여 페이로드 크기를 최소화합니다.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_dashboard_payload()
RETURNS JSON
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    SELECT json_build_object(
        'apartments', COALESCE((
            SELECT json_agg(t)
            FROM (
                SELECT
                    id,
                    gu_code,
                    gu_name,
                    dong_name,
                    apt_name,
                    build_year,
                    total_households,
                    latitude,
                    longitude,
                    household_group,
                    age_group,
                    avg_sale_price,
                    sale_count,
                    avg_jeonse_price,
                    jeonse_count,
                    jeonse_ratio_pct
                FROM public.mv_apartment_summary
                ORDER BY sale_count DESC, jeonse_count DESC
            ) t
        ), '[]'::json),
        'history', COALESCE((
            SELECT json_agg(h)
            FROM (
                SELECT
                    gu_code,
                    gu_name,
                    deal_year,
                    deal_month,
                    year_month,
                    sale_avg_price,
                    sale_median_price,
                    sale_avg_price_per_m2,
                    sale_count,
                    jeonse_avg_price,
                    jeonse_median_price,
                    jeonse_avg_price_per_m2,
                    jeonse_count,
                    jeonse_ratio_pct
                FROM public.monthly_gu_history
                ORDER BY year_month ASC, gu_code ASC
            ) h
        ), '[]'::json)
    );
$$;

-- 보안: 웹사이트 방문자(anon, authenticated)에게 읽기 전용 RPC 실행 권한 부여
REVOKE ALL ON FUNCTION public.get_dashboard_payload() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_dashboard_payload() TO anon, authenticated, service_role;

COMMENT ON FUNCTION public.get_dashboard_payload() IS '메인 대시보드 초기 로딩용 단일 통합 JSON 반환 RPC (16회 왕복 -> 1회 단축)';
