export type FacilityType = "kyotaku" | "takino" | "hospital" | "clinic" | "other";

export type FacilityStatus = "not_visited" | "visited" | "regular" | "referral";

export interface Facility {
  id: string;
  name: string;
  type: FacilityType;
  address: string;
  lat: number;
  lng: number;
  phone: string;
  status: FacilityStatus;
  note: string;
  referrals: Record<string, number>; // 拠点名 → その拠点への累計紹介件数
  care_manager_count: number; // ケアマネ人数 (主に居宅介護支援事業所)
  // 内部(併設)の訪問看護の有無。各事務所のスタッフが調べて登録する (null/未設定 = 未確認)
  inhouse_vn?: boolean | null;
  inhouse_vn_checked_by?: string;
  inhouse_vn_checked_at?: string | null;
  created_at: string;
  updated_at: string;
}

// 施設からの紹介件数の合計 (全拠点ぶん)
export function totalReferrals(f: Facility): number {
  return Object.values(f.referrals ?? {}).reduce((a, b) => a + b, 0);
}

// 営業先の写真(入り方・入口・駐車場などの説明用)
export interface FacilityPhoto {
  id: string;
  facility_id: string;
  path: string;
  caption: string;
  created_by: string;
  created_at: string;
  url: string; // 表示用URL(Supabaseでは期限付き)
}

export interface Contact {
  id: string;
  facility_id: string;
  name: string;
  role: string;
  phone: string;
  note: string;
  card_path?: string; // 名刺の写真の置き場所 (空 = なし)
  card_url?: string; // 名刺の表示用URL(保存はしない)
}

export type VisitOutcome = "greeting" | "consult" | "new_client" | "other";

export interface Visit {
  id: string;
  facility_id: string;
  visited_on: string;
  staff_name: string; // 訪問者。複数人で行った場合は「、」区切りで連結
  station_name: string;
  outcome: VisitOutcome;
  met: string; // 面談相手 (空 = 未選択)
  met_person: string; // 対応してくれた方の名前 (空 = 未入力)
  reaction: string; // 先方の反応 hot/warm/cold (空 = 未選択)
  memo: string;
  created_at: string;
}

// 訪問者は複数人を「、」で連結して1つの文字列に保存する
export const STAFF_SEPARATOR = "、";
export function splitStaff(staffName: string): string[] {
  return (staffName ?? "")
    .split(/[、,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}
export function joinStaff(names: string[]): string {
  return names.filter(Boolean).join(STAFF_SEPARATOR);
}

export interface Staff {
  id: string;
  station: string;
  name: string;
  created_at: string;
}

// 既定の店舗(拠点)。メンバー未登録でも選べるよう、選択肢に含める
export const KNOWN_STATIONS = [
  "あざみ野",
  "センター南",
  "上星川",
  "二俣川",
  "大倉山",
  "本部",
  "東戸塚",
  "瀬谷",
  "片倉",
  "茂原",
  "鹿児島中央",
];

// 上書き・削除される直前の内容(change_history)
export interface HistoryEntry {
  id: number | string;
  table_name: string;
  row_id: string;
  action: "UPDATE" | "DELETE";
  old_data: Visit;
  changed_at: string;
}

export type NewFacility = Omit<Facility, "id" | "created_at" | "updated_at">;
export type NewContact = Omit<Contact, "id" | "card_path" | "card_url">;
export type NewVisit = Omit<Visit, "id" | "created_at">;
export type NewStaff = Omit<Staff, "id" | "created_at">;

export const OUTCOMES: Record<VisitOutcome, { label: string; badge: string }> = {
  greeting: { label: "挨拶・情報提供", badge: "bg-gray-100 text-gray-700" },
  consult: { label: "相談あり", badge: "bg-sky-100 text-sky-800" },
  new_client: { label: "新規獲得!", badge: "bg-amber-200 text-amber-900 font-bold" },
  other: { label: "その他", badge: "bg-gray-100 text-gray-500" },
};

// 面談相手の選択肢
export const MET_OPTIONS = ["ケアマネ", "ケアマネ不在", "相談員・連携室", "医師", "看護師", "事務・受付", "不在"];

// 先方の反応
export const REACTIONS: Record<string, { label: string; badge: string }> = {
  hot: { label: "😊 好感触", badge: "bg-rose-100 text-rose-800" },
  warm: { label: "😐 ふつう", badge: "bg-gray-100 text-gray-600" },
  cold: { label: "😞 いまいち", badge: "bg-slate-200 text-slate-600" },
};

// メモ入力のワンタップ定型文
export const MEMO_TEMPLATES = [
  "パンフレットを渡した",
  "担当者不在",
  "ケアマネと面談",
  "また来てほしいとのこと",
  "空き状況を聞かれた",
  "後日連絡予定",
];

// 記録後に表示するねぎらいの言葉(成果ごと)
export const ENCOURAGEMENTS: Record<VisitOutcome, string[]> = {
  new_client: [
    "🎉 新規獲得おめでとうございます!大きな一歩です。",
    "🎊 やりましたね!この調子で近隣にも広げましょう。",
    "🌟 素晴らしい成果です。お疲れさまでした!",
  ],
  consult: [
    "👍 相談につながりましたね!1週間以内のフォローが決め手です。",
    "🙌 いい流れです。次の一手で新規につなげましょう。",
    "✨ 手ごたえアリ。記録お疲れさまでした!",
  ],
  greeting: [
    "お疲れさまでした!顔を出す積み重ねが信頼になります。",
    "🚶 1件ずつが未来の紹介につながります。ナイス営業!",
    "💪 コツコツが一番の近道。今日もお疲れさまです!",
  ],
  other: [
    "記録ありがとうございます!1件1件が力になります。",
    "お疲れさまでした!振り返りが次の成果をつくります。",
  ],
};
// 不在だったときの専用メッセージ
export const ABSENT_ENCOURAGEMENTS = [
  "残念、不在でしたね。でも足を運んだ事実が次につながります。名刺+資料を置けたら◎",
  "空振りも営業のうち。次回は時間帯を変えて再チャレンジ!お疲れさまでした。",
];

// short: 絞り込みボタン用の短い名前 / hint: どんな営業先かのひとこと説明
export const FACILITY_TYPES: Record<FacilityType, { label: string; short: string; icon: string; hint: string; color: string }> = {
  kyotaku: { label: "居宅介護支援", short: "居宅", icon: "🏠", hint: "ケアマネの事業所", color: "#e05d44" },
  takino: { label: "小多機・看多機", short: "小多機", icon: "🏢", hint: "小規模多機能・看護小規模", color: "#0d9488" },
  hospital: { label: "病院", short: "病院", icon: "🏥", hint: "地域連携室・退院調整", color: "#2f6fdb" },
  clinic: { label: "クリニック(訪問診療)", short: "訪問診療", icon: "🩺", hint: "診療所・在宅医", color: "#1f9d63" },
  other: { label: "その他", short: "その他", icon: "📍", hint: "上記以外の営業先", color: "#8b6bd1" },
};

export const FACILITY_STATUSES: Record<FacilityStatus, { label: string; badge: string }> = {
  not_visited: { label: "未訪問", badge: "bg-gray-200 text-gray-700" },
  visited: { label: "訪問済み", badge: "bg-sky-100 text-sky-800" },
  regular: { label: "定期訪問中", badge: "bg-emerald-100 text-emerald-800" },
  referral: { label: "紹介あり", badge: "bg-amber-100 text-amber-800" },
};
