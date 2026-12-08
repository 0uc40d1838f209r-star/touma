// 厚労省オープンデータから営業先(居宅介護支援・病院・診療所)を Supabase に取り込むスクリプト
//
// 使い方:
//   1. データを用意 (UTF-8 CSV。ファイル名は以下に揃える):
//        jigyosho_430.csv … 居宅介護支援: https://www.mhlw.go.jp/content/12300000/jigyosho_430.csv
//        jigyosho_730.csv … 小規模多機能型居宅介護: https://www.mhlw.go.jp/content/12300000/jigyosho_730.csv
//        jigyosho_770.csv … 看護小規模多機能型居宅介護: https://www.mhlw.go.jp/content/12300000/jigyosho_770.csv
//        hospital.csv     … 病院 施設票 (医療情報ネット オープンデータの zip を解凍してリネーム)
//        clinic.csv       … 診療所 施設票 (同上)
//        最新の zip URL は https://www.mhlw.go.jp/stf/seisakunitsuite/bunya/kenkou_iryou/iryou/newpage_43373.html に掲載
//        (自動実行は .github/workflows/update-facilities.yml がこの手順を毎月実行する)
//   2. 実行:
//        SUPABASE_URL=... SUPABASE_ANON_KEY=... APP_ID=... APP_PASSWORD=... \
//        node scripts/import-facilities.mjs --data-dir <CSVのあるフォルダ> [--dry-run] [--limit N]
//          [--area 茂原市,長生村,...]  … そのエリア(住所に含まれる語)の登録状況と追加件数を表示
//          [--compare-only]          … 登録済みデータと比べて表示するだけで、書き込みはしない
//          [--max-new N]             … 一度に登録する上限(既定 2000。超えたら書き込まずに中止)
//
// 対象地域や取り込み対象は下の CITIES / SOURCES を編集する。

import { readFileSync } from "node:fs";
import { join } from "node:path";

// city を "" にすると県全域が対象になる
const CITIES = [
  { pref: "神奈川県", city: "川崎市" },
  { pref: "神奈川県", city: "横浜市" },
  { pref: "千葉県", city: "" }, // 千葉県全域
  { pref: "鹿児島県", city: "鹿児島市" },
];

// 医療機関ファイルの「都道府県コード」との対応
const PREF_CODE = { 神奈川県: "14", 千葉県: "12", 鹿児島県: "46" };

const args = process.argv.slice(2);
const getArg = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const DATA_DIR = getArg("--data-dir") ?? "data";
const DRY_RUN = args.includes("--dry-run");
const LIMIT = getArg("--limit") ? Number(getArg("--limit")) : Infinity;
const COMPARE_ONLY = args.includes("--compare-only");
const AREAS = (getArg("--area") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
const areaOf = (address) => AREAS.find((a) => (address ?? "").includes(a));
const TYPE_LABEL = { kyotaku: "居宅", takino: "小多機看多機", hospital: "病院", clinic: "診療所", other: "その他" };

const SUPABASE_URL = process.env.SUPABASE_URL;
const ANON_KEY = process.env.SUPABASE_ANON_KEY;
const APP_ID = process.env.APP_ID;
const APP_PASSWORD = process.env.APP_PASSWORD;
if (!DRY_RUN && (!SUPABASE_URL || !ANON_KEY || !APP_ID || !APP_PASSWORD)) {
  console.error("環境変数 SUPABASE_URL / SUPABASE_ANON_KEY / APP_ID / APP_PASSWORD を設定してください");
  process.exit(1);
}

// ---- CSV パーサ (引用符・埋め込み改行対応) ----
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0] !== "") rows.push(row);
  }
  return rows;
}

function loadCsv(file) {
  const text = readFileSync(join(DATA_DIR, file), "utf-8").replace(/^﻿/, "");
  const rows = parseCsv(text);
  const header = rows[0];
  const col = (name) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`${file}: 列「${name}」が見つかりません`);
    return i;
  };
  return { rows: rows.slice(1), col };
}

