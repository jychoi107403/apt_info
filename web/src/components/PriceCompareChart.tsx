/**
 * PriceCompareChart.tsx
 * 구별 / 세대수별 / 건축연도별 / 월별 추이 4가지 관점에서
 * 매매 평균가와 전세 평균가를 나란히 비교하는 인터랙티브 그래프 컴포넌트입니다.
 */

import { useMemo, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AGE_GROUPS,
  HOUSEHOLD_GROUPS,
  toEokNumber,
  type ApartmentSummary,
  type MonthlyGuComparison,
  type ViewMode,
} from '../types/apt';

type ChartTab = 'gu' | 'household' | 'age' | 'monthly';

interface PriceCompareChartProps {
  apartments: ApartmentSummary[];
  monthlyData: MonthlyGuComparison[];
  selectedGu: string;
  viewMode: ViewMode;
}

interface GroupBarItem {
  name: string;
  매매평균: number;
  전세평균: number;
  단지수: number;
}

function aggregateByField(
  list: ApartmentSummary[],
  keyFn: (apt: ApartmentSummary) => string,
  order?: string[]
): GroupBarItem[] {
  const buckets = new Map<
    string,
    { saleSum: number; saleCnt: number; jeonseSum: number; jeonseCnt: number; count: number }
  >();

  list.forEach((apt) => {
    const key = keyFn(apt);
    const cur = buckets.get(key) || {
      saleSum: 0,
      saleCnt: 0,
      jeonseSum: 0,
      jeonseCnt: 0,
      count: 0,
    };
    cur.count += 1;
    if (apt.avg_sale_price && apt.avg_sale_price > 0) {
      cur.saleSum += apt.avg_sale_price;
      cur.saleCnt += 1;
    }
    if (apt.avg_jeonse_price && apt.avg_jeonse_price > 0) {
      cur.jeonseSum += apt.avg_jeonse_price;
      cur.jeonseCnt += 1;
    }
    buckets.set(key, cur);
  });

  const rows: GroupBarItem[] = Array.from(buckets.entries()).map(([name, b]) => ({
    name,
    매매평균: b.saleCnt > 0 ? toEokNumber(b.saleSum / b.saleCnt) : 0,
    전세평균: b.jeonseCnt > 0 ? toEokNumber(b.jeonseSum / b.jeonseCnt) : 0,
    단지수: b.count,
  }));

  if (order) {
    rows.sort((a, b) => {
      const ia = order.indexOf(a.name);
      const ib = order.indexOf(b.name);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  } else {
    rows.sort((a, b) => b.매매평균 - a.매매평균);
  }

  return rows;
}

export function PriceCompareChart({
  apartments,
  monthlyData,
  selectedGu,
  viewMode,
}: PriceCompareChartProps) {
  const [tab, setTab] = useState<ChartTab>('gu');

  const guChartData = useMemo(
    () => aggregateByField(apartments, (a) => a.gu_name).slice(0, 12),
    [apartments]
  );

  const householdChartData = useMemo(
    () => aggregateByField(apartments, (a) => a.household_group, HOUSEHOLD_GROUPS),
    [apartments]
  );

  const ageChartData = useMemo(
    () => aggregateByField(apartments, (a) => a.age_group, AGE_GROUPS),
    [apartments]
  );

  const monthlyChartData = useMemo(() => {
    const filtered =
      selectedGu === '전체'
        ? monthlyData
        : monthlyData.filter((m) => m.gu_name === selectedGu);

    const byMonth = new Map<
      string,
      { saleSum: number; saleCnt: number; jeonseSum: number; jeonseCnt: number }
    >();

    filtered.forEach((row) => {
      const cur = byMonth.get(row.year_month) || {
        saleSum: 0,
        saleCnt: 0,
        jeonseSum: 0,
        jeonseCnt: 0,
      };
      if (row.avg_sale_price) {
        cur.saleSum += row.avg_sale_price;
        cur.saleCnt += 1;
      }
      if (row.avg_jeonse_price) {
        cur.jeonseSum += row.avg_jeonse_price;
        cur.jeonseCnt += 1;
      }
      byMonth.set(row.year_month, cur);
    });

    return Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, b]) => ({
        name: ym,
        매매평균: b.saleCnt > 0 ? toEokNumber(b.saleSum / b.saleCnt) : 0,
        전세평균: b.jeonseCnt > 0 ? toEokNumber(b.jeonseSum / b.jeonseCnt) : 0,
      }));
  }, [monthlyData, selectedGu]);

  const tabs: { id: ChartTab; label: string }[] = [
    { id: 'gu', label: '구별 비교' },
    { id: 'household', label: '세대수별 비교' },
    { id: 'age', label: '건축연도별 비교' },
    { id: 'monthly', label: '월별 추이' },
  ];

  const activeBarData =
    tab === 'gu'
      ? guChartData
      : tab === 'household'
      ? householdChartData
      : ageChartData;

  return (
    <div className="flex h-[460px] flex-col rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-800">매매 vs 전세 비교 그래프 (단위: 억 원)</h2>
        </div>

        <div className="flex gap-1 rounded-lg bg-slate-100 p-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                tab === t.id
                  ? 'bg-white text-indigo-600 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 p-4">
        {tab === 'monthly' ? (
          monthlyChartData.length === 0 ? (
            <div className="flex h-full items-center justify-center text-sm text-slate-400">
              월별 추이 데이터가 아직 충분하지 않습니다.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={monthlyChartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 12, fill: '#475569' }} unit="억" />
                <Tooltip formatter={(value: number) => `${value}억 원`} />
                <Legend />
                {viewMode !== 'jeonse' && (
                  <Line
                    type="monotone"
                    dataKey="매매평균"
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                )}
                {viewMode !== 'sale' && (
                  <Line
                    type="monotone"
                    dataKey="전세평균"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 4 }}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          )
        ) : activeBarData.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">
            선택한 조건에 해당하는 아파트 데이터가 없습니다.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={activeBarData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: '#475569' }}
                interval={0}
                angle={tab === 'gu' && activeBarData.length > 6 ? -20 : 0}
                textAnchor={tab === 'gu' && activeBarData.length > 6 ? 'end' : 'middle'}
              />
              <YAxis tick={{ fontSize: 12, fill: '#475569' }} unit="억" />
              <Tooltip formatter={(value: number) => `${value}억 원`} />
              <Legend />
              {viewMode !== 'jeonse' && (
                <Bar dataKey="매매평균" fill="#4f46e5" radius={[6, 6, 0, 0]} maxBarSize={36} />
              )}
              {viewMode !== 'sale' && (
                <Bar dataKey="전세평균" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={36} />
              )}
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
