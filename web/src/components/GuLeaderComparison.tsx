/**
 * GuLeaderComparison.tsx
 * 서울 25개 자치구별 '대장 아파트'를 자동 선정하여
 * 25개 구의 대장주 매매가 vs 전세가를 한눈에 비교하는 섹션입니다.
 * 대장 아파트 행을 클릭하면 해당 아파트의 상세 실거래 추이 팝업이 바로 열립니다.
 */

import { useMemo, useState } from 'react';
import { Crown, ExternalLink } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatPrice,
  SEOUL_GU_LIST,
  toEokNumber,
  type ApartmentSummary,
  type ViewMode,
} from '../types/apt';

type LeaderCriterion = 'major' | 'highest';

interface GuLeaderComparisonProps {
  apartments: ApartmentSummary[];
  viewMode: ViewMode;
  onOpenDetail: (apt: ApartmentSummary) => void;
}

export function GuLeaderComparison({
  apartments,
  viewMode,
  onOpenDetail,
}: GuLeaderComparisonProps) {
  const [criterion, setCriterion] = useState<LeaderCriterion>('major');

  // 25개 자치구별 대장 아파트 자동 선정
  const leaders = useMemo(() => {
    const byGu = new Map<string, ApartmentSummary[]>();
    apartments.forEach((apt) => {
      if (!apt.avg_sale_price || apt.avg_sale_price <= 0) return;
      const list = byGu.get(apt.gu_name) || [];
      list.push(apt);
      byGu.set(apt.gu_name, list);
    });

    const result: ApartmentSummary[] = [];

    SEOUL_GU_LIST.forEach((gu) => {
      const list = byGu.get(gu) || [];
      if (list.length === 0) return;

      let pool = list;
      if (criterion === 'major') {
        // 1순위: 500세대 이상 + 최근 1년 매매 거래 3건 이상 대단지 (나홀로 초고가 빌라 왜곡 방지)
        const major500 = list.filter(
          (a) => (a.total_households || 0) >= 500 && a.sale_count >= 3
        );
        // 2순위 폴백: 300세대 이상
        const major300 = list.filter((a) => (a.total_households || 0) >= 300);
        pool = major500.length > 0 ? major500 : major300.length > 0 ? major300 : list;
      }

      const top = pool.reduce((best, cur) =>
        (cur.avg_sale_price || 0) > (best.avg_sale_price || 0) ? cur : best
      );
      result.push(top);
    });

    return result.sort((a, b) => (b.avg_sale_price || 0) - (a.avg_sale_price || 0));
  }, [apartments, criterion]);

  const chartData = useMemo(
    () =>
      leaders.map((apt) => ({
        gu: apt.gu_name.replace('구', ''),
        fullName: `${apt.gu_name} · ${apt.apt_name}`,
        매매평균: toEokNumber(apt.avg_sale_price),
        전세평균: toEokNumber(apt.avg_jeonse_price),
      })),
    [leaders]
  );

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      {/* 헤더 + 기준 전환 버튼 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-2">
          <Crown className="h-5 w-5 text-amber-500" />
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              서울 25개 구별 대장 아파트 비교
            </h2>
            <p className="text-xs text-slate-500">
              각 자치구를 대표하는 대장 아파트의 매매·전세 시세를 비교합니다 (클릭 시 상세 추이 보기)
            </p>
          </div>
        </div>

        <div className="flex rounded-lg bg-slate-100 p-0.5">
          <button
            type="button"
            onClick={() => setCriterion('major')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              criterion === 'major'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            대단지 대장 (500세대+)
          </button>
          <button
            type="button"
            onClick={() => setCriterion('highest')}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
              criterion === 'highest'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            전체 최고가 대장
          </button>
        </div>
      </div>

      {leaders.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400">
          대장 아파트 데이터를 불러오는 중입니다.
        </div>
      ) : (
        <div className="mt-4 space-y-5">
          {/* 1. 25개 구 대장 아파트 매매 vs 전세 막대 차트 */}
          <div className="h-[300px] rounded-xl border border-slate-100 bg-slate-50/40 p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis
                  dataKey="gu"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  interval={0}
                  angle={-30}
                  textAnchor="end"
                />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="억" />
                <Tooltip
                  labelFormatter={(_label, payload) =>
                    payload && payload[0] ? payload[0].payload.fullName : ''
                  }
                  formatter={(value: number) => `${value}억 원`}
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                {viewMode !== 'jeonse' && (
                  <Bar dataKey="매매평균" fill="#4f46e5" radius={[5, 5, 0, 0]} maxBarSize={20} />
                )}
                {viewMode !== 'sale' && (
                  <Bar dataKey="전세평균" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={20} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* 2. 25개 구 대장 아파트 비교 테이블 (클릭 시 상세 추이 모달 오픈) */}
          <div className="max-h-[360px] overflow-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[740px] text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-3 py-2.5 text-center">순위</th>
                  <th className="px-3 py-2.5">자치구</th>
                  <th className="px-3 py-2.5">대장 아파트 (클릭 시 추이)</th>
                  <th className="px-3 py-2.5 text-center">세대수 / 연식</th>
                  <th className="px-3 py-2.5 text-right">평균 매매가</th>
                  <th className="px-3 py-2.5 text-right">평균 전세가</th>
                  <th className="px-3 py-2.5 text-center">전세가율</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaders.map((apt, idx) => (
                  <tr
                    key={apt.id}
                    onClick={() => onOpenDetail(apt)}
                    className="cursor-pointer transition hover:bg-indigo-50/60"
                  >
                    <td className="px-3 py-2.5 text-center font-bold text-slate-500">
                      {idx < 3 ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-100 text-[11px] text-amber-700">
                          {idx + 1}
                        </span>
                      ) : (
                        idx + 1
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-800">{apt.gu_name}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 font-bold text-indigo-700">
                        {apt.apt_name}
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </div>
                      <div className="text-[11px] text-slate-400">{apt.dong_name}</div>
                    </td>
                    <td className="px-3 py-2.5 text-center text-slate-600">
                      {apt.total_households ? `${apt.total_households.toLocaleString()}세대` : '-'}
                      {' · '}
                      {apt.build_year ? `${apt.build_year}년` : '-'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-extrabold text-indigo-600">
                      {formatPrice(apt.avg_sale_price)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-bold text-emerald-600">
                      {formatPrice(apt.avg_jeonse_price)}
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      {apt.jeonse_ratio_pct ? (
                        <span className="rounded-full bg-amber-50 px-2 py-0.5 font-bold text-amber-700">
                          {apt.jeonse_ratio_pct}%
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