// ---- 各データソースの抽出 ----
// 介護サービス情報公表システムの事業所ファイル (居宅・小多機・看多機で列構成が同じ)
function extractKaigo(file, type) {
  const { rows, col } = loadCsv(file);
  const cPref = col("都道府県名");
  const cCity = col("市区町村名");
  const cName = col("事業所名");
  const cAddr = col("住所");
  const cLat = col("緯度");
  const cLng = col("経度");
  const cPhone = col("電話番号");
  const out = [];
  for (const r of rows) {
    if (!CITIES.some((c) => r[cPref] === c.pref && (r[cCity] ?? "").startsWith(c.city))) continue;
    out.push({
      name: r[cName],
      type,
      address: r[cAddr],
      lat: Number(r[cLat]),
      lng: Number(r[cLng]),
      phone: r[cPhone] ?? "",
    });
  }
  return out;
}

function extractMedical(file, type) {
  const { rows, col } = loadCsv(file);
  const cName = col("正式名称");
  const cPrefCode = col("都道府県コード");
  const cAddr = col("所在地");
  const cLat = col("所在地座標（緯度）");
  const cLng = col("所在地座標（経度）");
  const out = [];
  for (const r of rows) {
    const addr = r[cAddr] ?? "";
    const code = String(r[cPrefCode] ?? "").padStart(2, "0");
    const hit = CITIES.some((c) =>
      c.city === ""
        ? code === PREF_CODE[c.pref] // 県全域: 都道府県コードで判定(住所に県名が無い行も拾う)
        : addr.startsWith(c.pref + c.city),
    );
    if (!hit) continue;
    out.push({
      name: r[cName],
      type,
      address: addr,
      lat: Number(r[cLat]),
      lng: Number(r[cLng]),
      phone: "",
    });
  }
  return out;
}

// ---- Supabase ----
async function login() {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email: `${APP_ID}@staff.eigyo-map.local`, password: APP_PASSWORD }),
  });
  if (!res.ok) throw new Error(`ログイン失敗: ${await res.text()}`);
  return (await res.json()).access_token;
}

