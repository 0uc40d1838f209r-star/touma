import { useEffect, useMemo, useRef, useState } from "react";
import { CircleMarker, MapContainer, Marker, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import Supercluster from "supercluster";
import type { Facility, FacilityStatus } from "../types";
import { FACILITY_TYPES, totalReferrals } from "../types";
import { VISIT_COLORS } from "./VisitMapPanel";

// 訪問マップ表示中の印: その月に行った(cur) / 前の月だけ行った(prev)
export interface VisitMark {
  kind: "cur" | "prev";
  count: number;
  label: string; // "12月" など
}

const STATUS_COLORS: Record<FacilityStatus, string> = {
  not_visited: "#9ca3af",
  visited: "#0ea5e9",
  regular: "#10b981",
  referral: "#f59e0b",
};

const DEFAULT_CENTER: [number, number] = [35.6812, 139.7671];

// mark: 訪問マップ表示中の印。dim: 訪問マップ表示中で、その月に行っていない営業先
function pinIcon(facility: Facility, selected: boolean, mark?: VisitMark, dim?: boolean): L.DivIcon {
  const color = FACILITY_TYPES[facility.type].color;
  const dot = STATUS_COLORS[facility.status];
  const scale = selected ? 1.25 : 1;
  const w = Math.round(34 * scale);
  const h = Math.round(44 * scale);

  const refs = totalReferrals(facility); // うちへの紹介件数
  const cm = facility.care_manager_count ?? 0; // ケアマネ人数
  const gold = "#f59e0b";
  // 紹介実績あり: 涙型を金の縁取りで強調
  const stroke = refs > 0 ? gold : "white";
  const strokeW = refs > 0 ? 3 : 2;
  // 中央の白丸: 居宅・小多機ならケアマネ人数を数字で表示
  const center =
    (facility.type === "kyotaku" || facility.type === "takino") && cm > 0
      ? `<circle cx="17" cy="15" r="6.5" fill="white"/><text x="17" y="15" text-anchor="middle" dominant-baseline="central" font-size="${cm >= 10 ? 7 : 9}" font-weight="bold" fill="#374151">${cm}</text>`
      : `<circle cx="17" cy="15" r="5.5" fill="white"/>`;
  // 左上の金バッジ: ★+紹介件数
  const refBadge =
    refs > 0
      ? `<span style="position:absolute;top:-2px;left:-5px;height:${Math.round(15 * scale)}px;padding:0 ${Math.round(3 * scale)}px;border-radius:9999px;background:${gold};border:2px solid white;color:white;font-size:${Math.round(9 * scale)}px;font-weight:bold;line-height:1;display:flex;align-items:center;white-space:nowrap">★${refs}</span>`
      : "";
  // 上の吹き出し: ✓12月(2回以上なら ×回数)
  const visitBadge = mark
    ? `<span style="position:absolute;bottom:${h - 3}px;left:50%;transform:translateX(-50%);padding:1px ${Math.round(5 * scale)}px;border-radius:9999px;background:${VISIT_COLORS[mark.kind]};border:2px solid white;color:white;font-size:${Math.round(10 * scale)}px;font-weight:bold;line-height:1.3;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.3)">${mark.kind === "cur" ? "✓" : ""}${mark.label}${mark.count > 1 ? `×${mark.count}` : ""}</span>`
    : "";
  const dimStyle = dim && !selected ? "opacity:.35;filter:grayscale(.7) drop-shadow(0 1px 2px rgba(0,0,0,.3));" : "filter:drop-shadow(0 2px 3px rgba(0,0,0,.35));";

  return L.divIcon({
    className: "facility-pin",
    html: `
      <div style="position:relative;width:${w}px;height:${h}px;${dimStyle}">
        <svg width="${w}" height="${h}" viewBox="0 0 34 44">
          <path d="M17 43C17 43 32 24.6 32 15.5 32 7 25.3 1 17 1 8.7 1 2 7 2 15.5 2 24.6 17 43 17 43Z"
                fill="${color}" stroke="${stroke}" stroke-width="${strokeW}"/>
          ${center}
        </svg>
        <span style="position:absolute;top:0;right:0;width:${Math.round(13 * scale)}px;height:${Math.round(13 * scale)}px;border-radius:9999px;background:${dot};border:2px solid white"></span>
        ${refBadge}
        ${visitBadge}
      </div>`,
    iconSize: [w, h],
    iconAnchor: [w / 2, h - 1],
  });
}

// visited: 訪問マップ表示中なら、まとまりの中で行った所の数(null = 通常表示)
function clusterIcon(count: number, visited: number | null = null): L.DivIcon {
  const size = count >= 1000 ? 52 : count >= 100 ? 46 : count >= 10 ? 40 : 34;
  return L.divIcon({
    className: "facility-pin",
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${visited === null ? "#1a73e8" : visited > 0 ? VISIT_COLORS.cur : "#9ca3af"};border:3px solid white;box-shadow:0 1px 4px rgba(60,64,67,.45);color:white;font-weight:bold;font-size:${count >= 1000 ? 12 : 13}px;display:flex;align-items:center;justify-content:center">${count >= 1000 ? (count / 1000).toFixed(1) + "k" : count}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// 数千件のピンをズームに応じてまとめて表示する
function ClusteredMarkers({
  facilities,
  selectedId,
  onSelect,
  picking,
  marks,
}: {
  facilities: Facility[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  picking: boolean;
  marks: Map<string, VisitMark> | null;
}) {
  const map = useMap();
  const [, setTick] = useState(0);
  useMapEvents({
    moveend: () => setTick((t) => t + 1),
    zoomend: () => setTick((t) => t + 1),
  });

  const byId = useMemo(() => new Map(facilities.map((f) => [f.id, f])), [facilities]);
  const index = useMemo(() => {
    // visited: まとまりの中の「行った所」の数を集計する
    const idx = new Supercluster<{ facilityId: string; visited: number }, { visited: number }>({
      radius: 70,
      maxZoom: 16,
      map: (p) => ({ visited: p.visited }),
      reduce: (acc, p) => {
        acc.visited += p.visited;
      },
    });
    idx.load(
      facilities.map((f) => ({
        type: "Feature" as const,
        properties: { facilityId: f.id, visited: marks?.has(f.id) ? 1 : 0 },
        geometry: { type: "Point" as const, coordinates: [f.lng, f.lat] },
      })),
    );
    return idx;
  }, [facilities, marks]);

  const bounds = map.getBounds().pad(0.5);
  const clusters = index.getClusters(
    [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
    Math.round(map.getZoom()),
  );

  return (
    <>
      {clusters.map((c) => {
        const [lng, lat] = c.geometry.coordinates;
        if ("cluster_id" in c.properties) {
          const clusterId = c.properties.cluster_id;
          return (
            <Marker
              key={`cluster-${clusterId}`}
              position={[lat, lng]}
              icon={clusterIcon(c.properties.point_count, marks ? c.properties.visited : null)}
              eventHandlers={{
                click: () => {
                  const zoom = Math.min(index.getClusterExpansionZoom(clusterId), 18);
                  map.flyTo([lat, lng], zoom);
                },
              }}
            />
          );
        }
        const f = byId.get(c.properties.facilityId);
        if (!f) return null;
        return (
          <Marker
            key={f.id}
            position={[f.lat, f.lng]}
            icon={pinIcon(f, f.id === selectedId, marks?.get(f.id), !!marks && !marks.has(f.id))}
            eventHandlers={{ click: () => !picking && onSelect(f.id) }}
          />
        );
      })}
    </>
  );
}

function MapEvents({ picking, onPick }: { picking: boolean; onPick: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) {
      if (picking) onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

function FlyTo({ target }: { target: { lat: number; lng: number; key: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (target) map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 15));
  }, [target, map]);
  return null;
}

const VIEW_KEY = "touma-map-view";

// 初期表示: 前回見ていた位置を復元。初回はデータ全体にフィット。移動のたびに位置を保存
function ViewMemory({ facilities }: { facilities: Facility[] }) {
  const map = useMap();
  const fitted = useRef(false);
  useMapEvents({
    moveend: () => {
      const c = map.getCenter();
      localStorage.setItem(VIEW_KEY, JSON.stringify({ lat: c.lat, lng: c.lng, zoom: map.getZoom() }));
    },
  });
  useEffect(() => {
    if (fitted.current) return;
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved) {
      fitted.current = true;
      try {
        const v = JSON.parse(saved) as { lat: number; lng: number; zoom: number };
        map.setView([v.lat, v.lng], v.zoom);
        return;
      } catch {
        /* 保存データが壊れていたらフィットにフォールバック */
      }
    }
    if (facilities.length === 0) return;
    fitted.current = true;
    const bounds = L.latLngBounds(facilities.map((f) => [f.lat, f.lng] as [number, number]));
    map.fitBounds(bounds, { padding: [60, 60], maxZoom: 15 });
  }, [facilities, map]);
  return null;
}

// 起動時から現在地を追跡して青い点を出し続ける。ボタンは「現在地へ移動」
function LocateButton({
  myPos,
  onLocated,
}: {
  myPos: [number, number] | null;
  onLocated: (pos: [number, number] | null) => void;
}) {
  const map = useMap();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (pos) => onLocated([pos.coords.latitude, pos.coords.longitude]),
      () => onLocated(null), // 権限拒否などは黙って非表示にする
      { enableHighAccuracy: true, maximumAge: 15000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [onLocated]);

  const locate = () => {
    if (myPos) {
      map.flyTo(myPos, Math.max(map.getZoom(), 15));
      return;
    }
    if (!navigator.geolocation || busy) return;
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        onLocated([pos.coords.latitude, pos.coords.longitude]);
        map.flyTo([pos.coords.latitude, pos.coords.longitude], 15);
      },
      () => {
        setBusy(false);
        alert("現在地を取得できませんでした。位置情報の許可を確認してください。");
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  // ひと目で現在地ボタンと分かるよう、アイコンに「現在地」の文字を添える
  return (
    <button
      onClick={locate}
      title="現在地へ移動"
      aria-label="現在地へ移動"
      className="g-elev absolute bottom-24 right-4 z-[1000] flex h-11 items-center gap-1.5 rounded-full bg-white pl-3 pr-4 text-sm font-bold text-brand active:bg-gray-100 md:right-6"
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill={myPos ? "#1a73e8" : "#5f6368"}>
        <path d="M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z" />
      </svg>
      {busy ? "取得中…" : "現在地"}
    </button>
  );
}

export interface MapViewProps {
  facilities: Facility[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  picking: boolean;
  onPick: (lat: number, lng: number) => void;
  flyTarget: { lat: number; lng: number; key: number } | null;
  marks?: Map<string, VisitMark> | null; // 訪問マップ表示中の印
}

export default function MapView({ facilities, selectedId, onSelect, picking, onPick, flyTarget, marks = null }: MapViewProps) {
  const [myPos, setMyPos] = useState<[number, number] | null>(null);
  return (
    <MapContainer center={DEFAULT_CENTER} zoom={12} maxZoom={20} className="h-full w-full" zoomControl={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxNativeZoom={19}
        maxZoom={20}
      />
      <MapEvents picking={picking} onPick={onPick} />
      <FlyTo target={flyTarget} />
      <ViewMemory facilities={facilities} />
      <LocateButton myPos={myPos} onLocated={setMyPos} />
      {myPos && (
        <>
          {/* 淡い光の輪(脈打たせて自分の位置を目立たせる) */}
          <CircleMarker
            center={myPos}
            radius={24}
            pathOptions={{ stroke: false, fillColor: "#1a73e8", fillOpacity: 0.15, className: "mypos-halo" }}
          />
          {/* 現在地の青い点 + 「現在地」ラベル */}
          <CircleMarker
            center={myPos}
            radius={9}
            pathOptions={{ color: "white", weight: 3, fillColor: "#1a73e8", fillOpacity: 1 }}
          >
            <Tooltip permanent direction="top" offset={[0, -10]} className="mypos-tooltip">
              現在地
            </Tooltip>
          </CircleMarker>
        </>
      )}
      <ClusteredMarkers facilities={facilities} selectedId={selectedId} onSelect={onSelect} picking={picking} marks={marks} />
    </MapContainer>
  );
}
