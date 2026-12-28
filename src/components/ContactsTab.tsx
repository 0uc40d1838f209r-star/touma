import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Contact } from "../types";
import { store } from "../lib/store";
import { shrinkImage } from "../lib/image";

// 担当者の一覧と、名刺の写真
export default function ContactsTab({ facilityId, contacts, onChanged }: { facilityId: string; contacts: Contact[]; onChanged: () => void }) {
  const [form, setForm] = useState<{ contact: Contact | null } | null>(null); // contact: null = 新規
  const [viewing, setViewing] = useState<Contact | null>(null);
  const [cardsReady, setCardsReady] = useState(true);
  useEffect(() => {
    store.contactCardsReady().then(setCardsReady);
  }, []);
  useEffect(() => {
    setForm(null);
    setViewing(null);
  }, [facilityId]);

  const saved = () => {
    setForm(null);
    onChanged();
  };

  return (
    <div className="space-y-3">
      {contacts.length === 0 && !form && <p className="text-sm text-gray-500">担当者はまだ登録されていません。名刺の写真も一緒に残せます。</p>}
      {contacts.map((c) =>
        form?.contact?.id === c.id ? (
          <ContactForm key={c.id} facilityId={facilityId} contact={c} cardsReady={cardsReady} onSaved={saved} onCancel={() => setForm(null)} />
        ) : (
          <div key={c.id} className="rounded-lg border border-gray-200 p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-medium">{c.name}</div>
                {c.role && <div className="text-xs text-gray-500">{c.role}</div>}
              </div>
              <div className="flex shrink-0 gap-3 text-xs">
                <button onClick={() => setForm({ contact: c })} className="text-brand">編集・名刺</button>
                <button
                  onClick={async () => {
                    if (!confirm(`担当者「${c.name}」を削除しますか?${c.card_path ? "\n名刺の写真も削除されます。" : ""}`)) return;
                    try {
                      await store.deleteContact(c.id);
                      onChanged();
                    } catch (e) {
                      alert(`削除できませんでした。\n${(e as Error).message}`);
                    }
                  }}
                  className="text-red-500"
                >
                  削除
                </button>
              </div>
            </div>
            {c.phone && (
              <a href={`tel:${c.phone}`} className="mt-1 block text-sm text-brand underline">
                {c.phone}
              </a>
            )}
            {c.note && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">{c.note}</p>}
            {c.card_url && (
              <button onClick={() => setViewing(c)} className="mt-2 block" aria-label={`${c.name}の名刺を拡大`}>
                <img src={c.card_url} alt={`${c.name}の名刺`} loading="lazy" className="max-h-32 rounded-lg border border-gray-200 object-contain" />
              </button>
            )}
          </div>
        ),
      )}
      {form && !form.contact ? (
        <ContactForm facilityId={facilityId} contact={null} cardsReady={cardsReady} onSaved={saved} onCancel={() => setForm(null)} />
      ) : (
        <button onClick={() => setForm({ contact: null })} className="w-full rounded-lg border-2 border-dashed border-gray-300 py-2.5 text-sm font-medium text-gray-500">
          📇 担当者・名刺を追加
        </button>
      )}
      {viewing &&
        createPortal(
          <div className="fixed inset-0 z-[1400] flex flex-col bg-black" onClick={() => setViewing(null)}>
            <div className="flex items-center justify-between px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))] text-white">
              <span className="text-sm font-bold">{viewing.name}</span>
              <button className="grid h-10 w-10 place-items-center rounded-full bg-white/15 text-lg" aria-label="閉じる">✕</button>
            </div>
            <img src={viewing.card_url} alt={`${viewing.name}の名刺`} className="min-h-0 w-full flex-1 object-contain" />
          </div>,
          document.body,
        )}
    </div>
  );
}

function ContactForm({ facilityId, contact, cardsReady, onSaved, onCancel }: { facilityId: string; contact: Contact | null; cardsReady: boolean; onSaved: () => void; onCancel: () => void }) {
  const [saved, setSaved] = useState(contact); // 名刺だけ失敗したとき、担当者を二重に作らないため
  const [name, setName] = useState(contact?.name ?? "");
  const [role, setRole] = useState(contact?.role ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [note, setNote] = useState(contact?.note ?? "");
  const [card, setCard] = useState<{ blob: Blob; preview: string } | null>(null);
  const [removeCard, setRemoveCard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => void (card && URL.revokeObjectURL(card.preview)), [card]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      const blob = await shrinkImage(file);
      setCard({ blob, preview: URL.createObjectURL(blob) });
      setRemoveCard(false);
    } catch {
      setError("写真を読み込めませんでした。別の写真で試してください。");
    }
  };

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = { facility_id: facilityId, name: name.trim(), role, phone, note };
      const c = saved ? await store.updateContact(saved.id, data) : await store.createContact(data);
      setSaved(c);
      if (card) await store.setContactCard(c, card.blob);
      else if (removeCard) await store.setContactCard(c, null);
      onSaved();
    } catch (e) {
      setError(`保存できませんでした。もう一度お試しください。(${(e as Error).message})`);
      setBusy(false);
    }
  };

  const shown = card?.preview ?? (removeCard ? undefined : contact?.card_url);
  const inputClass = "w-full rounded border border-gray-300 bg-white px-2.5 py-2 text-sm";
  return (
    <div className="space-y-2 rounded-lg border border-brand-soft bg-brand-softer p-3">
      {cardsReady ? (
        <div className="space-y-1.5">
          {shown && <img src={shown} alt="名刺" className="max-h-44 w-full rounded-lg bg-white object-contain" />}
          <div className="flex gap-2">
            <label className="flex-1 cursor-pointer rounded-lg border border-brand-soft bg-white py-2 text-center text-sm font-medium text-brand">
              📷 {shown ? "名刺を撮り直す" : "名刺を撮る・選ぶ"}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  pick(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            {shown && (
              <button
                onClick={() => {
                  setCard(null);
                  setRemoveCard(!!contact?.card_path);
                }}
                className="px-2 text-xs text-red-500"
              >
                写真を外す
              </button>
            )}
          </div>
        </div>
      ) : (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">名刺の写真を使うには、データベースの設定(最初の1回だけ)が必要です。アプリの管理者にお知らせください。</p>
      )}
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="名前 *" className={inputClass} />
      <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="役職 (ケアマネ・連携室など)" className={inputClass} />
      <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="電話番号" className={inputClass} />
      <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="メモ" rows={2} className={inputClass} />
      {error && <p className="text-xs text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button onClick={submit} disabled={!name.trim() || busy} className="flex-1 rounded bg-brand py-2 text-sm font-medium text-white disabled:opacity-40">
          {busy ? "保存中…" : contact ? "保存する" : "追加する"}
        </button>
        <button onClick={saved && !contact ? onSaved : onCancel} disabled={busy} className="rounded border border-gray-300 px-3 py-2 text-sm">
          キャンセル
        </button>
      </div>
    </div>
  );
}
