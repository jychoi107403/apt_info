/**
 * SeoulMap.tsx
 * 카카오맵(Kakao Maps JavaScript SDK + MarkerClusterer)을 이용해
 * 필터링된 서울 전체 아파트 단지를 렉 없이 부드럽게 지도에 표시합니다.
 * - 멀리서 볼 때는 구/동별 단지 수가 동그란 클러스터 숫자로 묶여 보입니다.
 * - 지도를 확대하거나 클러스터를 클릭하면 개별 아파트 마커가 펼쳐집니다.
 */

import { useEffect, useRef, useState } from 'react';
import { MapPin, AlertCircle } from 'lucide-react';
import { formatPrice, type ApartmentSummary, type ViewMode } from '../types/apt';

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    kakao?: any;
  }
}

interface SeoulMapProps {
  apartments: ApartmentSummary[];
  selectedApt: ApartmentSummary | null;
  onSelectApt: (apt: ApartmentSummary) => void;
  onOpenDetail: (apt: ApartmentSummary) => void;
  viewMode: ViewMode;
}

const KAKAO_JS_KEY = (import.meta.env.VITE_KAKAO_JS_KEY || '').trim();

export function SeoulMap({
  apartments,
  selectedApt,
  onSelectApt,
  onOpenDetail,
  viewMode,
}: SeoulMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const clustererRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markerMapRef = useRef<Map<number, any>>(new Map());
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const infoWindowRef = useRef<any>(null);

  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState<string | null>(null);

  const hasValidKey = Boolean(KAKAO_JS_KEY && !KAKAO_JS_KEY.includes('여기에_'));

  // 1. 카카오맵 SDK (+ clusterer 라이브러리) 동적 로드
  useEffect(() => {
    if (!hasValidKey) {
      setSdkError('web/.env 파일에 VITE_KAKAO_JS_KEY(카카오 JavaScript 키)를 입력하면 지도가 표시됩니다.');
      return;
    }

    if (window.kakao && window.kakao.maps && window.kakao.maps.MarkerClusterer) {
      window.kakao.maps.load(() => setSdkReady(true));
      return;
    }

    const scriptId = 'kakao-maps-sdk-clusterer';
    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => {
        window.kakao?.maps?.load(() => setSdkReady(true));
      });
      return;
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(
      KAKAO_JS_KEY
    )}&libraries=clusterer&autoload=false`;
    script.async = true;
    script.onload = () => {
      if (window.kakao && window.kakao.maps) {
        window.kakao.maps.load(() => setSdkReady(true));
      } else {
        setSdkError(
          '카카오맵 SDK 로드에 실패했습니다. 카카오 디벨로퍼스 [플랫폼 키 > JavaScript 키 > 도메인]과 [카카오맵 ON] 상태를 확인해 주세요.'
        );
      }
    };
    script.onerror = () => {
      setSdkError(
        '카카오맵 스크립트를 불러오지 못했습니다. JavaScript 키와 도메인 등록 상태를 확인해 주세요.'
      );
    };
    document.head.appendChild(script);
  }, [hasValidKey]);

  // 2. 지도 및 마커 클러스터러 최초 1회 생성
  useEffect(() => {
    if (!sdkReady || !mapContainerRef.current || mapRef.current) return;

    const { kakao } = window;
    const center = new kakao.maps.LatLng(37.5665, 126.978); // 서울 시청 중심
    const map = new kakao.maps.Map(mapContainerRef.current, {
      center,
      level: 8,
    });

    const zoomControl = new kakao.maps.ZoomControl();
    map.addControl(zoomControl, kakao.maps.ControlPosition.RIGHT);

    // 수천~1만 개 마커를 부드럽게 묶어주는 카카오맵 클러스터러 생성
    const clusterer = new kakao.maps.MarkerClusterer({
      map,
      averageCenter: true,
      minLevel: 5, // 레벨 5 이상(멀리 볼 때)은 클러스터로 묶고, 4 이하(확대 시)는 개별 마커 표시
      disableClickZoom: false,
      styles: [
        {
          width: '38px',
          height: '38px',
          background: 'rgba(79, 70, 229, 0.85)',
          borderRadius: '50%',
          color: '#fff',
          textAlign: 'center',
          fontWeight: '700',
          fontSize: '12px',
          lineHeight: '38px',
          boxShadow: '0 2px 6px rgba(15, 23, 42, 0.25)',
        },
        {
          width: '48px',
          height: '48px',
          background: 'rgba(67, 56, 202, 0.9)',
          borderRadius: '50%',
          color: '#fff',
          textAlign: 'center',
          fontWeight: '700',
          fontSize: '13px',
          lineHeight: '48px',
          boxShadow: '0 3px 8px rgba(15, 23, 42, 0.3)',
        },
        {
          width: '58px',
          height: '58px',
          background: 'rgba(49, 46, 129, 0.92)',
          borderRadius: '50%',
          color: '#fff',
          textAlign: 'center',
          fontWeight: '800',
          fontSize: '14px',
          lineHeight: '58px',
          boxShadow: '0 4px 10px rgba(15, 23, 42, 0.35)',
        },
      ],
    });

    mapRef.current = map;
    clustererRef.current = clusterer;
    infoWindowRef.current = new kakao.maps.InfoWindow({ zIndex: 10, removable: true });
  }, [sdkReady]);

  // 마커 클릭 팝업(인포윈도우) HTML 생성
  const buildInfoContent = (apt: ApartmentSummary) => {
    const saleText = formatPrice(apt.avg_sale_price);
    const jeonseText = formatPrice(apt.avg_jeonse_price);
    const ratioText = apt.jeonse_ratio_pct ? `${apt.jeonse_ratio_pct}%` : '-';
    const hhText = apt.total_households ? `${apt.total_households.toLocaleString()}세대` : '세대수 미확인';
    const yearText = apt.build_year ? `${apt.build_year}년` : '연식 미확인';

    return `
      <div style="padding:12px 14px; min-width:230px; font-family:sans-serif; line-height:1.45;">
        <div style="font-weight:700; font-size:14px; color:#0f172a; margin-bottom:2px;">
          ${apt.apt_name}
        </div>
        <div style="font-size:11px; color:#64748b; margin-bottom:8px;">
          ${apt.gu_name} ${apt.dong_name} · ${yearText} · ${hhText}
        </div>
        <div style="display:flex; flex-direction:column; gap:4px; font-size:12px;">
          ${
            viewMode !== 'jeonse'
              ? `<div><span style="color:#4f46e5; font-weight:700;">매매 평균:</span> ${saleText} <span style="color:#94a3b8;">(${apt.sale_count}건)</span></div>`
              : ''
          }
          ${
            viewMode !== 'sale'
              ? `<div><span style="color:#059669; font-weight:700;">전세 평균:</span> ${jeonseText} <span style="color:#94a3b8;">(${apt.jeonse_count}건)</span></div>`
              : ''
          }
          <div><span style="color:#d97706; font-weight:700;">전세가율:</span> ${ratioText}</div>
        </div>
      </div>
    `;
  };

  // 3. 필터링된 아파트 목록이 바뀔 때마다 비동기 청크(600개씩)로 클러스터러에 등록
  //    (11,000개 마커를 한꺼번에 생성할 때 발생하는 메인 스레드 프리징을 완전히 제거합니다)
  useEffect(() => {
    if (!sdkReady || !mapRef.current || !clustererRef.current) return;

    const { kakao } = window;
    const map = mapRef.current;
    const clusterer = clustererRef.current;

    clusterer.clear();
    markerMapRef.current.clear();
    infoWindowRef.current?.close();

    const mappable = apartments.filter(
      (a) => a.latitude !== null && a.longitude !== null
    );
    if (mappable.length === 0) return;

    // 특정 구/검색어로 좁혀졌을 때 즉시 지도 영역을 먼저 맞춤
    if (mappable.length < 3000) {
      const bounds = new kakao.maps.LatLngBounds();
      mappable.forEach((apt) => {
        bounds.extend(new kakao.maps.LatLng(apt.latitude, apt.longitude));
      });
      map.setBounds(bounds);
    } else {
      map.setCenter(new kakao.maps.LatLng(37.5665, 126.978));
      map.setLevel(8);
    }

    let cancelled = false;
    let cursor = 0;
    const chunkSize = 600;
    let rafId = 0;

    const addNextChunk = () => {
      if (cancelled) return;
      const slice = mappable.slice(cursor, cursor + chunkSize);
      if (slice.length === 0) return;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const batchMarkers: any[] = [];
      slice.forEach((apt) => {
        const pos = new kakao.maps.LatLng(apt.latitude, apt.longitude);
        const marker = new kakao.maps.Marker({
          position: pos,
          title: apt.apt_name,
        });

        kakao.maps.event.addListener(marker, 'click', () => {
          onSelectApt(apt);
          infoWindowRef.current.setContent(buildInfoContent(apt));
          infoWindowRef.current.open(map, marker);
        });

        batchMarkers.push(marker);
        markerMapRef.current.set(apt.id, marker);
      });

      clusterer.addMarkers(batchMarkers);
      cursor += chunkSize;

      if (cursor < mappable.length && !cancelled) {
        rafId = window.requestAnimationFrame(addNextChunk);
      }
    };

    rafId = window.requestAnimationFrame(addNextChunk);

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [sdkReady, apartments, viewMode]);

  // 4. 랭킹 테이블에서 아파트를 클릭했을 때 지도 확대 및 중심 이동 + 팝업 표시
  useEffect(() => {
    if (!sdkReady || !mapRef.current || !selectedApt) return;
    if (selectedApt.latitude === null || selectedApt.longitude === null) return;

    const { kakao } = window;
    const map = mapRef.current;
    const pos = new kakao.maps.LatLng(selectedApt.latitude, selectedApt.longitude);

    if (map.getLevel() > 4) {
      map.setLevel(4);
    }
    map.panTo(pos);

    const targetMarker = markerMapRef.current.get(selectedApt.id);
    if (targetMarker && infoWindowRef.current) {
      infoWindowRef.current.setContent(buildInfoContent(selectedApt));
      infoWindowRef.current.open(map, targetMarker);
    }
  }, [sdkReady, selectedApt, viewMode]);

  const mappedCount = apartments.filter(
    (a) => a.latitude !== null && a.longitude !== null
  ).length;

  return (
    <div className="flex h-[460px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-800">서울 아파트 위치 지도 (클러스터링)</h2>
        </div>
        <div className="flex items-center gap-2">
          {selectedApt && (
            <button
              type="button"
              onClick={() => onOpenDetail(selectedApt)}
              className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-bold text-white shadow-xs transition hover:bg-indigo-700"
            >
              📈 {selectedApt.apt_name} 상세 추이 보기
            </button>
          )}
          <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
            지도 표시 {mappedCount.toLocaleString()} / {apartments.length.toLocaleString()}단지
          </span>
        </div>
      </div>

      <div className="relative flex-1 bg-slate-100">
        {sdkError ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-amber-500" />
            <p className="mb-2 text-sm font-bold text-slate-800">카카오맵 설정이 필요합니다</p>
            <p className="max-w-md text-xs leading-relaxed text-slate-600">{sdkError}</p>
            <div className="mt-4 rounded-lg bg-white p-3 text-left text-xs text-slate-500 shadow-sm">
              <p className="font-semibold text-slate-700">체크 포인트:</p>
              <p>1. 카카오 디벨로퍼스 → [앱 설정 &gt; 앱 &gt; 플랫폼 키 &gt; JavaScript 키] 도메인 등록</p>
              <p>2. 카카오 디벨로퍼스 → [카카오맵] 활성화 ON 확인</p>
            </div>
          </div>
        ) : (
          <div ref={mapContainerRef} className="h-full w-full" />
        )}
      </div>
    </div>
  );
}
