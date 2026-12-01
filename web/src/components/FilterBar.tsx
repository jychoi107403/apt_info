/**
 * FilterBar.tsx
 * 자치구, 세대수 구간, 건축연도 구간, 매매/전세 보기 모드, 단지명 검색을 제어하는 상단 필터바입니다.
 */

import { RotateCcw, Search } from 'lucide-react';
import {
  AGE_GROUPS,
  HOUSEHOLD_GROUPS,
  SEOUL_GU_LIST,
  type FilterState,
  type ViewMode,
} from '../types/apt';

interface FilterBarProps {
  filters: FilterState;
  onChange: (next: FilterState) => void;
  onReset: () => void;
}

export function FilterBar({ filters, onChange, onReset }: FilterBarProps) {
  const update = <K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    onChange({ ...filters, [key]: value });
  };

  const viewModes: { value: ViewMode; label: string }[] = [
    { value: 'both', label: '매매·전세 비교' },
    { value: 'sale', label: '매매 중심' },
    { value: 'jeonse', label: '전세 중심' },
  ];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
        {/* 1. 자치구 선택 */}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">자치구</label>
          <select
            value={filters.guName}
            onChange={(e) => update('guName', e.target.value)}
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

        {/* 2. 세대수(가구수) 구간 */}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">세대수 (가구수)</label>
          <select
            value={filters.householdGroup}
            onChange={(e) => update('householdGroup', e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
          >
            <option value="전체">전체 세대수</option>
            {HOUSEHOLD_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        {/* 3. 건축연도(연식) 구간 */}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">건축연도 (연식)</label>
          <select
            value={filters.ageGroup}
            onChange={(e) => update('ageGroup', e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
          >
            <option value="전체">전체 연식</option>
            {AGE_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>

        {/* 4. 거래유형 비교 모드 */}
        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-500">비교 모드</label>
          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {viewModes.map((m) => {
              const active = filters.viewMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  onClick={() => update('viewMode', m.value)}
                  className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 5. 아파트명 / 법정동 검색 */}
        <div className="lg:col-span-2">
          <label className="mb-1 block text-xs font-semibold text-slate-500">아파트 / 동 검색</label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={filters.searchQuery}
                onChange={(e) => update('searchQuery', e.target.value)}
                placeholder="예: 은마, 래미안, 대치동..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={onReset}
              title="필터 초기화"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              초기화
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
