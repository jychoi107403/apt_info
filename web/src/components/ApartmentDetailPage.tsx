/**
 * ApartmentDetailPage.tsx
 * 「아파트 상세내역」 전용 페이지입니다.
 * - 자치구, 아파트명/동/도로명, 매매가 범위, 전세가 범위, 전세가율, 세대수, 건축연도 등
 *   세밀한 조건으로 서버 사이드 검색을 수행합니다.
 * - IntersectionObserver를 이용해 스크롤이 하단에 닿을 때마다 50개씩 자동으로 추가 로드합니다.
 * - 각 아파트 카드에서 제원, 매매가(평균/최고/최저), 전세가(평균/최고/최저), 전세가율을 확인하고
 *   클릭 시 평형별 상세 추이 모달을 바로 열 수 있습니다.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronRight,
  Home,
  Loader2,
  MapPin,
  RotateCcw,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Users,
} from 'lucide-react';
import {
  searchApartmentsPaged,
  type AptDetailSortKey,
} from '../lib/supabase';
import {
  formatPrice,
  SEOUL_GU_LIST,
  type ApartmentSummary,
} from '../types/apt';

interface ApartmentDetailPageProps {
  onOpenDetail: (apt: ApartmentSummary) => void;
}

interface SearchFormState {
  guName: string;
  keyword: string;
  minSaleEok: string;
  maxSaleEok: string;
  minJeonseEok: string;
  maxJeonseEok: string;
  minRatio: string;
  minHouseholds: string;
  minBuildYear: string;
  maxBuildYear: string;
  sortBy: AptDetailSortKey;
}

const INITIAL_FORM: SearchFormState = {
  guName: '전체',
  keyword: '',
  minSaleEok: '',
  maxSaleEok: '',
  minJeonseEok: '',
  maxJeonseEok: '',
  minRatio: '',
  minHouseholds: '',
  minBuildYear: '',
  maxBuildYear: '',
  sortBy: 'volume_desc',
};

const PAGE_SIZE = 50;

export function ApartmentDetailPage({ onOpenDetail }: ApartmentDetailPageProps) {
  const [form, setForm] = useState<SearchFormState>(INITIAL_FORM);
  const [appliedForm, setAppliedForm] = useState<SearchFormState>(INITIAL_FORM);

  const [items, setItems] = useState<ApartmentSummary[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestSeqRef = useRef(0);

  // 입력값 변경 시 350ms 디바운스로 자동 검색 반영 (타이핑 중 과다 요청 방지)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setAppliedForm(form);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [form]);

  // 1. 검색 조건이 바뀔 때마다 첫 50개(offset=0) 새로 로드
  useEffect(() => {
    const reqId = ++requestSeqRef.current;
    setLoading(true);
    setError(null);

    searchApartmentsPaged({ ...appliedForm, offset: 0, limit: PAGE_SIZE })
      .then((res) => {
        if (reqId !== requestSeqRef.current) return;
        setItems(res.items);
        setTotalCount(res.totalCount);
        setHasMore(res.hasMore);
      })
      .catch((err) => {
        if (reqId !== requestSeqRef.current) return;
        setError(err instanceof Error ? err.message : '검색 중 오류가 발생했습니다.');
      })
      .finally(() => {
        if (reqId === requestSeqRef.current) setLoading(false);
      });
  }, [appliedForm]);

  // 2. 스크롤 하단 도달 시 다음 50개 추가 로드
  const loadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return;
    const reqId = requestSeqRef.current;
    setLoadingMore(true);

    try {
      const res = await searchApartmentsPaged({
        ...appliedForm,
        offset: items.length,
        limit: PAGE_SIZE,
      });
      if (reqId !== requestSeqRef.current) return;

      setItems((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const nextUnique = res.items.filter((it) => !existingIds.has(it.id));
        return [...prev, ...nextUnique];
      });
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
    } catch (err) {
      if (reqId === requestSeqRef.current) {
        setError(err instanceof Error ? err.message : '추가 데이터를 불러오지 못했습니다.');
      }
    } finally {
      if (reqId === requestSeqRef.current) setLoadingMore(false);
    }
  }, [appliedForm, hasMore, items.length, loading, loadingMore]);

  // 3. IntersectionObserver로 무한 스크롤 감지 (하단 300px 전에 미리 다음 50개 로드)
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          loadMore();
        }
      },
      { rootMargin: '300px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  const updateField = <K extends keyof SearchFormState>(
    key: K,
    value: SearchFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleReset = () => {
    setForm(INITIAL_FORM);
    setAppliedForm(INITIAL_FORM);
  };

  return (
    <div className="space-y-5">
      {/* 1. 디테일 검색 조건 패널 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                서울 아파트 상세 검색
              </h2>
              <p className="text-xs text-slate-500">
                지역·가격대·전세가율·세대수·건축연도를 자유롭게 조합해 원하는 아파트를 찾으세요
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            조건 초기화
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {/* 자치구 */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">자치구</label>
            <select
              value={form.guName}
              onChange={(e) => updateField('guName', e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              <option value="전체">서울 전체 (25개 구)</option>
              {SEOUL_GU_LIST.map((gu) => (
                <option key={gu} value={gu}>
                  {gu}
                </option>
              ))}
            </select>
          </div>

          {/* 아파트명 / 법정동 / 도로명 검색 */}
          <div className="lg:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              아파트명 · 법정동 · 도로명주소
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={form.keyword}
                onChange={(e) => updateField('keyword', e.target.value)}
                placeholder="예: 래미안, 은마, 반포동, 올림픽로..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* 정렬 기준 */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">정렬 기준</label>
            <select
              value={form.sortBy}
              onChange={(e) => updateField('sortBy', e.target.value as AptDetailSortKey)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
            >
              <option value="volume_desc">거래량 많은 순</option>
              <option value="sale_desc">매매가 높은 순</option>
              <option value="sale_asc">매매가 낮은 순</option>
              <option value="jeonse_desc">전세가 높은 순</option>
              <option value="ratio_desc">전세가율 높은 순</option>
              <option value="households_desc">세대수 많은 순</option>
              <option value="newest">최신 준공 순</option>
            </select>
          </div>

          {/* 매매가 범위 (억) */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              평균 매매가 범위 (억 원)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="0"
                step="0.5"
                value={form.minSaleEok}
                onChange={(e) => updateField('minSaleEok', e.target.value)}
                placeholder="최소 (예: 8)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <span className="text-xs text-slate-400">~</span>
              <input
                type="number"
                min="0"
                step="0.5"
                value={form.maxSaleEok}
                onChange={(e) => updateField('maxSaleEok', e.target.value)}
                placeholder="최대 (예: 15)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* 전세가 범위 (억) */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              평균 전세가 범위 (억 원)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="0"
                step="0.5"
                value={form.minJeonseEok}
                onChange={(e) => updateField('minJeonseEok', e.target.value)}
                placeholder="최소 (예: 4)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <span className="text-xs text-slate-400">~</span>
              <input
                type="number"
                min="0"
                step="0.5"
                value={form.maxJeonseEok}
                onChange={(e) => updateField('maxJeonseEok', e.target.value)}
                placeholder="최대 (예: 9)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* 최소 세대수 & 최소 전세가율 */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              최소 세대수 / 최소 전세가율(%)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="0"
                step="100"
                value={form.minHouseholds}
                onChange={(e) => updateField('minHouseholds', e.target.value)}
                placeholder="세대수 (예: 500)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <input
                type="number"
                min="0"
                max="100"
                value={form.minRatio}
                onChange={(e) => updateField('minRatio', e.target.value)}
                placeholder="전세가율%"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          {/* 건축연도 범위 */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              건축연도 범위 (년)
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min="1960"
                max="2030"
                value={form.minBuildYear}
                onChange={(e) => updateField('minBuildYear', e.target.value)}
                placeholder="예: 2010"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
              <span className="text-xs text-slate-400">~</span>
              <input
                type="number"
                min="1960"
                max="2030"
                value={form.maxBuildYear}
                onChange={(e) => updateField('maxBuildYear', e.target.value)}
                placeholder="예: 2026"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. 검색 결과 요약 헤더 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm font-bold text-slate-700">
          검색 결과{' '}
          <span className="text-indigo-600">{totalCount.toLocaleString()}개</span> 단지 중{' '}
          <span className="text-slate-900">{items.length.toLocaleString()}개</span> 표시 중
        </p>
        <p className="text-xs text-slate-500">
          스크롤을 내리면 자동으로 50개씩 추가 로드됩니다 · 카드를 클릭하면 평형별 추이를 볼 수 있습니다
        </p>
      </div>

      {/* 에러 표시 */}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}

      {/* 3. 아파트 상세 카드 리스트 */}
      {loading ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-slate-500">
          <Loader2 className="mb-3 h-8 w-8 animate-spin text-indigo-600" />
          <p className="text-sm font-medium">조건에 맞는 아파트를 검색하는 중...</p>
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white py-16 text-center text-sm text-slate-400">
          입력하신 조건에 해당하는 아파트 단지가 없습니다. 조건을 완화해 보세요.
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((apt) => (
            <article
              key={apt.id}
              onClick={() => onOpenDetail(apt)}
              className="group cursor-pointer rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-indigo-300 hover:shadow-md"
            >
              <div className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12">
                {/* 왼쪽: 아파트 기본 제원 */}
                <div className="lg:col-span-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                      {apt.gu_name}
                    </span>
                    <h3 className="text-base font-extrabold text-slate-900 group-hover:text-indigo-700">
                      {apt.apt_name}
                    </h3>
                    {apt.jeonse_ratio_pct && (
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
                        전세가율 {apt.jeonse_ratio_pct}%
                      </span>
                    )}
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {apt.road_address || `${apt.gu_name} ${apt.dong_name}`}
                    </span>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-slate-600">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      {apt.build_year ? `${apt.build_year}년 준공 (${apt.age_group})` : '준공연도 미확인'}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-slate-600">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      {apt.total_households
                        ? `${apt.total_households.toLocaleString()}세대`
                        : '세대수 미확인'}
                    </span>
                  </div>
                </div>

                {/* 중앙: 매매가 상세 박스 */}
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3 lg:col-span-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-indigo-700">
                    <span className="inline-flex items-center gap-1">
                      <TrendingUp className="h-3.5 w-3.5" /> 매매 (최근 1년)
                    </span>
                    <span className="text-[11px] text-indigo-500">{apt.sale_count}건</span>
                  </div>
                  <p className="mt-1 text-lg font-extrabold text-indigo-700">
                    {formatPrice(apt.avg_sale_price)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {apt.min_sale_price && apt.max_sale_price
                      ? `${formatPrice(apt.min_sale_price)} ~ ${formatPrice(apt.max_sale_price)}`
                      : '매매 거래 없음'}
                  </p>
                  {apt.latest_sale_date && (
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      최근 거래일: {apt.latest_sale_date}
                    </p>
                  )}
                </div>

                {/* 우측 중앙: 전세가 상세 박스 */}
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3 lg:col-span-3">
                  <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
                    <span className="inline-flex items-center gap-1">
                      <Home className="h-3.5 w-3.5" /> 전세 (최근 1년)
                    </span>
                    <span className="text-[11px] text-emerald-600">{apt.jeonse_count}건</span>
                  </div>
                  <p className="mt-1 text-lg font-extrabold text-emerald-700">
                    {formatPrice(apt.avg_jeonse_price)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {apt.min_jeonse_price && apt.max_jeonse_price
                      ? `${formatPrice(apt.min_jeonse_price)} ~ ${formatPrice(apt.max_jeonse_price)}`
                      : '전세 거래 없음'}
                  </p>
                  {apt.latest_jeonse_date && (
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      최근 거래일: {apt.latest_jeonse_date}
                    </p>
                  )}
                </div>

                {/* 맨 우측: 상세 추이 화살표 */}
                <div className="flex items-center justify-end lg:col-span-1">
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-2 text-xs font-bold text-slate-700 transition group-hover:bg-indigo-600 group-hover:text-white">
                    <Building2 className="h-3.5 w-3.5 lg:hidden" />
                    추이
                    <ChevronRight className="h-4 w-4" />
                  </span>
                </div>
              </div>
            </article>
          ))}

          {/* 4. 무한 스크롤 센티넬 & 수동 50개 더 보기 영역 */}
          <div ref={sentinelRef} className="flex flex-col items-center justify-center py-6">
            {loadingMore ? (
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-indigo-600">
                <Loader2 className="h-5 w-5 animate-spin" />
                다음 50개 단지를 불러오는 중...
              </div>
            ) : hasMore ? (
              <button
                type="button"
                onClick={loadMore}
                className="rounded-xl border border-indigo-200 bg-white px-5 py-2.5 text-xs font-bold text-indigo-700 shadow-xs transition hover:bg-indigo-50"
              >
                50개 더 보기 ({items.length.toLocaleString()} / {totalCount.toLocaleString()})
              </button>
            ) : (
              <p className="text-xs font-medium text-slate-400">
                조건에 맞는 {totalCount.toLocaleString()}개 아파트를 모두 불러왔습니다.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
