/**
 * apt.ts
 * Supabase 뷰(v_apartment_summary, v_monthly_gu_comparison)에서 받아오는
 * 데이터 구조(타입)와 가격 포맷팅 도우미 함수를 정의합니다.
 */

export interface ApartmentSummary {
  id: number;
  apt_code: string | null;
  gu_code: string;
  gu_name: string;
  dong_name: string;
  apt_name: string;
  road_address: string | null;
  build_year: number | null;
  total_households: number | null;
  latitude: number | null;
  longitude: number | null;
  household_group: string;
  age_group: string;
  avg_sale_price: number | null; // 만원 단위
  max_sale_price: number | null;
  min_sale_price: number | null;
  sale_count: number;
  latest_sale_date: string | null;
  avg_jeonse_price: number | null; // 만원 단위
  max_jeonse_price: number | null;
  min_jeonse_price: number | null;
  jeonse_count: number;
  latest_jeonse_date: string | null;
  jeonse_ratio_pct: number | null; // 전세가율 (%)
}

export interface MonthlyGuComparison {
  gu_code: string;
  gu_name: string;
  deal_year: number;
  deal_month: number;
  year_month: string; // 예: "2026-11"
  avg_sale_price: number | null;
  sale_count: number;
  avg_jeonse_price: number | null;
  jeonse_count: number;
  jeonse_ratio_pct: number | null;
}

/**
 * 2006~현재 장기 월별·구별 통계 테이블(monthly_gu_history) 데이터 구조
 */
export interface MonthlyGuHistory {
  gu_code: string;
  gu_name: string;
  deal_year: number;
  deal_month: number;
  year_month: string; // 예: "2020-07"
  sale_avg_price: number | null;
  sale_median_price: number | null;
  sale_max_price: number | null;
  sale_min_price: number | null;
  sale_avg_price_per_m2: number | null;
  sale_count: number;
  jeonse_avg_price: number | null;
  jeonse_median_price: number | null;
  jeonse_avg_price_per_m2: number | null;
  jeonse_count: number;
  jeonse_ratio_pct: number | null;
}

/**
 * 개별 아파트 상세 매매 실거래 내역 (sale_trades)
 */
export interface SaleTradeRow {
  id: number;
  deal_date: string;
  area_m2: number;
  deal_amount: number;
  floor: number | null;
  deal_type: string | null;
  is_canceled: boolean;
}

/**
 * 개별 아파트 상세 전월세 실거래 내역 (rent_trades)
 */
export interface RentTradeRow {
  id: number;
  deal_date: string;
  area_m2: number;
  deposit: number;
  monthly_rent: number;
  rent_type: string;
  contract_type: string | null;
  floor: number | null;
}

export type ViewMode = 'both' | 'sale' | 'jeonse';

export interface FilterState {
  guName: string; // '전체' 또는 자치구명
  householdGroup: string; // '전체' 또는 세대수 구간
  ageGroup: string; // '전체' 또는 건축연도 구간
  viewMode: ViewMode; // 매매·전세 함께 / 매매 중심 / 전세 중심
  searchQuery: string; // 단지명 또는 법정동 검색어
}

export const SEOUL_GU_LIST = [
  '강남구', '강동구', '강북구', '강서구', '관악구',
  '광진구', '구로구', '금천구', '노원구', '도봉구',
  '동대문구', '동작구', '마포구', '서대문구', '서초구',
  '성동구', '성북구', '송파구', '양천구', '영등포구',
  '용산구', '은평구', '종로구', '중구', '중랑구',
];

export const HOUSEHOLD_GROUPS = [
  '300세대 미만',
  '300~999세대',
  '1,000세대 이상',
  '미확인',
];

export const AGE_GROUPS = [
  '5년 이하 신축',
  '6~15년 준신축',
  '16~30년 구축',
  '30년 초과 노후',
  '미확인',
];

/**
 * 만원 단위 정수를 한국 부동산 표기("15억 3,000만", "7억", "8,500만")로 변환합니다.
 */
export function formatPrice(manwon: number | null | undefined): string {
  if (manwon === null || manwon === undefined || Number.isNaN(manwon)) {
    return '-';
  }
  const rounded = Math.round(manwon);
  const eok = Math.floor(rounded / 10000);
  const rest = rounded % 10000;

  if (eok > 0 && rest > 0) {
    return `${eok}억 ${rest.toLocaleString()}만`;
  }
  if (eok > 0) {
    return `${eok}억`;
  }
  return `${rest.toLocaleString()}만`;
}

/**
 * 차트 축 표시용으로 억 단위 소수점 1자리("15.3억")로 변환합니다.
 */
export function toEokNumber(manwon: number | null | undefined): number {
  if (!manwon) return 0;
  return Number((manwon / 10000).toFixed(2));
}
