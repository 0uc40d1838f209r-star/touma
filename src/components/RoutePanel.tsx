import { useRef, useState } from "react";
import type { Facility } from "../types";
import { FACILITY_TYPES } from "../types";

// Google マップの経路URLに入れられる地点数(経由地9 + 目的地1)
const MAX_POINTS = 10;

// ピックアップした営業先を順に並べ、Google マップでルート(ナビ)を開くパネル。
// 順番は ▲▼ ボタン か 左のつまみをドラッグして入れ替えられる。
export default function RoutePanel({
  facilities,
  route,
  onRemove,
  onClear,
  onReorder,
  onClose,
  onSelect,
}: {
  facilities: Facility[];
  route: string[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onReorder: (ids: string[]) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const byId = new Map(facilities.map((f) => [f.id, f]));
  const items = route.map((id) => byId.get(id)).filter((f): f is Facility => !!f);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const ids = items.map((f) => f.id);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    onReorder(ids);
  };

  // つまみのドラッグ: 指の位置にある行と入れ替えていく
  const rowRefs = useRef<(HTMLLIElement | null)[]>([]);
  const [dragging, setDragging] = useState<number | null>(null);
  const onDragMove = (clientY: number) => {
    if (dragging === null) return;
    const target = rowRefs.current.findIndex((el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return clientY >= r.top && clientY <= r.bottom;
    });
    if (target !== -1 && target !== dragging) {
      move(dragging, target);
      setDragging(target);
    }
  };

  // Google マップの経路URL(現在地から順に。最後が目的地、途中が経由地)
  const openInGoogleMaps = () => {
    if (items.length === 0) return;
    const pts = items.map((f) => `${f.lat},${f.lng}`);
    const destination = pts[pts.length - 1];
    const waypoints = pts.slice(0, -1).slice(0, MAX_POINTS - 1); // Google の経由地上限に配慮
    const params = new URLSearchParams({ api: "1", destination, travelmode: "driving" });
    if (waypoints.length > 0) params.set("waypoints", waypoints.join("|"));
    window.open(`https://www.google.com/maps/dir/?${params.toString()}`, "_blank");
  };

  return (
    <div className="fixed inset-0 z-[1150] flex items-end justify-center bg-black/40 md:items-center">
      <div className="flex max-h-[85vh] w-full flex-col rounded-t-2xl bg-white md:max-w-md md:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-200 p-4">
          <h2 className="text-lg font-bold">🚗 訪問ルート ({items.length})</h2>
          <button onClick={onClose} className="rounded-full p-2 text-gray-500 hover:bg-gray-100" aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {items.length === 0 ? (
            <p className="text-sm text-gray-500">
              まだ営業先が入っていません。施設を開いて「🚗 ルートに追加」を押すと、ここにたまります。
            </p>
          ) : (
            <>
            <ol className="space-y-2">
              {items.map((f, i) => (
                <li
                  key={f.id}
                  ref={(el) => {
                    rowRefs.current[i] = el;
                  }}
                  className={`flex items-center gap-1.5 rounded-lg border bg-white p-2 ${
                    dragging === i ? "border-brand shadow-lg ring-2 ring-brand-soft" : "border-gray-200"
                  }`}
                >
                  <span
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setDragging(i);
                    }}
                    onPointerMove={(e) => onDragMove(e.clientY)}
                    onPointerUp={() => setDragging(null)}
                    onPointerCancel={() => setDragging(null)}
                    className="grid h-10 w-6 shrink-0 cursor-grab touch-none place-items-center text-gray-400 active:cursor-grabbing"
                    aria-label="ドラッグして並べ替え"
                    title="ドラッグして並べ替え"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M11 18c0 1.1-.9 2-2 2s-2-.9-2-2 .9-2 2-2 2 .9 2 2zm-2-8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 4c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z" /></svg>
                  </span>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-bold text-white">
                    {i + 1}
                  </span>
                  <button onClick={() => onSelect(f.id)} className="min-w-0 flex-1 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: FACILITY_TYPES[f.type].color }} />
                      <span className="truncate text-sm font-medium">{f.name}</span>
                    </div>
                    {f.address && <div className="truncate text-xs text-gray-500">{f.address}</div>}
                  </button>
                  <div className="flex shrink-0 flex-col">
                    <button
                      onClick={() => move(i, i - 1)}
                      disabled={i === 0}
                      className="grid h-6 w-8 place-items-center rounded text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-25"
                      aria-label="1つ上へ"
                    >
                      ▲
                    </button>
                    <button
                      onClick={() => move(i, i + 1)}
                      disabled={i === items.length - 1}
                      className="grid h-6 w-8 place-items-center rounded text-xs text-gray-600 hover:bg-gray-100 disabled:opacity-25"
                      aria-label="1つ下へ"
                    >
                      ▼
                    </button>
                  </div>
                  <button onClick={() => onRemove(f.id)} className="grid h-10 w-7 shrink-0 place-items-center text-xs text-red-500" aria-label="ルートから外す">
                    ✕
                  </button>
                </li>
              ))}
            </ol>
            {items.length > 1 && (
              <p className="mt-2 text-center text-[11px] text-gray-400">▲▼ か 左のつまみをドラッグして順番を入れ替えられます。</p>
            )}
            </>
          )}
        </div>
        <div className="space-y-2 border-t border-gray-200 p-4">
          <button
            onClick={openInGoogleMaps}
            disabled={items.length === 0}
            className="w-full rounded-lg bg-brand py-3 text-sm font-bold text-white disabled:opacity-40"
          >
            Google マップでルートを開く
          </button>
          <p className="text-center text-[11px] text-gray-400">現在地から、上の順番で回るルートが地図アプリで開きます。</p>
          {items.length > MAX_POINTS && (
            <p className="text-center text-[11px] text-amber-700">
              Google マップに渡せるのは{MAX_POINTS}件までです。1〜{MAX_POINTS - 1}番目と最後の営業先でルートを開きます。
            </p>
          )}
          {items.length > 0 && (
            <button onClick={onClear} className="w-full rounded-lg border border-gray-300 py-2 text-sm text-gray-600">
              すべてクリア
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
