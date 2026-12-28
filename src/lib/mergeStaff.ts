import type { Staff, Visit } from "../types";
import { joinStaff, splitStaff } from "../types";
import { getIdentity, setIdentity } from "./identity";
import { store } from "./store";

// 名前の候補。staffId が無いものは「名簿には無いが、訪問記録に残っている名前」
export interface PersonEntry {
  key: string;
  name: string;
  station: string;
  staffId?: string;
}

// 表記ゆれ(空白・全角半角)を無視した比較用の名前
export const normalizeName = (name: string) => name.normalize("NFKC").replace(/\s/g, "");

export function listPeople(roster: Staff[], visits: Visit[]): PersonEntry[] {
  const people: PersonEntry[] = roster.map((s) => ({ key: s.id, name: s.name, station: s.station, staffId: s.id }));
  const known = new Set(roster.map((s) => s.name.trim()));
  for (const v of visits) {
    for (const name of splitStaff(v.staff_name)) {
      if (known.has(name)) continue;
      known.add(name);
      people.push({ key: `visit:${name}`, name, station: "" });
    }
  }
  return people;
}

// 同じ人かもしれない組み合わせ(同名、または「車田」と「車田 花子」のような片方だけ短い名前)
export function similarPairs(people: PersonEntry[]): { from: PersonEntry; to: PersonEntry }[] {
  const pairs: { from: PersonEntry; to: PersonEntry }[] = [];
  people.forEach((a, i) => {
    for (const b of people.slice(i + 1)) {
      const [x, y] = [normalizeName(a.name), normalizeName(b.name)];
      if (Math.min(x.length, y.length) < 2 || !(x.startsWith(y) || y.startsWith(x))) continue;
      // 残す側は名簿にある人。どちらも名簿にあれば、長い(フルネームの)ほう
      const keepA = a.staffId && b.staffId ? x.length >= y.length : !!a.staffId;
      const [from, to] = keepA ? [b, a] : [a, b];
      if (to.staffId) pairs.push({ from, to });
    }
  });
  return pairs;
}

// まとめると名前が書き換わる訪問記録。
// 別店舗に同じ名前の人が名簿に残る場合は、その人の記録を巻き込まないよう店舗が同じ記録だけにする
export function visitsToRename(from: PersonEntry, to: PersonEntry, roster: Staff[], visits: Visit[]): Visit[] {
  const oldName = from.name.trim();
  if (oldName === to.name.trim()) return [];
  const namesake = roster.some((s) => s.id !== from.staffId && s.name.trim() === oldName);
  return visits.filter(
    (v) => splitStaff(v.staff_name).includes(oldName) && (!namesake || v.station_name === from.station),
  );
}

// from を to にまとめる。記録を先に直し、名簿から消すのは最後(途中で失敗しても、もう一度実行すれば続きから直せる)
export async function mergePeople(from: PersonEntry, to: PersonEntry): Promise<number> {
  const [roster, visits] = await Promise.all([store.listStaff(), store.listAllVisits()]);
  if (!roster.some((s) => s.id === to.staffId)) throw new Error("残す人が名簿に見つかりません。画面を開き直してください。");
  const oldName = from.name.trim();
  const newName = to.name.trim();
  const targets = visitsToRename(from, to, roster, visits);
  for (const v of targets) {
    const names = splitStaff(v.staff_name).map((n) => (n === oldName ? newName : n));
    await store.updateVisit(v.id, { staff_name: joinStaff([...new Set(names)]) });
  }
  if (from.staffId) await store.deleteStaff(from.staffId);
  // この端末の担当者が消した側なら、残した側に切り替える
  const me = getIdentity();
  if (me && me.name.trim() === oldName && (!from.station || me.station === from.station)) {
    setIdentity({ station: to.station, name: newName });
  }
  return targets.length;
}
