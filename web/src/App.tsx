/**
 * App.tsx
 * 서울 아파트 매매·전세 비교 분석 대시보드의 메인 화면입니다.
 * 상단 필터 -> KPI 요약 카드 -> 카카오맵 지도 & 비교 그래프 -> 랭킹 테이블 순서로 구성됩니다.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  RefreshCw,
  TrendingUp,
  Home,
  Percent,
  AlertTriangle,
  LayoutDashboard,
  ListFilter,
} from 'lucide-react';
import {
  fetchDashboardPayload,
  isSupabaseConfigured,
} from './lib/supabase';
import {
  formatPrice,
  type ApartmentSummary,
  type FilterState,
  type MonthlyGuComparison,
  type MonthlyGuHistory,
} from './types/apt';
import { FilterBar } from './components/FilterBar';
import { SeoulMap } from './components/SeoulMap';
import { PriceCompareChart } from './components/PriceCompareChart';
import { RankingTable } from './components/RankingTable';
import { TrendAnalysisPanel } from './components/TrendAnalysisPanel';
import { GuLeaderComparison } from './components/GuLeaderComparison';
import { ApartmentDetailModal } from './components/ApartmentDetailModal';
import { ApartmentDetailPage } from './components/ApartmentDetailPage';

type PageTab = 'dashboard' | 'detail_search';

const INITIAL_FILTERS: FilterState = {
  guName: '전체',
  householdGroup: '전체',
  ageGroup: '전체',
  viewMode: 'both',
  searchQuery: '',
};

export default function App() {
  const [activeTab, setActiveTab] = useState<PageTab>('dashboard');
  const [apartments, setApartments] = useState<ApartmentSummary[]>([]);
  const [historyData, setHistoryData] = useState<MonthlyGuHistory[]>([]);
  const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
  const [selectedApt, setSelectedApt] = useState<ApartmentSummary | null>(null);
  const [detailApt, setDetailApt] = useState<ApartmentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async (bypassCache = false) => {
    if (!isSupabaseConfigured()) {
      setLoading(false);
      setError('web/.env 파일에 VITE_SUPABASE_URL과 VITE_SUPABASE_ANON_KEY를 설정해 주세요.');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const payload = await fetchDashboardPayload(bypassCache);
      setApartments(payload.apartments);
      setHistoryData(payload.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : '데이터를 불러오는 중 오류가 발생했습니다.');
    } finally {
      setLoading(false);
    }
  }, []);

  // 중복 API 호출 제거: historyData를 PriceCompareChart의 월별 추이 형식으로 재사용
  const monthlyData = useMemo<MonthlyGuComparison[]>(
    () =>
      historyData.map((h) => ({
        gu_code: h.gu_code,
        gu_name: h.gu_name,
        deal_year: h.deal_year,
        deal_month: h.deal_month,
        year_month: h.year_month,
        avg_sale_price: h.sale_avg_price,
        sale_count: h.sale_count,
        avg_jeonse_price: h.jeonse_avg_price,
        jeonse_count: h.jeonse_count,
        jeonse_ratio_pct: h.jeonse_ratio_pct,
      })),
    [historyData]
  );

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // 사용자가 선택한 필터 조건에 맞는 아파트 목록 계산
  const filteredApartments = useMemo(() => {
    const q = filters.searchQuery.trim().toLowerCase();
    return apartments.filter((apt) => {
      if (filters.guName !== '전체' && apt.gu_name !== filters.guName) return false;
      if (filters.householdGroup !== '전체' && apt.household_group !== filters.householdGroup) {
        return false;
      }
      if (filters.ageGroup !== '전체' && apt.age_group !== filters.ageGroup) return false;
      if (q) {
        const hay = `${apt.apt_name} ${apt.gu_name} ${apt.dong_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [apartments, filters]);

  // 상단 KPI 요약 지표 계산
  const kpi = useMemo(() => {
    let saleSum = 0;
    let saleCnt = 0;
    let jeonseSum = 0;
    let jeonseCnt = 0;
    let ratioSum = 0;
    let ratioCnt = 0;

    filteredApartments.forEach((a) => {
      if (a.avg_sale_price) {
        saleSum += a.avg_sale_price;
        saleCnt += 1;
      }
      if (a.avg_jeonse_price) {
        jeonseSum += a.avg_jeonse_price;
        jeonseCnt += 1;
      }
      if (a.jeonse_ratio_pct) {
        ratioSum += a.jeonse_ratio_pct;
        ratioCnt += 1;
      }
    });

    return {
      count: filteredApartments.length,
      avgSale: saleCnt > 0 ? Math.round(saleSum / saleCnt) : null,
      avgJeonse: jeonseCnt > 0 ? Math.round(jeonseSum / jeonseCnt) : null,
      avgRatio: ratioCnt > 0 ? (ratioSum / ratioCnt).toFixed(1) : null,
    };
  }, [filteredApartments]);

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      {/* 상단 헤더 + 페이지 네비게이션 탭 */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                서울 아파트 실거래가 분석
              </h1>
              <p className="text-xs text-slate-500">
                자치구 · 세대수 · 건축연도별 매매 & 전세 비교 대시보드
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* 페이지 전환 탭 */}
            <nav className="flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeTab === 'dashboard'
                    ? 'bg-white text-indigo-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                종합 대시보드
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('detail_search')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeTab === 'detail_search'
                    ? 'bg-white text-indigo-600 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ListFilter className="h-3.5 w-3.5" />
                아파트 상세내역
              </button>
            </nav>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              새로고침
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 pt-5 sm:px-6">
        {activeTab === 'detail_search' ? (
          <ApartmentDetailPage onOpenDetail={setDetailApt} />
        ) : (
          <>
        {/* 에러 / 설정 안내 배너 */}
        {error && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-bold">연결 설정을 확인해 주세요</p>
              <p className="mt-0.5 text-xs leading-relaxed text-amber-800">{error}</p>
            </div>
          </div>
        )}

        {/* 통합 필터바 */}
        <FilterBar
          filters={filters}
          onChange={setFilters}
          onReset={() => setFilters(INITIAL_FILTERS)}
        />

        {/* KPI 요약 카드 4개 */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>조회된 아파트 단지</span>
              <Building2 className="h-4 w-4 text-slate-400" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-slate-900">
              {loading ? '...' : `${kpi.count.toLocaleString()}개`}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>평균 매매가</span>
              <TrendingUp className="h-4 w-4 text-indigo-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-indigo-600">
              {loading ? '...' : formatPrice(kpi.avgSale)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>평균 전세가</span>
              <Home className="h-4 w-4 text-emerald-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-emerald-600">
              {loading ? '...' : formatPrice(kpi.avgJeonse)}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
              <span>평균 전세가율</span>
              <Percent className="h-4 w-4 text-amber-500" />
            </div>
            <p className="mt-2 text-2xl font-extrabold text-amber-600">
              {loading ? '...' : kpi.avgRatio ? `${kpi.avgRatio}%` : '-'}
            </p>
          </div>
        </section>

        {/* 연도별·월별 가격 상승/하락 정밀 분석 섹션 */}
        <TrendAnalysisPanel
          historyData={historyData}
          selectedGu={filters.guName}
          viewMode={filters.viewMode}
        />

        {/* 서울 25개 구 대장 아파트 비교 섹션 */}
        <GuLeaderComparison
          apartments={apartments}
          viewMode={filters.viewMode}
          onOpenDetail={(apt) => {
            setSelectedApt(apt);
            setDetailApt(apt);
          }}
        />

        {/* 지도 + 비교 그래프 (2단 그리드) */}
        <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <SeoulMap
            apartments={filteredApartments}
            selectedApt={selectedApt}
            onSelectApt={setSelectedApt}
            onOpenDetail={setDetailApt}
            viewMode={filters.viewMode}
          />
          <PriceCompareChart
            apartments={filteredApartments}
            monthlyData={monthlyData}
            selectedGu={filters.guName}
            viewMode={filters.viewMode}
          />
        </section>

        {/* 하단 랭킹 테이블 (클릭 시 지도 이동 + 상세 추이 모달 오픈) */}
        <RankingTable
          apartments={filteredApartments}
          selectedAptId={selectedApt?.id ?? null}
          onSelectApt={(apt) => {
            setSelectedApt(apt);
            setDetailApt(apt);
          }}
        />
          </>
        )}
      </main>

      {/* 아파트 클릭 시 열리는 평형별 상세 추이 & 실거래 내역 모달 */}
      <ApartmentDetailModal
        apartment={detailApt}
        onClose={() => setDetailApt(null)}
      />
    </div>
  );
}
