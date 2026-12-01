import { currentYm, shiftYm, ymLabel } from "../lib/area";

// 地図に「その月に営業で行った所」を出す設定パネル
export interface VisitOverlay {
  month: string; // "YYYY-MM"
  withPrev: boolean; // 前の月に行った所も(色を変えて)出す
  station: string; // "" = 全店舗
  showOthers: boolean; // 行っていない営業先も薄く出す
}

export const VISIT_COLORS = { cur: "#16a34a", prev: "#64748b" };

export default function VisitMapPanel({
  value,
  onChange,
  stations,
  counts,
  onHide,
  onOff,
}: {
  value: VisitOverlay;
  onChange: (v: VisitOverlay) => void;
  stations: string[];
  counts: { cur: number; prev: number };
  onHide: () => void;
  onOff: () => void;
}) {
  const set = (patch: Partial<VisitOverlay>) => onChange({ ...value, ...patch });
  const now = currentYm();
  const last = shiftYm(now, -1);
  const prev = shiftYm(value.month, -1);
  const [y, m] = value.month.split("-");

  const toggle = (on: boolean, label: string, onClick: () => void) => (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-medium ${on ? "bg-brand-softer text-brand-ink ring-1 ring-brand-soft" : "border border-gray-300 text-gray-600"}`}
    >
      <span className={`grid h-4 w-4 place-items-center rounded border text-[10px] ${on ? "border-brand bg-brand text-white" : "border-gray-400"}`}>{on ? "✓" : ""}</span>
      {label}
    </button>
  );

  return (
    <div className="g-elev pointer-events-auto space-y-2.5 rounded-2xl bg-white p-3.5">
      <div className="flex items-center justify-between">
        <span className="text-sm font-bold text-gray-900">📅 営業で行った所を地図に表示</span>
        <button onClick={onHide} className="rounded-full px-2 py-1 text-xs font-medium text-brand hover:bg-brand-softer">
          地図を見る
        </button>
      </div>

      {/* 月の選択 */}
      <div className="flex items-center gap-2">
        <button onClick={() => set({ month: shiftYm(value.month, -1) })} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-gray-300 text-sm" aria-label="前の月">
          ◀
        </button>
        <div className="min-w-0 flex-1 text-center text-base font-bold">
          {y}年{Number(m)}月
        </div>
        <button onClick={() => set({ month: shiftYm(value.month, 1) })} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-gray-300 text-sm" aria-label="次の月">
          ▶
        </button>
        <div className="flex shrink-0 gap-1">
          {[
            [now, "今月"],
            [last, "先月"],
          ].map(([ym, label]) => (
            <button
              key={ym}
              onClick={() => set({ month: ym })}
              className={`rounded-full px-2.5 py-1.5 text-xs font-medium ${value.month === ym ? "bg-brand text-white" : "bg-gray-100 text-gray-600"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center gap-2">
        <span className="shrink-0 text-xs font-medium text-gray-500">🏢 店舗</span>
        <select value={value.station} onChange={(e) => set({ station: e.target.value })} className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-sm">
          <option value="">全店舗</option>
          {stations.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap gap-1.5">
        {toggle(value.withPrev, `${ymLabel(prev)}に行った所も表示`, () => set({ withPrev: !value.withPrev }))}
        {toggle(value.showOthers, "行っていない営業先も薄く表示", () => set({ showOthers: !value.showOthers }))}
      </div>

      {/* 凡例 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-gray-50 px-2.5 py-2 text-xs text-gray-700">
        <span className="flex items-center gap-1">
          <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white" style={{ background: VISIT_COLORS.cur }}>✓{ymLabel(value.month)}</span>
          {counts.cur}か所
        </span>
        {value.withPrev && (
          <span className="flex items-center gap-1">
            <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold text-white" style={{ background: VISIT_COLORS.prev }}>{ymLabel(prev)}</span>
            {counts.prev}か所(前月のみ)
          </span>
        )}
        <button onClick={onOff} className="ml-auto text-gray-500 underline">
          表示をやめる
        </button>
      </div>
    </div>
  );
}
