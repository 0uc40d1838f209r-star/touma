import { useEffect, useMemo, useRef, useState } from "react";
import type { Facility } from "../types";
import { FACILITY_TYPES } from "../types";
import { store } from "../lib/store";
import { getIdentity } from "../lib/identity";
import { readAccessPdf } from "../lib/accessPdf";
import { confidentMatch, findMatches, type Match } from "../lib/matchFacility";

interface Item {
  key: string;
  source: string; // 資料名
  name: string;
  text: string;
  page: number;
  images: { blob: Blob; preview: string; use: boolean }[];
  matches: Match[];
  facilityId: string;
  include: boolean;
  result?: "done" | string; // "done" または失敗の理由
}

// 入り方の資料(PDF)を読み取り、営業先のメモと写真に登録する
export default function AccessImport({ facilities, onClose, onImported }: { facilities: Facility[]; onClose: () => void; onImported: () => Promise<void> }) {
  const [items, setItems] = useState<Item[]>([]);
  const [progress, setProgress] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const previews = useRef<string[]>([]);
  useEffect(() => () => previews.current.forEach((u) => URL.revokeObjectURL(u)), []);

  const patch = (key: string, p: Partial<Item>) => setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...p } : i)));

  const read = async (files: File[]) => {
    setError("");
    const problems: string[] = [];
    for (const file of files) {
      const source = file.name.normalize("NFC").replace(/\.pdf$/i, "");
      try {
        setProgress(`${source} を読み取り中…`);
        const entries = await readAccessPdf(file, (p, total) => setProgress(`${source} を読み取り中… ${p}/${total}ページ`));
        if (entries.length === 0) problems.push(`「${source}」は表を読み取れませんでした(営業先名・画像・説明の3列の表に対応しています)。`);
        const next = entries.map((e, i): Item => {
          const matches = findMatches(e.name, facilities, source);
          return {
            ...e,
            key: `${source}-${i}`,
            source,
            images: e.images.map((blob) => {
              const preview = URL.createObjectURL(blob);
              previews.current.push(preview);
              return { blob, preview, use: true };
            }),
            matches,
            facilityId: confidentMatch(matches)?.id ?? "",
            include: true,
          };
        });
        setItems((prev) => [...prev.filter((i) => i.source !== source), ...next]);
      } catch (e) {
        problems.push(`「${source}」を読み取れませんでした。(${(e as Error).message})`);
      }
    }
    setProgress("");
    setError(problems.join("\n"));
  };

  const targets = items.filter((i) => i.include && i.facilityId && i.result !== "done");
  const unset = items.filter((i) => i.include && !i.facilityId).length;

  const save = async () => {
    if (saving || targets.length === 0) return;
    setSaving(true);
    setError("");
    try {
      // ほかの人が直したメモを消さないよう、登録直前の内容に書き足す
      const notes = new Map((await store.listFacilities()).map((f) => [f.id, f.note ?? ""]));
      for (const [n, item] of targets.entries()) {
        setProgress(`登録中… ${n + 1}/${targets.length} ${item.name}`);
        try {
          const note = notes.get(item.facilityId);
          if (note === undefined) throw new Error("営業先が見つかりません");
          const text = item.text.trim();
          if (text && !note.includes(text)) {
            const merged = [note.trim(), `【入り方】\n${text}`].filter(Boolean).join("\n\n");
            await store.updateFacility(item.facilityId, { note: merged });
            notes.set(item.facilityId, merged);
          }
          // 同じ資料をもう一度取り込んでも、同じ写真は二重に登録しない
          const existing = new Set((await store.listPhotos(item.facilityId)).map((p) => p.caption));
          for (const [i, img] of item.images.entries()) {
            const caption = `入り方${item.images.length > 1 ? ` ${i + 1}/${item.images.length}` : ""}(資料: ${item.source} ${item.page}ページ〜 ${item.name})`;
            if (img.use && !existing.has(caption)) await store.addPhoto(item.facilityId, img.blob, caption, getIdentity()?.name ?? "");
          }
          patch(item.key, { result: "done" });
        } catch (e) {
          patch(item.key, { result: (e as Error).message || "通信エラー" });
        }
      }
      await onImported();
    } catch (e) {
      setError(`登録できませんでした。通信環境を確認してください。(${(e as Error).message})`);
    } finally {
      setProgress("");
      setSaving(false);
    }
  };

  const doneCount = items.filter((i) => i.result === "done").length;
  const close = () => {
    if (saving) return;
    if (targets.length > 0 && !confirm("まだ登録していない営業先があります。閉じますか?")) return;
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[1100] flex items-end justify-center bg-black/40 md:items-center">
      <div className="flex max-h-[94vh] w-full flex-col rounded-t-3xl bg-white md:max-w-xl md:rounded-2xl">
        <div className="flex items-center justify-between border-b border-gray-100 p-4">
          <h2 className="text-lg font-bold">入り方の資料を取り込む</h2>
          <button onClick={close} className="grid h-8 w-8 place-items-center rounded-full bg-gray-100 text-gray-500" aria-label="閉じる">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          <p className="text-xs leading-relaxed text-gray-500">
            「営業先名・画像・説明」の表になったPDFを選ぶと、説明は営業先のメモに、画像は「入り方・場所の写真」に入ります。登録ボタンを押すまでは保存されません。
          </p>
          <label className={`block cursor-pointer rounded-xl border-2 border-dashed border-gray-300 py-4 text-center text-sm font-bold text-brand ${progress ? "pointer-events-none opacity-40" : ""}`}>
            📄 PDFを選ぶ(複数可)
            <input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              className="hidden"
              disabled={!!progress}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                read(files);
              }}
            />
          </label>
          {error && <p className="whitespace-pre-wrap text-xs text-red-600">{error}</p>}
          {items.map((item) => (
            <ItemCard key={item.key} item={item} facilities={facilities} disabled={saving} onChange={(p) => patch(item.key, p)} />
          ))}
        </div>
        <div className="space-y-2 border-t border-gray-200 p-4">
          {progress && <p className="text-xs text-gray-600">{progress}</p>}
          {!progress && doneCount > 0 && <p className="text-xs font-medium text-green-700">{doneCount}件を登録しました。</p>}
          {!progress && unset > 0 && <p className="text-xs text-amber-700">登録先が未選択のものが{unset}件あります(登録されません)。</p>}
          <button onClick={save} disabled={saving || !!progress || targets.length === 0} className="w-full rounded-lg bg-brand py-3 text-sm font-bold text-white disabled:opacity-40">
            {saving ? "登録中…" : `${targets.length}件を登録する`}
          </button>
        </div>
      </div>
    </div>
  );
}

