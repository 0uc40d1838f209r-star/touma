import { useMemo, useState } from "react";
import type { Staff, Visit } from "../types";
import { listPeople, mergePeople, similarPairs, visitsToRename, type PersonEntry } from "../lib/mergeStaff";

const label = (p: PersonEntry) => `${p.name}(${p.staffId ? p.station : "名簿になし・記録のみ"})`;

// 二重に登録された同じ人を1人にまとめる
export default function MergeStaffSection({ roster, visits, onMerged }: { roster: Staff[]; visits: Visit[]; onMerged: () => Promise<void> }) {
  const [fromKey, setFromKey] = useState("");
  const [toKey, setToKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const people = useMemo(() => listPeople(roster, visits), [roster, visits]);
  const pairs = useMemo(() => similarPairs(people), [people]);
  const from = people.find((p) => p.key === fromKey);
  const to = people.find((p) => p.key === toKey && p.staffId);
  const ready = from && to && from.key !== to.key;
  const count = ready ? visitsToRename(from, to, roster, visits).length : 0;

  const merge = async () => {
    if (!ready || busy) return;
    if (!confirm(`「${label(from)}」を「${label(to)}」にまとめますか?\n同じ人であることを確認してから進めてください。`)) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const n = await mergePeople(from, to);
      setMessage(`「${to.name}」にまとめました(訪問記録 ${n}件の名前を変更)。`);
      setFromKey("");
      setToKey("");
    } catch (e) {
      setError(`途中で止まりました。もう一度「まとめる」を押すと続きから直せます。(${e instanceof Error ? e.message : "通信エラー"})`);
    } finally {
      await onMerged().catch(() => {});
      setBusy(false);
    }
  };

  const selectClass = "w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-sm";
  return (
    <section className="space-y-2 rounded-2xl border border-gray-200 p-3">
      <h3 className="text-sm font-bold">🔗 同じ人を1人にまとめる</h3>
      <p className="text-xs text-gray-500">名前が2つある人を1つにします。過去の訪問記録の名前も残すほうに変わります(記録の店舗は変わりません)。</p>
      {pairs.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-xs font-medium text-gray-500">もしかして同じ人?(押すと下に入ります)</div>
          {pairs.map((p) => (
            <button
              key={`${p.from.key}>${p.to.key}`}
              onClick={() => {
                setFromKey(p.from.key);
                setToKey(p.to.key);
                setMessage("");
              }}
              className="block w-full rounded-lg bg-amber-50 px-3 py-2 text-left text-xs text-amber-900"
            >
              {label(p.from)} と {label(p.to)}
            </button>
          ))}
        </div>
      )}
      <label className="block text-xs font-medium text-gray-500">
        なくす名前
        <select value={fromKey} onChange={(e) => setFromKey(e.target.value)} className={selectClass}>
          <option value="">選択</option>
          {people.map((p) => (
            <option key={p.key} value={p.key}>{label(p)}</option>
          ))}
        </select>
      </label>
      <label className="block text-xs font-medium text-gray-500">
        残す名前
        <select value={toKey} onChange={(e) => setToKey(e.target.value)} className={selectClass}>
          <option value="">選択</option>
          {people.filter((p) => p.staffId && p.key !== fromKey).map((p) => (
            <option key={p.key} value={p.key}>{label(p)}</option>
          ))}
        </select>
      </label>
      {ready && <p className="text-xs text-gray-600">訪問記録 {count}件の名前が「{to.name}」に変わります。</p>}
      {message && <p className="text-xs font-medium text-green-700">{message}</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      <button onClick={merge} disabled={!ready || busy} className="w-full rounded-lg bg-brand py-2 text-sm font-bold text-white disabled:opacity-40">
        {busy ? "まとめています…" : "まとめる"}
      </button>
    </section>
  );
}
