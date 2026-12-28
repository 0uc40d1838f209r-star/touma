import type { Facility } from "../types";

// 資料の営業先名と、登録済みの営業先を名前の近さで結びつける
const simplify = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .replace(/株式会社|有限会社|合同会社|(医療|社会福祉|一般社団|独立行政)法人(社団|財団)?|\((株|有)\)/g, "")
    .replace(/[\s・()「」]/g, "")
    .replace(/[ヶヵケが]/g, "ヶ");
const core = (name: string) => simplify(name).replace(/居宅介護支援(事業所|事業者|センター)?|指定/g, "");

function closeness(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length >= 3 && long.endsWith(short)) return 0.9;
  if (short.length >= 3 && long.includes(short)) return 0.7 + (0.2 * short.length) / long.length;
  const grams = (s: string) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const [x, y] = [grams(a), grams(b)];
  if (x.size + y.size === 0) return 0;
  return (0.8 * 2 * [...x].filter((g) => y.has(g)).length) / (x.size + y.size);
}

export interface Match {
  facility: Facility;
  score: number;
}

// 資料のファイル名に「旭区」などがあれば、その地域の営業先を優先する
export function findMatches(name: string, facilities: Facility[], fileName: string): Match[] {
  const area = fileName.normalize("NFC").replace(/営業先|アクセス/g, " ").match(/[^\s_\-0-9.]{1,6}?[区市町村]/)?.[0];
  return facilities
    .map((facility) => ({
      facility,
      score:
        Math.max(closeness(simplify(name), simplify(facility.name)), 0.98 * closeness(core(name), core(facility.name))) +
        (area && facility.address.includes(area) ? 0.1 : 0),
    }))
    .filter((m) => m.score >= 0.4)
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);
}

// 自動で選んでよいのは、十分に近く、次の候補とはっきり差があるときだけ
export function confidentMatch(matches: Match[]): Facility | null {
  const [first, second] = matches;
  return first && first.score >= 0.88 && (!second || first.score - second.score >= 0.05) ? first.facility : null;
}
