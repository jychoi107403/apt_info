/**
 * TrendAnalysisPanel.tsx
 * 2006~현재 서울 아파트 장기 시계열 데이터(monthly_gu_history)를 바탕으로
 * 연도별·월별 가격 상승/하락 시점, 변곡점(최고점/최저점), 거래량 변화, 등락률(%)을
 * 직관적으로 정밀 분석하는 대시보드 패널입니다.
 */

import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarRange,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatPrice,
  toEokNumber,
  type MonthlyGuHistory,
  type ViewMode,
} from '../types/apt';

type Granularity = 'monthly' | 'yearly';
type RangeOption = 'all' | '1y' | '3y' | '5y' | '10y';
type PriceMetric = 'avg' | 'median' | 'per_m2';

interface TrendAnalysisPanelProps {
  historyData: MonthlyGuHistory[];
  selectedGu: string;
  viewMode: ViewMode;
}

interface TrendPoint {
  period: string; // "2026-11" 또는 "2026년"
  saleManwon: number | null;
  jeonseManwon: number | null;
  saleDisplay: number; // 억 단위 (또는 ㎡당 만원)
  jeonseDisplay: number;
  saleCount: number;
  jeonseCount: number;
  jeonseRatio: number | null;
  changePct: number | null; // 직전 기간 대비 매매 등락률 (%)
  changeDiff: number | null; // 직전 기간 대비 매매 증감액 (만원)
}