async function fetchExisting(token) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/facilities?select=name,address,type&order=created_at&offset=${from}&limit=1000`,
      { headers: { apikey: ANON_KEY, Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error(`既存データ取得失敗: ${await res.text()}`);
    const batch = await res.json();
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  return rows;
}

// ---- 同じ施設かどうかの判定(表記ゆれ・法人名の付け外し・手入力の登録に対応) ----
// 例: 三橋眼科医院 と 医療法人社団ＭＲＳ三橋眼科医院 / 医療法人社団永生会　新八千代病院 と 新八千代病院
const CORP_PREFIX = /^(社会医療法人|特定医療法人|医療法人|社会福祉法人|一般社団法人|公益社団法人|一般財団法人|公益財団法人|地方独立行政法人|独立行政法人|国立研究開発法人|特定非営利活動法人|NPO法人|株式会社|有限会社|合同会社)(社団|財団)?/;
// 「クリニック」「居宅介護支援事業所」など、どの施設にも付く一般的な語
const GENERIC = /(クリニック|医院|病院|診療所|整形外科|内科|外科|小児科|皮膚科|眼科|歯科|耳鼻咽喉科|ケアプランセンター|ケアプラン|居宅介護支援事業所|居宅介護支援センター|居宅介護支援|在宅介護支援センター|介護支援センター|ケアセンター|センター|事業所)/g;
const distinctPart = (core) => core.replace(GENERIC, "");
function nameCore(name) {
  let n = (name ?? "").normalize("NFKC").replace(/[\s　・]/g, "");
  if (CORP_PREFIX.test(n)) {
    n = n.replace(CORP_PREFIX, "");
    // 「○○会」までが法人名。ただし残りが「クリニック」だけのような一般語なら、会も施設名の一部とみなす
    const rest = n.replace(/^.{1,8}?会/, "");
    if (distinctPart(rest).length >= 2) n = rest;
  }
  return n;
}
// 住所 → { 市区町村(政令市は区まで), 町名(番地の前まで) }
function place(address) {
  const a = (address ?? "").normalize("NFKC").replace(/\s/g, "").replace(/^(東京都|北海道|京都府|大阪府|.{2,3}県)/, "");
  const m = a.match(/^(.+?郡)?(.+?[市区町村])(.{1,4}?区)?/);
  if (!m) return { city: "", town: "" };
  const city = m[2] + (m[2].endsWith("市") && m[3] ? m[3] : "");
  const rest = a.slice(a.indexOf(city) + city.length);
  return { city, town: rest.replace(/[0-9０-９一二三四五六七八九十]+(丁目|番|-|ー|−|－).*$/, "").replace(/[0-9].*$/, "") };
}
function buildMatcher(existingRows) {
  const byPlace = new Map(); // "市区町村|種別" → [{ 名前の芯, 町名 }]
  for (const f of existingRows) {
    const { city, town } = place(f.address);
    const k = `${city}|${f.type}`;
    if (!byPlace.has(k)) byPlace.set(k, []);
    byPlace.get(k).push({ core: nameCore(f.name), town });
  }
  return (f) => {
    const core = nameCore(f.name);
    const { city, town } = place(f.address);
    const weak = distinctPart(core).length <= 2; // 「中村医院」のようなよくある名前は町名も一致するときだけ同じとみなす
    return (byPlace.get(`${city}|${f.type}`) ?? []).some((e) => {
      if (weak && e.town !== town) return false;
      // 完全一致か、片方がもう片方を含む(一般語を除いた固有の部分が3文字以上あるときだけ)
      return e.core === core || (Math.min(distinctPart(e.core).length, distinctPart(core).length) >= 3 && (e.core.includes(core) || core.includes(e.core)));
    });
  };
}

// --area 指定時: エリア × 種別ごとに「データ上の件数 / 登録済み / 未登録」を表示し、未登録の施設名も出す
function reportArea(existingRows, isRegistered) {
  const table = new Map(); // "エリア|種別" → { data, registered, missing: [] }
  const cell = (area, type) => {
    const k = `${area}|${TYPE_LABEL[type] ?? type}`;
    if (!table.has(k)) table.set(k, { data: 0, registered: 0, missing: [] });
    return table.get(k);
  };
  for (const f of valid) {
    const area = areaOf(f.address);
    if (!area) continue;
    const c = cell(area, f.type);
    c.data++;
    if (isRegistered(f)) c.registered++;
    else c.missing.push(f.name);
  }
  const inDb = existingRows.filter((f) => areaOf(f.address));
  console.log(`\n===== エリア別の登録状況 (${AREAS.join("・")}) =====`);
  console.log(`アプリに登録済みのエリア内施設: ${inDb.length} 件`);
  for (const [k, c] of [...table.entries()].sort()) {
    console.log(`${k}: データ ${c.data} / 登録済み ${c.registered} / 未登録 ${c.missing.length}`);
    for (const name of c.missing) console.log(`    未登録: ${name}`);
  }
  const skipped = skippedRecords.filter((f) => areaOf(f.address));
  for (const f of skipped) console.log(`    座標が無く取り込めない: ${TYPE_LABEL[f.type]} ${f.name} (${f.address})`);
  console.log("=====\n");
}

async function insertBatch(token, records) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/facilities`, {
    method: "POST",
    headers: {
      apikey: ANON_KEY,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(records),
  });
  if (!res.ok) throw new Error(`insert 失敗: ${res.status} ${await res.text()}`);
}

// ---- main ----
const candidates = [
  ...extractKaigo("jigyosho_430.csv", "kyotaku"),
  ...extractKaigo("jigyosho_730.csv", "takino"), // 小規模多機能型居宅介護
  ...extractKaigo("jigyosho_770.csv", "takino"), // 看護小規模多機能型居宅介護
  ...extractMedical("hospital.csv", "hospital"),
  ...extractMedical("clinic.csv", "clinic"),
];

// ---- 座標が無い施設は住所から位置を推定する (国土地理院の住所検索。無料・キー不要) ----
const GEOCODED_NOTE = "地図の位置は住所から推定しています(番地まで特定できない場合があります)";

// 結果の市区町村が住所と食い違うもの(同名の地名に当たった等)は使わない
function sameMunicipality(address, title) {
  const m = title.replace(/^(東京都|北海道|京都府|大阪府|.{2,3}県)/, "").match(/^(.+?郡)?(.+?[市区町村])/);
  return !!m && address.includes(m[2]);
}

async function geocodeAddress(address) {
  const res = await fetch(`https://msearch.gsi.go.jp/address-search/AddressSearch?q=${encodeURIComponent(address)}`);
  if (!res.ok) return null;
  const hit = (await res.json()).find((r) => sameMunicipality(address, r.properties?.title ?? ""));
  if (!hit) return null;
  const [lng, lat] = hit.geometry.coordinates;
  return { lat, lng };
}

