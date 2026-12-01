/**
 * SeoulMap.tsx
 * 카카오맵(Kakao Maps JavaScript SDK)을 이용해 필터링된 서울 아파트 단지를 지도에 표시합니다.
 * 마커를 클릭하면 평균 매매가, 평균 전세가, 전세가율, 세대수, 건축연도를 바로 확인할 수 있습니다.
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
  viewMode: ViewMode;
}

const KAKAO_JS_KEY = (import.meta.env.VITE_KAKAO_JS_KEY || '').trim();

export function SeoulMap({
  apartments,
  selectedApt,
  onSelectApt,
  viewMode,
}: SeoulMapProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mapRef = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const markersRef = useRef<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const infoWindowRef = useRef<any>(null);

  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState<string | null>(null);

  const hasValidKey = Boolean(KAKAO_JS_KEY && !KAKAO_JS_KEY.includes('여기에_'));

  // 1. 카카오맵 SDK 스크립트 동적 로드
  useEffect(() => {
    if (!hasValidKey) {
      setSdkError('web/.env 파일에 VITE_KAKAO_JS_KEY(카카오 JavaScript 키)를 입력하면 지도가 표시됩니다.');
      return;
    }

    if (window.kakao && window.kakao.maps) {
      window.kakao.maps.load(() => setSdkReady(true));
      return;
    }

    const scriptId = 'kakao-maps-sdk';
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
    )}&autoload=false`;
    script.async = true;
    script.onload = () => {
      if (window.kakao && window.kakao.maps) {
        window.kakao.maps.load(() => setSdkReady(true));
      } else {
        setSdkError(
          '카카오맵 SDK 로드에 실패했습니다. 카카오 디벨로퍼스 [플랫폼 > Web]에 현재 도메인(예: http://localhost:5173)이 등록되어 있고, [카카오맵]이 ON인지 확인해 주세요.'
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

  // 2. 지도 객체 최초 1회 생성 (서울 시청 기준)
  useEffect(() => {
    if (!sdkReady || !mapContainerRef.current || mapRef.current) return;

    const { kakao } = window;
    const center = new kakao.maps.LatLng(37.5172, 127.0473); // 강남/서울 중심부
    const map = new kakao.maps.Map(mapContainerRef.current, {
      center,
      level: 7,
    });

    const zoomControl = new kakao.maps.ZoomControl();
    map.addControl(zoomControl, kakao.maps.ControlPosition.RIGHT);

    mapRef.current = map;
    infoWindowRef.current = new kakao.maps.InfoWindow({ zIndex: 10, removable: true });
  }, [sdkReady]);

  // 팝업 HTML 생성 헬퍼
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

  // 3. 필터링된 아파트 목록이 바뀔 때마다 마커 갱신
  useEffect(() => {
    if (!sdkReady || !mapRef.current) return;

    const { kakao } = window;
    const map = mapRef.current;

    // 기존 마커 정리
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];
    infoWindowRef.current?.close();

    // 좌표가 있는 단지만 추려서 최대 250개 표시 (브라우저 쾌적함 유지)
    const mappable = apartments
      .filter((a) => a.latitude !== null && a.longitude !== null)
      .slice(0, 250);

    if (mappable.length === 0) return;

    const bounds = new kakao.maps.LatLngBounds();

    mappable.forEach((apt) => {
      const pos = new kakao.maps.LatLng(apt.latitude, apt.longitude);
      bounds.extend(pos);

      const marker = new kakao.maps.Marker({
        position: pos,
        title: apt.apt_name,
      });
      marker.setMap(map);

      kakao.maps.event.addListener(marker, 'click', () => {
        onSelectApt(apt);
        infoWindowRef.current.setContent(buildInfoContent(apt));
        infoWindowRef.current.open(map, marker);
      });

      markersRef.current.push(marker);
    });

    // 검색된 단지가 있을 때 지도가 해당 영역을 잘 보여주도록 자동 맞춤
    map.setBounds(bounds);
  }, [sdkReady, apartments, viewMode]);

  // 4. 랭킹 테이블에서 아파트를 클릭했을 때 지도 중심 이동 + 팝업 표시
  useEffect(() => {
    if (!sdkReady || !mapRef.current || !selectedApt) return;
    if (selectedApt.latitude === null || selectedApt.longitude === null) return;

    const { kakao } = window;
    const map = mapRef.current;
    const pos = new kakao.maps.LatLng(selectedApt.latitude, selectedApt.longitude);
    map.panTo(pos);

    const targetMarker = markersRef.current.find((m) => m.getTitle() === selectedApt.apt_name);
    if (targetMarker && infoWindowRef.current) {
      infoWindowRef.current.setContent(buildInfoContent(selectedApt));
      infoWindowRef.current.open(map, targetMarker);
    }
  }, [sdkReady, selectedApt, viewMode]);

  const mappedCount = apartments.filter((a) => a.latitude !== null && a.longitude !== null).length;

  return (
    <div className="flex h-[460px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-bold text-slate-800">서울 아파트 위치 지도 (카카오맵)</h2>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          좌표 표시 {Math.min(mappedCount, 250).toLocaleString()} / {apartments.length.toLocaleString()}단지
        </span>
      </div>

      <div className="relative flex-1 bg-slate-100">
        {sdkError ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            <AlertCircle className="mb-3 h-10 w-10 text-amber-500" />
            <p className="mb-2 text-sm font-bold text-slate-800">카카오맵 설정이 필요합니다</p>
            <p className="max-w-md text-xs leading-relaxed text-slate-600">{sdkError}</p>
            <div className="mt-4 rounded-lg bg-white p-3 text-left text-xs text-slate-500 shadow-sm">
              <p className="font-semibold text-slate-700">체크 포인트:</p>
              <p>1. 카카오 디벨로퍼스 → [앱 설정 &gt; 플랫폼 &gt; Web]에 사이트 도메인 등록</p>
              <p className="pl-3 text-slate-400">로컬: http://localhost:5173 / 배포: Cloudflare 주소</p>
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
