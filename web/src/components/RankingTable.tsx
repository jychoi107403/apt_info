/**
 * RankingTable.tsx
 * 필터링된 아파트 단지를 매매가 / 전세가 / 전세가율 / 거래량 기준으로 랭킹화해 보여줍니다.
 * 각 행을 클릭하면 상단 카카오맵이 해당 단지로 자동 이동합니다.
 */

import { useMemo, useState } from 'react';
import { Trophy, MapPin } from 'lucide-react';
import { formatPrice, type ApartmentSummary } from '../types/apt';

type SortKey = 'sale_desc' | 'jeonse_desc' | 'ratio_desc' | 'volume_desc';

interface RankingTableProps {
  apartments: ApartmentSummary[];
  selectedAptId: number | null;
  onSelectApt: (apt: ApartmentSummary) => void;
}

export function RankingTable({
  apartments,
  selectedAptId,
  onSelectApt,
}: RankingTableProps) {
  const [sortBy, setSortBy] = useState<SortKey>('sale_desc');

  const sortedList = useMemo(() => {
    const copy = [...apartments];
    copy.sort((a, b) => {
      if (sortBy === 'sale_desc') {
        return (b.avg_sale_price || 0) - (a.avg_sale_price || 0);
      }
      if (sortBy === 'jeonse_desc') {
        return (b.avg_jeonse_price || 0) - (a.avg_jeonse_price || 0);
      }
      if (sortBy === 'ratio_desc') {
        return (b.jeonse_ratio_pct || 0) - (a.jeonse_ratio_pct || 0);
      }
      return b.sale_count + b.jeonse_count - (a.sale_count + a.jeonse_count);
    });
    return copy.slice(0, 50);
  }, [apartments, sortBy]);

  const sortButtons: { key: SortKey; label: string }[] = [
    { key: 'sale_desc', label: '매매가 TOP' },
    { key: 'jeonse_desc', label: '전세가 TOP' },
    { key: 'ratio_desc', label: '전세가율 TOP' },
    { key: 'volume_desc', label: '거래량 TOP' },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-amber-500" />
          <h2 className="text-sm font-bold text-slate-800">
            조건별 아파트 랭킹 (상위 {sortedList.length}개 단지 · 클릭 시 지도 이동)
          </h2>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {sortButtons.map((btn) => (
            <button
              key={btn.key}
              type="button"
              onClick={() => setSortBy(btn.key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                sortBy === btn.key
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[780px] text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3 text-center">순위</th>
              <th className="px-4 py-3">단지명 / 위치</th>
              <th className="px-4 py-3 text-center">세대수</th>
              <th className="px-4 py-3 text-center">건축연도</th>
              <th className="px-4 py-3 text-right">평균 매매가</th>
              <th className="px-4 py-3 text-right">평균 전세가</th>
              <th className="px-4 py-3 text-center">전세가율</th>
              <th className="px-4 py-3 text-center">거래량 (매/전)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sortedList.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                  조건에 맞는 아파트가 없습니다. 필터를 변경해 보세요.
                </td>
              </tr>
            ) : (
              sortedList.map((apt, idx) => {
                const isSelected = apt.id === selectedAptId;
                return (
                  <tr
                    key={apt.id}
                    onClick={() => onSelectApt(apt)}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-indigo-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="px-4 py-3 text-center font-bold text-slate-500">
                      {idx < 3 ? (
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-100 text-xs text-amber-700">
                          {idx + 1}
                        </span>
                      ) : (
                        idx + 1
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                        {apt.apt_name}
                        {apt.latitude !== null && (
                          <MapPin className="h-3.5 w-3.5 text-indigo-400" />
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {apt.gu_name} {apt.dong_name}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center text-xs text-slate-600">
                      {apt.total_households ? `${apt.total_households.toLocaleString()}세대` : '-'}
                    </td>
                    <td className="px-4 py-3 text-center text-xs text-slate-600">
                      {apt.build_year ? `${apt.build_year}년` : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-indigo-600">
                      {formatPrice(apt.avg_sale_price)}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-600">
                      {formatPrice(apt.avg_jeonse_price)}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {apt.jeonse_ratio_pct ? (
                        <span className="inline-flex rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-700">
                          {apt.jeonse_ratio_pct}%
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center text-xs text-slate-600">
                      {apt.sale_count} / {apt.jeonse_count}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