function ItemCard({ item, facilities, disabled, onChange }: { item: Item; facilities: Facility[]; disabled: boolean; onChange: (p: Partial<Item>) => void }) {
  const [query, setQuery] = useState("");
  const chosen = facilities.find((f) => f.id === item.facilityId);
  const options = useMemo(() => {
    const words = query.normalize("NFKC").toLowerCase().split(/\s+/).filter(Boolean);
    const found = words.length
      ? facilities.filter((f) => words.every((w) => `${f.name} ${f.address}`.normalize("NFKC").toLowerCase().includes(w))).slice(0, 30)
      : item.matches.map((m) => m.facility);
    return chosen && !found.includes(chosen) ? [chosen, ...found] : found;
  }, [query, facilities, item.matches, chosen]);
  const done = item.result === "done";
  return (
    <div className={`space-y-2 rounded-xl border p-3 ${done ? "border-green-200 bg-green-50" : item.include && !item.facilityId ? "border-amber-300 bg-amber-50" : "border-gray-200"} ${item.include ? "" : "opacity-50"}`}>
      <label className="flex items-start gap-2 text-sm font-bold">
        <input type="checkbox" checked={item.include} disabled={disabled || done} onChange={(e) => onChange({ include: e.target.checked })} className="mt-0.5 h-4 w-4" />
        <span className="flex-1">{item.name || "(営業先名なし)"}</span>
        {done && <span className="text-xs text-green-700">✓ 登録済み</span>}
      </label>
      {item.result && !done && <p className="text-xs text-red-600">登録できませんでした。もう一度お試しください。({item.result})</p>}
      {item.include && !done && (
        <>
          <select value={item.facilityId} disabled={disabled} onChange={(e) => onChange({ facilityId: e.target.value })} aria-label="登録先" className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-sm">
            <option value="">登録先を選んでください</option>
            {options.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}({FACILITY_TYPES[f.type].label} / {f.address || "住所なし"})
              </option>
            ))}
          </select>
          {chosen && <p className="text-xs text-gray-500">→ {chosen.name} / {chosen.address || "住所なし"}</p>}
          <input value={query} disabled={disabled} onChange={(e) => setQuery(e.target.value)} placeholder="候補に無いときは名前・住所で検索" className="w-full rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs" />
          {query && <p className="text-xs text-gray-500">{options.length}件見つかりました。上の欄から選んでください。</p>}
          <textarea value={item.text} disabled={disabled} onChange={(e) => onChange({ text: e.target.value })} rows={Math.min(8, Math.max(2, Math.ceil(item.text.length / 24)))} placeholder="説明なし" className="w-full rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-sm" />
          {item.images.length > 0 && (
            <div className="flex gap-2 overflow-x-auto">
              {item.images.map((img, i) => (
                <button
                  key={img.preview}
                  disabled={disabled}
                  onClick={() => onChange({ images: item.images.map((x, j) => (j === i ? { ...x, use: !x.use } : x)) })}
                  className="relative shrink-0"
                  title="押すと、この画像を登録する/しないを切り替えます"
                >
                  <img src={img.preview} alt={`画像${i + 1}`} className={`h-36 rounded-lg border border-gray-200 object-contain ${img.use ? "" : "opacity-25"}`} />
                  <span className="absolute left-1 top-1 rounded-full bg-black/60 px-2 text-[11px] leading-5 text-white">{img.use ? "✓ 登録" : "使わない"}</span>
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