export function TrendAnalysisPanel({
  historyData,
  selectedGu,
  viewMode,
}: TrendAnalysisPanelProps) {
  const [granularity, setGranularity] = useState<Granularity>('monthly');
  const [range, setRange] = useState<RangeOption>('all');
  const [metric, setMetric] = useState<PriceMetric>('avg');
  const [showTable, setShowTable] = useState(false);

  const isPerM2 = metric === 'per_m2';

  // 1. 선택된 자치구 + 단위(월별/연도별) + 기간 + 지표에 맞게 시계열 집계
  const series = useMemo<TrendPoint[]>(() => {
    const guFiltered =
      selectedGu === '전체'
        ? historyData
        : historyData.filter((r) => r.gu_name === selectedGu);

    if (guFiltered.length === 0) return [];

    // 거래량 가중평균으로 서울 전체 또는 연도별 집계 (단순 평균보다 실제 시장 왜곡이 적음)
    const buckets = new Map<
      string,
      {
        saleWeighted: number;
        saleWeight: number;
        jeonseWeighted: number;
        jeonseWeight: number;
        saleCount: number;
        jeonseCount: number;
      }
    >();

    guFiltered.forEach((row) => {
      const key = granularity === 'yearly' ? `${row.deal_year}년` : row.year_month;
      const cur = buckets.get(key) || {
        saleWeighted: 0,
        saleWeight: 0,
        jeonseWeighted: 0,
        jeonseWeight: 0,
        saleCount: 0,
        jeonseCount: 0,
      };

      const saleVal =
        metric === 'avg'
          ? row.sale_avg_price
          : metric === 'median'
          ? row.sale_median_price
          : row.sale_avg_price_per_m2;

      const jeonseVal =
        metric === 'avg'
          ? row.jeonse_avg_price
          : metric === 'median'
          ? row.jeonse_median_price
          : row.jeonse_avg_price_per_m2;

      if (saleVal && row.sale_count > 0) {
        cur.saleWeighted += saleVal * row.sale_count;
        cur.saleWeight += row.sale_count;
      }
      if (jeonseVal && row.jeonse_count > 0) {
        cur.jeonseWeighted += jeonseVal * row.jeonse_count;
        cur.jeonseWeight += row.jeonse_count;
      }
      cur.saleCount += row.sale_count;
      cur.jeonseCount += row.jeonse_count;

      buckets.set(key, cur);
    });

    let sortedKeys = Array.from(buckets.keys()).sort((a, b) => a.localeCompare(b));

    // 기간 필터링
    if (range !== 'all') {
      const yearsMap: Record<Exclude<RangeOption, 'all'>, number> = {
        '1y': 1,
        '3y': 3,
        '5y': 5,
        '10y': 10,
      };
      const limitCount =
        granularity === 'yearly' ? yearsMap[range] : yearsMap[range] * 12;
      if (sortedKeys.length > limitCount) {
        sortedKeys = sortedKeys.slice(-limitCount);
      }
    }

    const points: TrendPoint[] = [];
    let prevSale: number | null = null;

    sortedKeys.forEach((period) => {
      const b = buckets.get(period)!;
      const saleManwon = b.saleWeight > 0 ? Math.round(b.saleWeighted / b.saleWeight) : null;
      const jeonseManwon =
        b.jeonseWeight > 0 ? Math.round(b.jeonseWeighted / b.jeonseWeight) : null;

      let changePct: number | null = null;
      let changeDiff: number | null = null;
      if (saleManwon !== null && prevSale !== null && prevSale > 0) {
        changeDiff = saleManwon - prevSale;
        changePct = Number((((saleManwon - prevSale) / prevSale) * 100).toFixed(2));
      }
      if (saleManwon !== null) {
        prevSale = saleManwon;
      }

      const jeonseRatio =
        saleManwon && jeonseManwon && saleManwon > 0
          ? Number(((jeonseManwon / saleManwon) * 100).toFixed(1))
          : null;

      points.push({
        period,
        saleManwon,
        jeonseManwon,
        saleDisplay: isPerM2 ? saleManwon || 0 : toEokNumber(saleManwon),
        jeonseDisplay: isPerM2 ? jeonseManwon || 0 : toEokNumber(jeonseManwon),
        saleCount: b.saleCount,
        jeonseCount: b.jeonseCount,
        jeonseRatio,
        changePct,
        changeDiff,
      });
    });

    return points;
  }, [historyData, selectedGu, granularity, range, metric, isPerM2]);

  // 2. 변곡점(최고점 / 최저점 / 최근 등락률 / 기간 누적 변동률) 계산
  const summary = useMemo(() => {
    const validSales = series.filter((p) => p.saleManwon !== null && p.saleManwon > 0);
    if (validSales.length === 0) {
      return null;
    }

    let peak = validSales[0];
    let trough = validSales[0];
    validSales.forEach((p) => {
      if ((p.saleManwon || 0) > (peak.saleManwon || 0)) peak = p;
      if ((p.saleManwon || 0) < (trough.saleManwon || 0)) trough = p;
    });

    const first = validSales[0];
    const latest = validSales[validSales.length - 1];
    const totalPct =
      first.saleManwon && latest.saleManwon && first.saleManwon > 0
        ? Number((((latest.saleManwon - first.saleManwon) / first.saleManwon) * 100).toFixed(1))
        : null;

    return {
      peak,
      trough,
      latest,
      first,
      totalPct,
    };
  }, [series]);

  const formatMetricValue = (manwon: number | null) => {
    if (manwon === null) return '-';
    return isPerM2 ? `${manwon.toLocaleString()}만/㎡` : formatPrice(manwon);
  };

  const yAxisUnit = isPerM2 ? '만' : '억';

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {/* 상단 제목 및 컨트롤 바 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2">
          <CalendarRange className="h-5 w-5 text-indigo-600" />
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              연도별 · 월별 가격 상승/하락 정밀 분석 ({selectedGu})
            </h2>
            <p className="text-xs text-slate-500">
              어느 시점에 상승했고 하락했는지 변곡점·등락률(%)·거래량을 한눈에 파악합니다
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 월별 / 연도별 전환 */}
          <div className="flex rounded-lg bg-slate-100 p-0.5">
            {(
              [
                ['monthly', '월별 추이'],
                ['yearly', '연도별 추이'],
              ] as [Granularity, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setGranularity(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  granularity === val
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* 기간 선택 */}
          <div className="flex rounded-lg bg-slate-100 p-0.5">
            {(
              [
                ['1y', '1년'],
                ['3y', '3년'],
                ['5y', '5년'],
                ['10y', '10년'],
                ['all', '전체'],
              ] as [RangeOption, string][]
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setRange(val)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  range === val
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* 지표 선택 (평균가 / 중위가 / ㎡당가) */}
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as PriceMetric)}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:border-indigo-500 focus:outline-none"
          >
            <option value="avg">매매·전세 평균가</option>
            <option value="median">중위가 (왜곡 보정)</option>
            <option value="per_m2">㎡당 가격 (평형 보정)</option>
          </select>
        </div>
      </div>

      {series.length === 0 ? (
        <div className="py-12 text-center text-sm text-slate-400">
          장기 추이 데이터(`monthly_gu_history`)가 아직 비어 있습니다.
        </div>
      ) : (
        <div className="mt-4 space-y-5">
          {/* 1. 변곡점 핵심 요약 카드 4개 */}
          {summary && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-rose-700">
                  <span>기간 최고점</span>
                  <TrendingUp className="h-4 w-4" />
                </div>
                <p className="mt-1.5 text-lg font-extrabold text-slate-900">
                  {formatMetricValue(summary.peak.saleManwon)}
                </p>
                <p className="text-xs text-rose-600">시점: {summary.peak.period}</p>
              </div>

              <div className="rounded-xl border border-blue-100 bg-blue-50/50 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-blue-700">
                  <span>기간 최저점</span>
                  <TrendingDown className="h-4 w-4" />
                </div>
                <p className="mt-1.5 text-lg font-extrabold text-slate-900">
                  {formatMetricValue(summary.trough.saleManwon)}
                </p>
                <p className="text-xs text-blue-600">시점: {summary.trough.period}</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>최근 직전 대비 ({summary.latest.period})</span>
                  {(summary.latest.changePct ?? 0) >= 0 ? (
                    <ArrowUpRight className="h-4 w-4 text-rose-500" />
                  ) : (
                    <ArrowDownRight className="h-4 w-4 text-blue-500" />
                  )}
                </div>
                <p
                  className={`mt-1.5 text-lg font-extrabold ${
                    (summary.latest.changePct ?? 0) > 0
                      ? 'text-rose-600'
                      : (summary.latest.changePct ?? 0) < 0
                      ? 'text-blue-600'
                      : 'text-slate-700'
                  }`}
                >
                  {summary.latest.changePct !== null
                    ? `${summary.latest.changePct > 0 ? '+' : ''}${summary.latest.changePct}%`
                    : '-'}
                </p>
                <p className="text-xs text-slate-500">
                  {formatMetricValue(summary.latest.saleManwon)}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>기간 전체 누적 변동률</span>
                </div>
                <p
                  className={`mt-1.5 text-lg font-extrabold ${
                    (summary.totalPct ?? 0) > 0
                      ? 'text-rose-600'
                      : (summary.totalPct ?? 0) < 0
                      ? 'text-blue-600'
                      : 'text-slate-700'
                  }`}
                >
                  {summary.totalPct !== null
                    ? `${summary.totalPct > 0 ? '+' : ''}${summary.totalPct}%`
                    : '-'}
                </p>
                <p className="text-xs text-slate-500">
                  {summary.first.period} → {summary.latest.period}
                </p>
              </div>
            </div>
          )}

          {/* 2. 가격 + 거래량 복합 차트 & 상승/하락 등락률 차트 */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* 왼쪽: 매매·전세 가격 + 거래량 복합 차트 */}
            <div className="rounded-xl border border-slate-100 bg-slate-50/40 p-4">
              <h3 className="mb-3 text-xs font-bold text-slate-700">
                ① 가격 추이 ({isPerM2 ? '만원/㎡' : '억 원'}) & 매매 거래량(건)
              </h3>
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis
                      yAxisId="price"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      unit={yAxisUnit}
                    />
                    <YAxis
                      yAxisId="vol"
                      orientation="right"
                      tick={{ fontSize: 10, fill: '#94a3b8' }}
                      unit="건"
                    />
                    <Tooltip
                      formatter={(val: number, name: string) => {
                        if (name === '매매거래량') return [`${val.toLocaleString()}건`, name];
                        return [
                          isPerM2 ? `${val.toLocaleString()}만/㎡` : `${val}억 원`,
                          name,
                        ];
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar
                      yAxisId="vol"
                      dataKey="saleCount"
                      name="매매거래량"
                      fill="#cbd5e1"
                      opacity={0.55}
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                    {viewMode !== 'jeonse' && (
                      <Line
                        yAxisId="price"
                        type="monotone"
                        dataKey="saleDisplay"
                        name="매매"
                        stroke="#4f46e5"
                        strokeWidth={2.5}
                        dot={{ r: series.length > 36 ? 0 : 3 }}
                      />
                    )}
                    {viewMode !== 'sale' && (
                      <Line
                        yAxisId="price"
                        type="monotone"
                        dataKey="jeonseDisplay"
                        name="전세"
                        stroke="#10b981"
                        strokeWidth={2}
                        dot={{ r: series.length > 36 ? 0 : 2.5 }}
                      />
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* 오른쪽: 직전 대비 상승(빨강) / 하락(파랑) 등락률 막대 차트 */}
            <div className="rounded-xl border border-slate-100 bg-slate-50/40 p-4">
              <h3 className="mb-3 text-xs font-bold text-slate-700">
                ② 직전 {granularity === 'yearly' ? '연도' : '월'} 대비 매매 등락률 (%) —{' '}
                <span className="text-rose-600">빨강: 상승 ▲</span> /{' '}
                <span className="text-blue-600">파랑: 하락 ▼</span>
              </h3>
              <div className="h-[290px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#475569' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="%" />
                    <ReferenceLine y={0} stroke="#64748b" strokeWidth={1.2} />
                    <Tooltip
                      formatter={(val: number) => [
                        `${val > 0 ? '+' : ''}${val}%`,
                        '매매 등락률',
                      ]}
                    />
                    <Bar dataKey="changePct" name="매매 등락률" radius={[4, 4, 0, 0]} maxBarSize={26}>
                      {series.map((entry) => (
                        <Cell
                          key={entry.period}
                          fill={(entry.changePct ?? 0) >= 0 ? '#ef4444' : '#3b82f6'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* 3. 상세 등락 표 (펼치기/접기 토글) */}
          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setShowTable((prev) => !prev)}
              className="text-xs font-bold text-indigo-600 hover:text-indigo-800"
            >
              {showTable
                ? '▲ 연도·월별 상세 등락 표 접기'
                : `▼ 연도·월별 상세 등락 표 펼쳐보기 (${series.length}개 구간)`}
            </button>

            {showTable && (
              <div className="mt-3 max-h-[320px] overflow-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="sticky top-0 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">시점</th>
                      <th className="px-3 py-2.5 text-right">매매가</th>
                      <th className="px-3 py-2.5 text-right">직전 대비 등락</th>
                      <th className="px-3 py-2.5 text-right">전세가</th>
                      <th className="px-3 py-2.5 text-center">전세가율</th>
                      <th className="px-3 py-2.5 text-right">매매 거래량</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[...series].reverse().map((row) => {
                      const pct = row.changePct;
                      const isUp = (pct ?? 0) > 0;
                      const isDown = (pct ?? 0) < 0;
                      return (
                        <tr key={row.period} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-bold text-slate-800">{row.period}</td>
                          <td className="px-3 py-2 text-right font-semibold text-indigo-600">
                            {formatMetricValue(row.saleManwon)}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-bold ${
                              isUp ? 'text-rose-600' : isDown ? 'text-blue-600' : 'text-slate-400'
                            }`}
                          >
                            {pct !== null
                              ? `${isUp ? '▲ +' : isDown ? '▼ ' : ''}${pct}%`
                              : '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-emerald-600">
                            {formatMetricValue(row.jeonseManwon)}
                          </td>
                          <td className="px-3 py-2 text-center text-amber-700">
                            {row.jeonseRatio ? `${row.jeonseRatio}%` : '-'}
                          </td>
                          <td className="px-3 py-2 text-right text-slate-600">
                            {row.saleCount.toLocaleString()}건
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
