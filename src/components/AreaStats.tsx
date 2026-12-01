import { useMemo, useState } from "react";
import type { Facility, Visit } from "../types";
import { FACILITY_TYPES } from "../types";
import { UNKNOWN_AREA, parseArea, shiftYm } from "../lib/area";

// エリア別: 営業で行った先を 区ごと / 市ごと に、月ごと・年ごとで集計する
type Level = "ward" | "city";
type Period = "month" | "year";

interface AreaRow {
  name: string;
  visits: number;
  newClients: number;
  facilities: Map<string, number>; // 施設 → 訪問回数
  byMonth: number[]; // 年表示用: 1〜12月の訪問件数
}

export default function AreaStats({
  facilities,
  visits,
  month,
  onMonthChange,
  scopeLabel,
  onSelectFacility,
}: {
  facilities: Facility[];
  visits: Visit[]; // 店舗・メンバーで絞り込み済み
  month: string; // "YYYY-MM"
  onMonthChange: (ym: string) => void;
  scopeLabel?: string;
  onSelectFacility?: (id: string) => void;
}) {
  const [level, setLevel] = useState<Level>("ward");
  const [period, setPeriod] = useState<Period>("month");
  const [open, setOpen] = useState<string | null>(null);

  const year = month.slice(0, 4);
  const facilityById = useMemo(() => new Map(facilities.map((f) => [f.id, f])), [facilities]);
  const areaOf = useMemo(() => new Map(facilities.map((f) => [f.id, parseArea(f.address)])), [facilities]);

  const rows = useMemo(() => {
    const prefix = period === "month" ? month : year;
    const m = new Map<string, AreaRow>();
    for (const v of visits) {
      if (!v.visited_on.startsWith(prefix)) continue;
      const area = areaOf.get(v.facility_id);
      const name = area ? area[level] : UNKNOWN_AREA;
      let r = m.get(name);
      if (!r) {
        r = { name, visits: 0, newClients: 0, facilities: new Map(), byMonth: Array(12).fill(0) };
        m.set(name, r);
      }
      r.visits++;
      if (v.outcome === "new_client") r.newClients++;
      r.facilities.set(v.facility_id, (r.facilities.get(v.facility_id) ?? 0) + 1);
      r.byMonth[Number(v.visited_on.slice(5, 7)) - 1]++;
    }
    return [...m.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
  }, [visits, areaOf, level, period, month, year]);

  const total = rows.reduce((n, r) => n + r.visits, 0);
  const totalPlaces = rows.reduce((n, r) => n + r.facilities.size, 0);
  const maxVisits = Math.max(1, ...rows.map((r) => r.visits));
  const maxCell = Math.max(1, ...rows.flatMap((r) => r.byMonth));
  const [y, mm] = month.split("-");

  const seg = (active: boolean) =>
    `flex-1 rounded-full py-1.5 text-sm font-medium ${active ? "bg-white text-brand shadow-sm" : "text-gray-500"}`;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div className="flex gap-1 rounded-full bg-gray-200 p-1">
          <button onClick={() => setPeriod("month")} className={seg(period === "month")}>月ごと</button>
          <button onClick={() => setPeriod("year")} className={seg(period === "year")}>年ごと</button>
        </div>
        <div className="flex gap-1 rounded-full bg-gray-200 p-1">
          <button onClick={() => setLevel("ward")} className={seg(level === "ward")}>区ごと</button>
          <button onClick={() => setLevel("city")} className={seg(level === "city")}>市ごと</button>
        </div>
      </div>

      <div className="flex items-center justify-center gap-4">
        <button
          onClick={() => onMonthChange(shiftYm(month, period === "month" ? -1 : -12))}
          className="rounded-full bg-white px-3 py-1.5 text-sm shadow-sm"
          aria-label={period === "month" ? "前の月" : "前の年"}
        >
          ◀
        </button>
        <h2 className="text-center text-lg font-bold">
          {period === "month" ? `${y}年${Number(mm)}月` : `${y}年`}のエリア別
          {scopeLabel && <span className="block text-xs font-normal text-brand">{scopeLabel}</span>}
        </h2>
        <button
          onClick={() => onMonthChange(shiftYm(month, period === "month" ? 1 : 12))}
          className="rounded-full bg-white px-3 py-1.5 text-sm shadow-sm"
          aria-label={period === "month" ? "次の月" : "次の年"}
        >
          ▶
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="rounded-xl bg-white p-4 text-sm text-gray-500 shadow-sm">この期間の訪問記録はまだありません。</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              [level === "ward" ? "エリア(区)" : "エリア(市)", rows.length],
              ["訪問件数", total],
              ["訪問先", totalPlaces],
            ].map(([label, n]) => (
              <div key={label} className="rounded-xl bg-white p-2.5 shadow-sm">
                <div className="text-2xl font-bold leading-tight">{n}</div>
                <div className="text-[11px] text-gray-500">{label}</div>
              </div>
            ))}
          </div>

          {/* エリアごとの件数(タップで中の営業先を表示) */}
          <div className="rounded-xl bg-white p-4 shadow-sm">
            <h3 className="mb-1 text-sm font-bold">{level === "ward" ? "区ごと" : "市ごと"}の訪問件数</h3>
            <p className="mb-3 text-xs text-gray-500">タップすると、そのエリアで行った営業先が見られます。</p>
            <ul className="space-y-1">
              {rows.map((r) => (
                <li key={r.name}>
                  <button onClick={() => setOpen(open === r.name ? null : r.name)} className="w-full rounded-lg px-1 py-1.5 text-left hover:bg-gray-50">
                    <div className="mb-0.5 flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">
                        <span className="mr-1 text-xs text-gray-400">{open === r.name ? "▾" : "▸"}</span>
                        {r.name}
                      </span>
                      <span className="shrink-0 text-sm">
                        <span className="font-bold">{r.visits}</span>件
                        <span className="ml-1.5 text-xs text-gray-500">{r.facilities.size}か所</span>
                        {r.newClients > 0 && <span className="ml-1.5 text-xs font-bold text-amber-700">新規{r.newClients}</span>}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-sm bg-gray-100">
                      <div className="h-2.5 rounded-sm bg-brand" style={{ width: `${(r.visits / maxVisits) * 100}%` }} />
                    </div>
                  </button>
                  {open === r.name && (
                    <ul className="mb-2 ml-4 mt-1 divide-y divide-gray-100 border-l-2 border-gray-200 pl-3">
                      {[...r.facilities.entries()]
                        .sort((a, b) => b[1] - a[1])
                        .map(([id, n]) => {
                          const f = facilityById.get(id);
                          return (
                            <li key={id}>
                              <button
                                onClick={() => f && onSelectFacility?.(id)}
                                disabled={!f}
                                className="flex w-full items-center justify-between gap-2 py-1.5 text-left text-sm"
                              >
                                <span className="flex min-w-0 items-center gap-1.5">
                                  {f && <span className="shrink-0">{FACILITY_TYPES[f.type].icon}</span>}
                                  <span className={`truncate ${f ? "" : "text-gray-400"}`}>{f?.name ?? "(削除された施設)"}</span>
                                </span>
                                <span className="shrink-0 text-xs text-gray-500">{n}回</span>
                              </button>
                            </li>
                          );
                        })}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {/* 年表示: エリア × 月 の推移(濃いほど多く訪問) */}
          {period === "year" && (
            <div className="rounded-xl bg-white p-4 shadow-sm">
              <h3 className="mb-1 text-sm font-bold">月ごとの推移</h3>
              <p className="mb-2 text-xs text-gray-500">色が濃いほど多く訪問した月です。月をタップするとその月の表示に切り替わります。</p>
              <div className="overflow-x-auto">
                <table className="w-full border-separate border-spacing-0.5 text-xs">
                  <thead>
                    <tr className="text-gray-500">
                      <th className="sticky left-0 bg-white px-1 py-1 text-left font-medium">エリア</th>
                      {Array.from({ length: 12 }, (_, i) => (
                        <th key={i} className="px-0 py-1 font-medium">
                          <button
                            onClick={() => {
                              onMonthChange(`${year}-${String(i + 1).padStart(2, "0")}`);
                              setPeriod("month");
                            }}
                            className="w-full rounded hover:bg-brand-softer"
                          >
                            {i + 1}
                          </button>
                        </th>
                      ))}
                      <th className="px-1 py-1 font-medium">計</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.name}>
                        <td className="sticky left-0 max-w-[7.5rem] truncate bg-white px-1 py-1 font-medium text-gray-700">{r.name}</td>
                        {r.byMonth.map((n, i) => (
                          <td
                            key={i}
                            className={`min-w-[1.75rem] rounded text-center tabular-nums ${n === 0 ? "text-gray-300" : n / maxCell > 0.5 ? "font-bold text-white" : "text-gray-800"}`}
                            style={n > 0 ? { background: `rgba(26,115,232,${0.15 + 0.85 * (n / maxCell)})` } : undefined}
                          >
                            {n || "·"}
                          </td>
                        ))}
                        <td className="px-1 text-center font-bold tabular-nums">{r.visits}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