const inJapan = (c) => Number.isFinite(c.lat) && Number.isFinite(c.lng) && c.lat > 20 && c.lat < 46 && c.lng > 122 && c.lng < 154;

const valid = [];
let skippedNoCoord = 0;
const skippedRecords = [];
const seen = new Set();
const toGeocode = [];
const accept = (c, note = "") => {
  const key = `${c.name}|${c.address}`;
  if (seen.has(key)) return; // ファイル内重複
  seen.add(key);
  valid.push({ ...c, status: "not_visited", note });
};
for (const c of candidates) {
  if (!c.name) continue;
  // 座標なし・日本の範囲外(緯度経度の入れ違い等の誤データ)は住所から推定する
  if (!inJapan(c)) toGeocode.push(c);
  else accept(c);
}
let geocoded = 0;
for (const c of toGeocode) {
  const pos = c.address ? await geocodeAddress(c.address).catch(() => null) : null;
  if (pos) {
    geocoded++;
    accept({ ...c, ...pos }, GEOCODED_NOTE);
  } else {
    skippedNoCoord++;
    skippedRecords.push(c);
  }
  await new Promise((r) => setTimeout(r, 150)); // 国土地理院のサーバーに負担をかけないよう間隔をあける
}
if (toGeocode.length > 0) console.log(`座標なし ${toGeocode.length} 件のうち ${geocoded} 件を住所から位置推定しました`);

const byType = valid.reduce((m, f) => ((m[f.type] = (m[f.type] ?? 0) + 1), m), {});
console.log(`抽出: ${valid.length} 件 (居宅 ${byType.kyotaku ?? 0} / 小多機看多機 ${byType.takino ?? 0} / 病院 ${byType.hospital ?? 0} / 診療所 ${byType.clinic ?? 0})、座標なし等スキップ: ${skippedNoCoord}`);

if (DRY_RUN) {
  console.log("dry-run のため書き込みしません。サンプル3件:");
  console.log(valid.slice(0, 3));
  process.exit(0);
}

const token = await login();
const existingRows = await fetchExisting(token);
const existing = new Set(existingRows.map((f) => `${f.name}|${f.address}`));
const sameAsExisting = buildMatcher(existingRows);
const isRegistered = (f) => existing.has(`${f.name}|${f.address}`) || sameAsExisting(f);
if (AREAS.length > 0) reportArea(existingRows, isRegistered);
const notExact = valid.filter((f) => !existing.has(`${f.name}|${f.address}`));
const unseen = notExact.filter((f) => !sameAsExisting(f));
console.log(`名前の表記ゆれ・法人名の違いだけで登録済みとみなした: ${notExact.length - unseen.length} 件`);
const fresh = unseen.slice(0, LIMIT);
console.log(`既存 ${existing.size} 件との重複を除き ${fresh.length} 件を登録します`);
const reportAdded = (label) => {
  if (AREAS.length === 0) return;
  const added = fresh.filter((f) => areaOf(f.address));
  console.log(`エリア内で${label}: ${added.length} 件`);
  for (const f of added) console.log(`    追加: ${areaOf(f.address)} ${TYPE_LABEL[f.type]} ${f.name}`);
};
// 安全装置: 判定の不具合などで一度に大量登録しないよう、上限を超えたら書き込まずに止める
const MAX_NEW = Number(getArg("--max-new") ?? 2000);
if (!COMPARE_ONLY && fresh.length > MAX_NEW) {
  reportAdded("追加される予定");
  console.error(`登録予定が ${fresh.length} 件と多すぎるため中止しました (上限 ${MAX_NEW} 件。意図どおりなら --max-new で上限を上げてください)`);
  process.exit(1);
}
if (COMPARE_ONLY) {
  reportAdded("追加される予定");
  console.log("--compare-only のため書き込みしません");
  process.exit(0);
}

const BATCH = 500;
for (let i = 0; i < fresh.length; i += BATCH) {
  await insertBatch(token, fresh.slice(i, i + BATCH));
  console.log(`  ${Math.min(i + BATCH, fresh.length)} / ${fresh.length}`);
}
reportAdded("今回追加");
console.log("完了");
