// 住所から「市」「区」を取り出す(エリア別の集計用)
// 例: 神奈川県横浜市青葉区… → city: 横浜市 / ward: 横浜市青葉区
//     千葉県茂原市…         → city: 茂原市 / ward: 茂原市
//     千葉県長生郡一宮町…   → city: 長生郡一宮町 / ward: 長生郡一宮町

export interface Area {
  city: string;
  ward: string;
}

export const UNKNOWN_AREA = "(住所不明)";

const PREF = /^(東京都|北海道|京都府|大阪府|.{2,3}県)/;

// 区を持つ政令指定都市(それ以外の「○○地区」などを区と誤認しないため)
const DESIGNATED_CITIES = new Set([
  "札幌市", "仙台市", "さいたま市", "千葉市", "横浜市", "川崎市", "相模原市", "新潟市", "静岡市", "浜松市",
  "名古屋市", "京都市", "大阪市", "堺市", "神戸市", "岡山市", "広島市", "北九州市", "福岡市", "熊本市",
]);

export function parseArea(address: string): Area {
  const a = (address ?? "")
    .replace(/\s/g, "")
    .replace(/^〒?\d{3}-?\d{4}/, "")
    .replace(PREF, "");
  let m = a.match(/^(.+?市)(.{1,4}?区)/); // 政令市の区
  if (m && DESIGNATED_CITIES.has(m[1])) return { city: m[1], ward: m[1] + m[2] };
  m = a.match(/^(.+?市)/);
  if (m) return { city: m[1], ward: m[1] };
  m = a.match(/^(.{1,4}?区)/); // 東京23区
  if (m) return { city: m[1], ward: m[1] };
  m = a.match(/^(.+?郡)(.+?[町村])/);
  if (m) return { city: m[1] + m[2], ward: m[1] + m[2] };
  return { city: UNKNOWN_AREA, ward: UNKNOWN_AREA };
}

// "YYYY-MM" の月をずらす
export function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// 端末の日付での今月 "YYYY-MM"
export function currentYm(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// "2026-12" → "12月"(今年以外は "2025年12月")
export function ymLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return y === new Date().getFullYear() ? `${m}月` : `${y}年${m}月`;
}
