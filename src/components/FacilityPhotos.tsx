import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { FacilityPhoto } from "../types";
import { store } from "../lib/store";
import { getIdentity } from "../lib/identity";
import { shrinkImage } from "../lib/image";

// 入り方・場所の写真: 入口・駐車場・看板の有無など、文章だけでは伝わらない説明を写真で共有する。
// 登録順に ①②③ と番号が付くので、入り方の手順としても使える。
interface Pending {
  blob: Blob;
  preview: string;
}

const NUM = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
const num = (i: number) => NUM[i] ?? `(${i + 1})`;

// 写真用の表・置き場所がまだ用意されていない(データベースの設定前)ときのエラーか
const isNotReady = (msg: string) => /facility_photos|does not exist|schema cache|bucket not found/i.test(msg);

export default function FacilityPhotos({ facilityId }: { facilityId: string }) {
  const [photos, setPhotos] = useState<FacilityPhoto[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "notReady" | "error">("loading");
  const [pending, setPending] = useState<Pending[]>([]);
  const [caption, setCaption] = useState("");
  const [busy, setBusy] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [viewing, setViewing] = useState<number | null>(null);

  const reload = useCallback(async () => {
    try {
      setPhotos(await store.listPhotos(facilityId));
      setState("ready");
    } catch (e) {
      setState(isNotReady(String((e as Error).message)) ? "notReady" : "error");
    }
  }, [facilityId]);

  useEffect(() => {
    setState("loading");
    setViewing(null);
    reload();
  }, [reload]);

  const pick = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setPreparing(true);
    try {
      const list: Pending[] = [];
      for (const f of Array.from(files)) {
        const blob = await shrinkImage(f);
        list.push({ blob, preview: URL.createObjectURL(blob) });
      }
      setPending(list);
      setCaption("");
    } catch {
      alert("写真を読み込めませんでした。別の写真で試してください。");
    } finally {
      setPreparing(false);
    }
  };

  const closePending = (rest: Pending[]) => {
    URL.revokeObjectURL(pending[0].preview);
    setPending(rest);
    setCaption("");
  };

  const savePending = async () => {
    if (busy || pending.length === 0) return;
    setBusy(true);
    try {
      await store.addPhoto(facilityId, pending[0].blob, caption.trim(), getIdentity()?.name ?? "");
      closePending(pending.slice(1));
      await reload();
    } catch (e) {
      alert(`写真を登録できませんでした。\n${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const shown = viewing !== null ? photos[viewing] : null;

  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-gray-600">📷 入り方・場所の写真{photos.length > 0 && ` (${photos.length})`}</span>
        {state === "ready" && (
          <label className={`shrink-0 cursor-pointer rounded-full bg-brand px-3 py-1.5 text-xs font-medium text-white ${preparing ? "opacity-50" : ""}`}>
            {preparing ? "準備中…" : "＋ 写真を追加"}
            <input
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              disabled={preparing}
              onChange={(e) => {
                pick(e.target.files);
                e.target.value = "";
              }}
            />
          </label>
        )}
      </div>

      {state === "loading" && <p className="text-xs text-gray-400">読み込み中…</p>}
      {state === "notReady" && (
        <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
          写真を使うには、データベースの設定(最初の1回だけ)が必要です。アプリの管理者にお知らせください。
        </p>
      )}
      {state === "error" && (
        <p className="text-xs text-red-600">
          写真を読み込めませんでした。通信環境を確認してください。
          <button onClick={reload} className="ml-1 underline">再読み込み</button>
        </p>
      )}
      {state === "ready" && photos.length === 0 && (
        <p className="text-xs leading-relaxed text-gray-500">
          入口・駐車場・看板の有無など、文章だけでは伝わらない所を写真で残せます。登録した順に①②③と番号が付くので、入り方の手順にも使えます。
        </p>
      )}
      {photos.length > 0 && (
        <ul className="grid grid-cols-2 gap-2">
          {photos.map((p, i) => (
            <li key={p.id}>
              <button onClick={() => setViewing(i)} className="block w-full text-left">
                <span className="relative block overflow-hidden rounded-lg bg-gray-100">
                  <img src={p.url} alt={p.caption || `写真${i + 1}`} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-black/60 px-1.5 text-sm font-bold leading-6 text-white">{num(i)}</span>
                </span>
                <span className="mt-1 line-clamp-2 block text-xs text-gray-700">{p.caption || <span className="text-gray-400">説明なし</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* 追加: 写真を確認して説明を書く */}
      {/* 詳細シートの中だと地図の検索バー等の下に隠れるので、画面のいちばん上に出す */}
      {pending.length > 0 && createPortal(
        <div className="fixed inset-0 z-[1400] flex items-end justify-center bg-black/50 md:items-center">
          <div className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white md:max-w-md md:rounded-2xl">
            <div className="flex items-center justify-between border-b border-gray-200 p-4">
              <h2 className="text-base font-bold">
                写真を登録 {num(photos.length)}
                {pending.length > 1 && <span className="ml-1 text-xs font-normal text-gray-500">(残り{pending.length}枚)</span>}
              </h2>
              <button onClick={() => closePending([])} className="rounded-full p-2 text-gray-500 hover:bg-gray-100" aria-label="閉じる">
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              <img src={pending[0].preview} alt="登録する写真" className="max-h-[40vh] w-full rounded-lg bg-gray-100 object-contain" />
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-gray-500">説明(この写真で伝えたいこと)</span>
                <textarea
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  rows={3}
                  placeholder="例: 看板はありません。正面ではなく裏の勝手口から入り、インターホンは2つ目を押す"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </label>
            </div>
            <div className="flex gap-2 border-t border-gray-200 p-4">
              <button onClick={savePending} disabled={busy} className="flex-1 rounded-lg bg-brand py-3 text-sm font-bold text-white disabled:opacity-50">
                {busy ? "登録中…" : "登録する"}
              </button>
              {pending.length > 1 && (
                <button onClick={() => closePending(pending.slice(1))} disabled={busy} className="rounded-lg border border-gray-300 px-4 py-3 text-sm">
                  この写真は飛ばす
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* 拡大表示 */}
      {shown && viewing !== null && createPortal(
        <PhotoViewer
          key={shown.id}
          photo={shown}
          index={viewing}
          total={photos.length}
          onPrev={() => setViewing(Math.max(0, viewing - 1))}
          onNext={() => setViewing(Math.min(photos.length - 1, viewing + 1))}
          onClose={() => setViewing(null)}
          onSaveCaption={async (text) => {
            await store.updatePhotoCaption(shown.id, text);
            await reload();
          }}
          onDelete={async () => {
            if (!confirm(`写真${num(viewing)}を削除しますか?`)) return;
            await store.deletePhoto(shown);
            setViewing(null);
            await reload();
          }}
        />,
        document.body,
      )}
    </div>
  );
}

function PhotoViewer({
  photo,
  index,
  total,
  onPrev,
  onNext,
  onClose,
  onSaveCaption,
  onDelete,
}: {
  photo: FacilityPhoto;
  index: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onSaveCaption: (text: string) => Promise<void>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(photo.caption);
  const [busy, setBusy] = useState(false);
  const meta = [photo.created_by, photo.created_at.slice(0, 10)].filter(Boolean).join(" ・ ");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      alert(`保存できませんでした。\n${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1400] flex flex-col bg-black">
      <div className="flex items-center justify-between px-3 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
        <span className="text-sm font-bold">
          {NUM[index] ?? index + 1} <span className="font-normal text-white/60">/ {total}</span>
        </span>
        <button onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-lg" aria-label="閉じる">
          ✕
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <img src={photo.url} alt={photo.caption || "写真"} className="h-full w-full object-contain" />
        {index > 0 && (
          <button onClick={onPrev} className="absolute left-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-xl text-white" aria-label="前の写真">
            ◀
          </button>
        )}
        {index < total - 1 && (
          <button onClick={onNext} className="absolute right-2 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-xl text-white" aria-label="次の写真">
            ▶
          </button>
        )}
      </div>
      <div className="max-h-[40vh] overflow-y-auto bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {editing ? (
          <div className="space-y-2">
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button
                onClick={() => run(async () => { await onSaveCaption(text.trim()); setEditing(false); })}
                disabled={busy}
                className="flex-1 rounded-lg bg-brand py-2.5 text-sm font-bold text-white disabled:opacity-50"
              >
                保存
              </button>
              <button onClick={() => { setText(photo.caption); setEditing(false); }} className="rounded-lg border border-gray-300 px-4 text-sm">
                やめる
              </button>
            </div>
          </div>
        ) : (
          <>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-900">{photo.caption || <span className="text-gray-400">説明はまだありません</span>}</p>
            <div className="mt-2 flex items-center gap-3 text-xs">
              {meta && <span className="text-gray-400">登録: {meta}</span>}
              <button onClick={() => setEditing(true)} className="ml-auto font-medium text-brand">説明を編集</button>
              <button onClick={() => run(onDelete)} disabled={busy} className="text-red-500">削除</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
