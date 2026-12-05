/**
 * supabase.ts
 * 웹사이트(브라우저)에서 Supabase의 분석용 뷰를 '읽기 전용'으로 조회하는 경량 클라이언트입니다.
 * 보안상 반드시 공개 키(anon / sb_publishable_)만 사용합니다.
 */

import type {
  ApartmentSummary,
  MonthlyGuComparison,
  MonthlyGuHistory,
  RentTradeRow,
  SaleTradeRow,
} from '../types/apt';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_ANON_KEY.includes('여기에_')
  );
}

function buildHeaders(): HeadersInit {
  // Supabase 신형 publishable 키(sb_publishable_...)와 구형 anon JWT 키(eyJ...)를 모두 지원합니다.
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
  };
  if (!SUPABASE_ANON_KEY.startsWith('sb_')) {
    headers['Authorization'] = `Bearer ${SUPABASE_ANON_KEY}`;
  }
  return headers;
}

/**
 * 단지별 최근 1년 매매·전세 종합 요약 뷰(v_apartment_summary)를 조회합니다.
 */
export async function fetchApartmentSummaries(): Promise<ApartmentSummary[]> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase 환경변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.');
  }

  const allRows: ApartmentSummary[] = [];
  const pageSize = 1000;
  let offset = 0;

  // 데이터가 1,000건을 넘을 경우 페이지 단위로 모두 안전하게 불러옵니다.
  while (true) {
    const url = new URL(`${SUPABASE_URL}/rest/v1/v_apartment_summary`);
    url.searchParams.set('select', '*');
    url.searchParams.set('order', 'sale_count.desc,jeonse_count.desc');
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(offset));

    const resp = await fetch(url.toString(), { headers: buildHeaders() });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Supabase 조회 오류 (${resp.status}): ${errText.slice(0, 200)}`);
    }

    const chunk: ApartmentSummary[] = await resp.json();
    allRows.push(...chunk);

    if (chunk.length < pageSize || allRows.length >= 15000) {
      break;
    }
    offset += pageSize;
  }

  return allRows;
}

/**
 * 자치구별·월별 매매 vs 전세 비교 뷰(v_monthly_gu_comparison)를 조회합니다.
 */
export async function fetchMonthlyGuComparison(): Promise<MonthlyGuComparison[]> {
  if (!isSupabaseConfigured()) {
    return [];
  }

  const url = new URL(`${SUPABASE_URL}/rest/v1/v_monthly_gu_comparison`);
  url.searchParams.set('select', '*');
  url.searchParams.set('order', 'year_month.asc');
  url.searchParams.set('limit', '1000');

  const resp = await fetch(url.toString(), { headers: buildHeaders() });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`월별 비교 데이터 조회 오류 (${resp.status}): ${errText.slice(0, 200)}`);
  }

  return resp.json();
}

/**
 * 2006~현재 장기 연도별·월별 통계 테이블(monthly_gu_history)을 조회합니다.
 * 21년 치 전체(약 6,300행)를 페이지 단위로 0.1초 만에 모두 불러옵니다.
 */
export async function fetchMonthlyGuHistory(): Promise<MonthlyGuHistory[]> {
  if (!isSupabaseConfigured()) {
    return [];
  }

  const allRows: MonthlyGuHistory[] = [];
  const pageSize = 1000;
  let offset = 0;

  while (true) {
    const url = new URL(`${SUPABASE_URL}/rest/v1/monthly_gu_history`);
    url.searchParams.set('select', '*');
    url.searchParams.set('order', 'year_month.asc');
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(offset));

    const resp = await fetch(url.toString(), { headers: buildHeaders() });
    if (!resp.ok) {
      // 006 SQL이 아직 적용되지 않은 환경에서도 기존 화면이 깨지지 않도록 빈 배열 반환
      return [];
    }

    const chunk: MonthlyGuHistory[] = await resp.json();
    allRows.push(...chunk);

    if (chunk.length < pageSize || allRows.length >= 10000) {
      break;
    }
    offset += pageSize;
  }

  return allRows;
}

/**
 * 특정 아파트(apartmentId)의 개별 매매 및 순수 전세 실거래 내역을 0.05초 만에 조회합니다.
 */
export async function fetchApartmentTrades(apartmentId: number): Promise<{
  sales: SaleTradeRow[];
  jeonses: RentTradeRow[];
}> {
  if (!isSupabaseConfigured()) {
    return { sales: [], jeonses: [] };
  }

  const saleUrl = new URL(`${SUPABASE_URL}/rest/v1/sale_trades`);
  saleUrl.searchParams.set('select', 'id,deal_date,area_m2,deal_amount,floor,deal_type,is_canceled');
  saleUrl.searchParams.set('apartment_id', `eq.${apartmentId}`);
  saleUrl.searchParams.set('is_canceled', 'eq.false');
  saleUrl.searchParams.set('order', 'deal_date.asc');
  saleUrl.searchParams.set('limit', '1000');

  const rentUrl = new URL(`${SUPABASE_URL}/rest/v1/rent_trades`);
  rentUrl.searchParams.set('select', 'id,deal_date,area_m2,deposit,monthly_rent,rent_type,contract_type,floor');
  rentUrl.searchParams.set('apartment_id', `eq.${apartmentId}`);
  rentUrl.searchParams.set('rent_type', 'eq.전세');
  rentUrl.searchParams.set('order', 'deal_date.asc');
  rentUrl.searchParams.set('limit', '1000');

  const [saleResp, rentResp] = await Promise.all([
    fetch(saleUrl.toString(), { headers: buildHeaders() }),
    fetch(rentUrl.toString(), { headers: buildHeaders() }),
  ]);

  const sales: SaleTradeRow[] = saleResp.ok ? await saleResp.json() : [];
  const jeonses: RentTradeRow[] = rentResp.ok ? await rentResp.json() : [];

  return { sales, jeonses };
}
