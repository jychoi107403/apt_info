/**
 * ApartmentDetailModal.tsx
 * 특정 아파트를 클릭했을 때 열리는 상세 분석 팝업(모달)입니다.
 * - 전용면적(평형대)별 필터링
 * - 매매가 vs 전세가 월별 시계열 추이 그래프
 * - 최고가 / 최근 매매가 / 최근 전세가 / 전세가율 요약 카드
 * - 매매/전세 개별 실거래 내역 리스트
 */

import { useEffect, useMemo, useState } from 'react';
import { Building2, Loader2, X } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchApartmentTrades } from '../lib/supabase';
import {
  formatPrice,
  toEokNumber,
  type ApartmentSummary,
  type RentTradeRow,
  type SaleTradeRow,
} from '../types/apt';

interface ApartmentDetailModalProps {
  apartment: ApartmentSummary | null;
  onClose: () => void;
}

export function ApartmentDetailModal({
  apartment,
  onClose,
}: ApartmentDetailModalProps) {
  const [sales, setSales] = useState<SaleTradeRow[]>([]);
  const [jeonses, setJeonses] = useState<RentTradeRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedArea, setSelectedArea] = useState<string>('전체');
  const [tradeTab, setTradeTab] = useState<'sale' | 'jeonse'>('sale');

  // ESC 키로 모달 닫기
  useEffect(() => {
    if (!apartment) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [apartment, onClose]);

  // 아파트 선택 시 개별 매매·전세 실거래 내역 로드
  useEffect(() => {
    if (!apartment) return;
    let active = true;
    setLoading(true);
    setSelectedArea('전체');
    setTradeTab('sale');

    fetchApartmentTrades(apartment.id)
      .then((res) => {
        if (!active) return;
        setSales(res.sales);
        setJeonses(res.jeonses);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [apartment]);

  // 해당 단지에 실제 거래된 전용면적(정수 ㎡) 목록 (거래 많은 순 상위 8개)
  const areaOptions = useMemo(() => {
    const counts = new Map<number, number>();
    sales.forEach((s) => {
      const a = Math.round(s.area_m2);
      counts.set(a, (counts.get(a) || 0) + 1);
    });
    jeonses.forEach((j) => {
      const a = Math.round(j.area_m2);
      counts.set(a, (counts.get(a) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([area]) => area)
      .sort((a, b) => a - b);
  }, [sales, jeonses]);

  // 선택된 전용면적에 맞는 매매/전세 내역 필터링
  const filteredSales = useMemo(() => {
    if (selectedArea === '전체') return sales;
    const target = Number(selectedArea);
    return sales.filter((s) => Math.round(s.area_m2) === target);
  }, [sales, selectedArea]);

  const filteredJeonses = useMemo(() => {
    if (selectedArea === '전체') return jeonses;
    const target = Number(selectedArea);
    return jeonses.filter((j) => Math.round(j.area_m2) === target);
  }, [jeonses, selectedArea]);

  // 월별 매매 vs 전세 추이 차트 데이터 생성
  const chartData = useMemo(() => {
    const buckets = new Map<
      string,
      { saleSum: number; saleCnt: number; jeonseSum: number; jeonseCnt: number }
    >();

    filteredSales.forEach((s) => {
      const ym = s.deal_date.slice(0, 7);
      const cur = buckets.get(ym) || { saleSum: 0, saleCnt: 0, jeonseSum: 0, jeonseCnt: 0 };
      cur.saleSum += s.deal_amount;
      cur.saleCnt += 1;
      buckets.set(ym, cur);
    });

    filteredJeonses.forEach((j) => {
      const ym = j.deal_date.slice(0, 7);
      const cur = buckets.get(ym) || { saleSum: 0, saleCnt: 0, jeonseSum: 0, jeonseCnt: 0 };
      cur.jeonseSum += j.deposit;
      cur.jeonseCnt += 1;
      buckets.set(ym, cur);
    });

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, b]) => ({
        month: ym,
        매매평균: b.saleCnt > 0 ? toEokNumber(b.saleSum / b.saleCnt) : null,
        전세평균: b.jeonseCnt > 0 ? toEokNumber(b.jeonseSum / b.jeonseCnt) : null,
      }));
  }, [filteredSales, filteredJeonses]);

  // 요약 지표 계산
  const stats = useMemo(() => {
    const latestSale = filteredSales.length > 0 ? filteredSales[filteredSales.length - 1] : null;
    const maxSale =
      filteredSales.length > 0
        ? filteredSales.reduce((m, c) => (c.deal_amount > m.deal_amount ? c : m), filteredSales[0])
        : null;
    const latestJeonse =
      filteredJeonses.length > 0 ? filteredJeonses[filteredJeonses.length - 1] : null;

    const ratio =
      latestSale && latestJeonse && latestSale.deal_amount > 0
        ? ((latestJeonse.deposit / latestSale.deal_amount) * 100).toFixed(1)
        : null;

    return { latestSale, maxSale, latestJeonse, ratio };
  }, [filteredSales, filteredJeonses]);

  if (!apartment) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 모달 헤더 */}
        <div className="flex items-start justify-between border-b border-slate-100 bg-slate-50/80 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">{apartment.apt_name}</h2>
              <p className="text-xs text-slate-500">
                {apartment.gu_name} {apartment.dong_name}
                {apartment.build_year ? ` · ${apartment.build_year}년 준공` : ''}
                {apartment.total_households
                  ? ` · ${apartment.total_households.toLocaleString()}세대`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 모달 본문 */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500">
              <Loader2 className="mb-3 h-8 w-8 animate-spin text-indigo-600" />
              <p className="text-sm font-medium">해당 아파트의 실거래 추이를 불러오는 중...</p>
            </div>
          ) : (
            <>
              {/* 1. 전용면적(평형대) 선택 버튼 */}
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-bold text-slate-500">전용면적:</span>
                <button
                  type="button"
                  onClick={() => setSelectedArea('전체')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    selectedArea === '전체'
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  전체
                </button>
                {areaOptions.map((area) => {
                  const pyeong = Math.round(area / 3.3058);
                  const active = selectedArea === String(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => setSelectedArea(String(area))}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        active
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {area}㎡ <span className="opacity-75">(약 {pyeong}평)</span>
                    </button>
                  );
                })}
              </div>

              {/* 2. 요약 카드 4개 */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
                  <p className="text-xs font-semibold text-indigo-700">최근 매매 실거래</p>
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {formatPrice(stats.latestSale?.deal_amount)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {stats.latestSale
                      ? `${stats.latestSale.deal_date} · ${stats.latestSale.floor ?? '-'}층`
                      : '거래 없음'}
                  </p>
                </div>

                <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3">
                  <p className="text-xs font-semibold text-rose-700">기간 최고 매매가</p>
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {formatPrice(stats.maxSale?.deal_amount)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {stats.maxSale
                      ? `${stats.maxSale.deal_date} · ${Math.round(stats.maxSale.area_m2)}㎡`
                      : '거래 없음'}
                  </p>
                </div>

                <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
                  <p className="text-xs font-semibold text-emerald-700">최근 전세 실거래</p>
                  <p className="mt-1 text-base font-extrabold text-slate-900">
                    {formatPrice(stats.latestJeonse?.deposit)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {stats.latestJeonse
                      ? `${stats.latestJeonse.deal_date} · ${stats.latestJeonse.floor ?? '-'}층`
                      : '거래 없음'}
                  </p>
                </div>

                <div className="rounded-xl border border-amber-100 bg-amber-50/50 p-3">
                  <p className="text-xs font-semibold text-amber-700">최근 전세가율</p>
                  <p className="mt-1 text-base font-extrabold text-amber-700">
                    {stats.ratio ? `${stats.ratio}%` : '-'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    매매 {filteredSales.length}건 / 전세 {filteredJeonses.length}건
                  </p>
                </div>
              </div>

              {/* 3. 매매 vs 전세 시계열 추이 차트 */}
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="mb-3 text-xs font-bold text-slate-700">
                  월별 매매가 vs 전세가 실거래 추이 (단위: 억 원)
                </h3>
                {chartData.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    선택한 면적의 실거래 데이터가 없습니다.
                  </div>
                ) : (
                  <div className="h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                        <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="억" />
                        <Tooltip formatter={(val: number) => `${val}억 원`} />
                        <Legend wrapperStyle={{ fontSize: '12px' }} />
                        <Line
                          type="monotone"
                          dataKey="매매평균"
                          stroke="#4f46e5"
                          strokeWidth={2.5}
                          connectNulls
                          dot={{ r: 4 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="전세평균"
                          stroke="#10b981"
                          strokeWidth={2.5}
                          connectNulls
                          dot={{ r: 4 }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* 4. 최근 실거래 내역 표 */}
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2.5">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setTradeTab('sale')}
                      className={`rounded-md px-3 py-1 text-xs font-bold transition ${
                        tradeTab === 'sale'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      매매 내역 ({filteredSales.length}건)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTradeTab('jeonse')}
                      className={`rounded-md px-3 py-1 text-xs font-bold transition ${
                        tradeTab === 'jeonse'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      전세 내역 ({filteredJeonses.length}건)
                    </button>
                  </div>
                  <span className="text-[11px] text-slate-400">최신 거래순 표시</span>
                </div>

                <div className="max-h-[240px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-white text-slate-500 shadow-2xs">
                      <tr>
                        <th className="px-4 py-2">계약일</th>
                        <th className="px-4 py-2 text-right">전용면적</th>
                        <th className="px-4 py-2 text-center">층</th>
                        <th className="px-4 py-2 text-right">
                          {tradeTab === 'sale' ? '매매금액' : '전세보증금'}
                        </th>
                        <th className="px-4 py-2 text-center">구분</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {tradeTab === 'sale' ? (
                        filteredSales.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-6 text-center text-slate-400">
                              매매 거래 내역이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          [...filteredSales]
                            .reverse()
                            .slice(0, 100)
                            .map((s) => (
                              <tr key={s.id} className="hover:bg-slate-50">
                                <td className="px-4 py-2 font-medium text-slate-700">
                                  {s.deal_date}
                                </td>
                                <td className="px-4 py-2 text-right text-slate-600">
                                  {s.area_m2}㎡
                                </td>
                                <td className="px-4 py-2 text-center text-slate-600">
                                  {s.floor ?? '-'}층
                                </td>
                                <td className="px-4 py-2 text-right font-bold text-indigo-600">
                                  {formatPrice(s.deal_amount)}
                                </td>
                                <td className="px-4 py-2 text-center text-slate-500">
                                  {s.deal_type || '-'}
                                </td>
                              </tr>
                            ))
                        )
                      ) : filteredJeonses.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-6 text-center text-slate-400">
                            전세 거래 내역이 없습니다.
                          </td>
                        </tr>
                      ) : (
                        [...filteredJeonses]
                          .reverse()
                          .slice(0, 100)
                          .map((j) => (
                            <tr key={j.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2 font-medium text-slate-700">
                                {j.deal_date}
                              </td>
                              <td className="px-4 py-2 text-right text-slate-600">
                                {j.area_m2}㎡
                              </td>
                              <td className="px-4 py-2 text-center text-slate-600">
                                {j.floor ?? '-'}층
                              </td>
                              <td className="px-4 py-2 text-right font-bold text-emerald-600">
                                {formatPrice(j.deposit)}
                              </td>
                              <td className="px-4 py-2 text-center text-slate-500">
                                {j.contract_type || '전세'}
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
