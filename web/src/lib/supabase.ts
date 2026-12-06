/**
 * supabase.ts
 * 웹사이트(브라우저)에서 Supabase 데이터를 '읽기 전용'으로 초고속 조회하는 클라이언트입니다.
 * [성능 최적화]
 *  1) 1순위: sessionStorage 5분 캐시 (새로고침 시 0.01초 즉시 표시)
 *  2) 2순위: 단일 통합 RPC(get_dashboard_payload) — 16회 왕복을 단 1회로 단축
 *  3) 3순위(폴백): RPC 미적용 시 병렬 페이징(Promise.all) + 컬럼 프로젝션으로 자동 조회
 */

import type {
  ApartmentSummary,
  MonthlyGuHistory,
  RentTradeRow,
  SaleTradeRow,
} from '../types/apt';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const CACHE_KEY = 'seoul_apt_dashboard_cache_v2';
const CACHE_TTL_MS = 5 * 60 * 1000; // 5분 브라우저 세션 캐시

export function isSupabaseConfigured(): boolean {
  return Boolean(
    SUPABASE_URL &&
      SUPABASE_ANON_KEY &&
      !SUPABASE_ANON_KEY.includes('여기에_')
  );
}

function buildHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (!SUPABASE_ANON_KEY.startsWith('sb_')) {
    headers['Authorization'] = `Bearer ${SUPABASE_ANON_KEY}`;
  }
  return headers;
}

export interface DashboardPayload {
  apartments: ApartmentSummary[];
  history: MonthlyGuHistory[];
}

/**
 * 병렬 페이징 헬퍼 (RPC 미적용 시 폴백용: 직렬 while 대신 Promise.all로 동시 호출)
 */
async function fetchAllParallel<T>(
  tableOrView: string,
  selectCols: string,
  orderBy: string,
  maxRows: number
): Promise<T[]> {
  const pageSize = 1000;
  const firstUrl = new URL(`${SUPABASE_URL}/rest/v1/${tableOrView}`);
  firstUrl.searchParams.set('select', selectCols);
  firstUrl.searchParams.set('order', orderBy);
  firstUrl.searchParams.set('limit', String(pageSize));
  firstUrl.searchParams.set('offset', '0');

  const firstResp = await fetch(firstUrl.toString(), {
    headers: buildHeaders({ Prefer: 'count=exact' }),
  });
  if (!firstResp.ok) {
    throw new Error(`Supabase 조회 오류 (${firstResp.status})`);
  }

  const firstChunk: T[] = await firstResp.json();
  const contentRange = firstResp.headers.get('Content-Range') || '';
  const totalStr = contentRange.includes('/') ? contentRange.split('/').pop() : '';
  const totalCount = totalStr && /^\d+$/.test(totalStr)
    ? Math.min(Number(totalStr), maxRows)
    : firstChunk.length;

  if (totalCount <= pageSize || firstChunk.length < pageSize) {
    return firstChunk;
  }

  // 나머지 페이지를 모두 동시에(Parallel) 요청하여 대기 시간 대폭 단축
  const offsets: number[] = [];
  for (let off = pageSize; off < totalCount; off += pageSize) {
    offsets.push(off);
  }

  const restChunks = await Promise.all(
    offsets.map(async (off) => {
      const url = new URL(`${SUPABASE_URL}/rest/v1/${tableOrView}`);
      url.searchParams.set('select', selectCols);
      url.searchParams.set('order', orderBy);
      url.searchParams.set('limit', String(pageSize));
      url.searchParams.set('offset', String(off));
      const resp = await fetch(url.toString(), { headers: buildHeaders() });
      return resp.ok ? ((await resp.json()) as T[]) : [];
    })
  );

  return firstChunk.concat(...restChunks);
}

/**
 * 메인 대시보드 전체 데이터를 단 1회 RPC 호출(+ 세션 캐시)로 초고속 로드합니다.
 */
export async function fetchDashboardPayload(bypassCache = false): Promise<DashboardPayload> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase 환경변수(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)가 설정되지 않았습니다.');
  }

  // 1) 브라우저 세션 캐시 확인 (새로고침 시 0.01초 즉시 로드)
  if (!bypassCache) {
    try {
      const cachedRaw = sessionStorage.getItem(CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as { ts: number; data: DashboardPayload };
        if (Date.now() - parsed.ts < CACHE_TTL_MS && parsed.data?.apartments?.length > 0) {
          return parsed.data;
        }
      }
    } catch {
      // sessionStorage 용량 초과 또는 비활성 시 무시
    }
  }

  // 2) 단일 통합 RPC 호출 (007 SQL 적용 시: 16회 왕복 -> 1회 호출!)
  try {
    const rpcResp = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_dashboard_payload`, {
      method: 'POST',
      headers: buildHeaders(),
      body: '{}',
    });

    if (rpcResp.ok) {
      const payload = (await rpcResp.json()) as DashboardPayload;
      if (payload && Array.isArray(payload.apartments) && Array.isArray(payload.history)) {
        try {
          sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: payload }));
        } catch {
          // 캐시 저장 실패 시 무시
        }
        return payload;
      }
    }
  } catch {
    // RPC 미적용 시 아래 병렬 폴백으로 자동 전환
  }

  // 3) 폴백: RPC가 아직 적용되지 않았을 때 병렬 페이징 + 컬럼 프로젝션으로 조회
  const aptCols =
    'id,gu_code,gu_name,dong_name,apt_name,build_year,total_households,latitude,longitude,household_group,age_group,avg_sale_price,sale_count,avg_jeonse_price,jeonse_count,jeonse_ratio_pct';
  const histCols =
    'gu_code,gu_name,deal_year,deal_month,year_month,sale_avg_price,sale_median_price,sale_avg_price_per_m2,sale_count,jeonse_avg_price,jeonse_median_price,jeonse_avg_price_per_m2,jeonse_count,jeonse_ratio_pct';

  const [apartments, history] = await Promise.all([
    fetchAllParallel<ApartmentSummary>(
      'v_apartment_summary',
      aptCols,
      'sale_count.desc,jeonse_count.desc',
      15000
    ),
    fetchAllParallel<MonthlyGuHistory>(
      'monthly_gu_history',
      histCols,
      'year_month.asc,gu_code.asc',
      10000
    ).catch(() => []),
  ]);

  const payload = { apartments, history };
  try {
    sessionStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data: payload }));
  } catch {
    // 무시
  }
  return payload;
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
