import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  Contact,
  Facility,
  FacilityPhoto,
  HistoryEntry,
  NewContact,
  NewFacility,
  NewStaff,
  NewVisit,
  Staff,
  Visit,
} from "../types";
import type { Store } from "./store";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anonKey ? createClient(url, anonKey) : null;

function client(): SupabaseClient {
  if (!supabase) throw new Error("Supabase が設定されていません");
  return supabase;
}

function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  if (result.data === null) throw new Error("データが取得できませんでした");
  return result.data;
}

// エラーメッセージから「存在しない列名」を取り出す
// 例: "column visits.met_person does not exist" / "Could not find the 'met_person' column"
function missingColumnOf(message: string): string | null {
  const m =
    message.match(/column\s+(?:\w+\.)?["']?(\w+)["']?\s+does not exist/i) ||
    message.match(/find the ["'](\w+)["'] column/i) ||
    message.match(/["'](\w+)["'] column/i);
  return m ? m[1] : null;
}

// migration がまだの環境でも、足りない列「だけ」を外して保存する。
// (以前は列エラーで関係ない列まで一括で捨てていたため、反応や成果が消えていた)
async function writeStrippingMissing<T>(
  run: (payload: Record<string, unknown>) => PromiseLike<{ data: T | null; error: { message: string } | null }>,
  initial: Record<string, unknown>,
): Promise<T> {
  let payload = { ...initial };
  for (let i = 0; i < 8; i++) {
    const result = await run(payload);
    if (result.error && result.error.message.includes("column")) {
      const col = missingColumnOf(result.error.message);
      if (col && col in payload) {
        delete payload[col];
        continue;
      }
    }
    return unwrap<T>(result);
  }
  throw new Error("保存に失敗しました(列の不一致)");
}

// 写真ファイルの置き場所(Storage のバケット。非公開)
const PHOTO_BUCKET = "facility-photos";

// 写真の行に表示用の期限付きURL(1時間)を付ける
async function withPhotoUrls(rows: Omit<FacilityPhoto, "url">[]): Promise<FacilityPhoto[]> {
  if (rows.length === 0) return [];
  const { data, error } = await client().storage.from(PHOTO_BUCKET).createSignedUrls(rows.map((r) => r.path), 3600);
  if (error) throw new Error(error.message);
  const urlByPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
  return rows.map((r) => ({ ...r, url: urlByPath.get(r.path) ?? "" }));
}

export const supabaseStore: Store = {
  async listFacilities() {
    // Supabase は 1 リクエスト最大 1000 行のため、全件をページングで取得する
    const all: Facility[] = [];
    const page = 1000;
    for (let from = 0; ; from += page) {
      const batch = unwrap<Facility[]>(
        await client()
          .from("facilities")
          .select("*")
          .order("created_at")
          .range(from, from + page - 1),
      );
      all.push(...batch);
      if (batch.length < page) break;
    }
    return all;
  },
  async createFacility(data: NewFacility) {
    return writeStrippingMissing<Facility>(
      (payload) => client().from("facilities").insert(payload).select().single(),
      data as unknown as Record<string, unknown>,
    );
  },
  async updateFacility(id: string, patch: Partial<NewFacility>) {
    return writeStrippingMissing<Facility>(
      (payload) => client().from("facilities").update(payload).eq("id", id).select().single(),
      { ...patch, updated_at: new Date().toISOString() } as unknown as Record<string, unknown>,
    );
  },
  async deleteFacility(id: string) {
    // 写真ファイルも片付ける(写真の表がまだ無い環境などで失敗しても、施設の削除は続ける)
    const photos = await client().from("facility_photos").select("path").eq("facility_id", id);
    if (!photos.error && photos.data.length > 0) {
      await client().storage.from(PHOTO_BUCKET).remove(photos.data.map((p) => p.path));
    }
    const cards = await client().from("contacts").select("card_path").eq("facility_id", id).neq("card_path", "");
    if (!cards.error && cards.data.length > 0) {
      await client().storage.from(PHOTO_BUCKET).remove(cards.data.map((c) => c.card_path));
    }
    const { error } = await client().from("facilities").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listContacts(facilityId: string) {
    const rows = unwrap<Contact[]>(
      await client().from("contacts").select("*").eq("facility_id", facilityId).order("name"),
    );
    const paths = rows.flatMap((c) => (c.card_path ? [c.card_path] : []));
    if (paths.length === 0) return rows;
    // 名刺の写真が読めなくても、担当者の一覧は表示する
    const { data } = await client().storage.from(PHOTO_BUCKET).createSignedUrls(paths, 3600);
    const urlByPath = new Map((data ?? []).map((d) => [d.path, d.signedUrl]));
    return rows.map((c) => (c.card_path ? { ...c, card_url: urlByPath.get(c.card_path) ?? undefined } : c));
  },
  async createContact(data: NewContact) {
    return unwrap<Contact>(
      await client().from("contacts").insert(data).select().single(),
    );
  },
  async updateContact(id: string, patch: Partial<NewContact>) {
    return unwrap<Contact>(
      await client().from("contacts").update(patch).eq("id", id).select().single(),
    );
  },
  async deleteContact(id: string) {
    const { data, error } = await client().from("contacts").delete().eq("id", id).select();
    if (error) throw new Error(error.message);
    const paths = ((data ?? []) as Contact[]).flatMap((c) => (c.card_path ? [c.card_path] : []));
    if (paths.length > 0) await client().storage.from(PHOTO_BUCKET).remove(paths);
  },
  async contactCardsReady() {
    const { error } = await client().from("contacts").select("card_path").limit(1);
    return !error || !error.message.includes("card_path");
  },
  async setContactCard(contact: Contact, image: Blob | null) {
    const bucket = client().storage.from(PHOTO_BUCKET);
    let path = "";
    if (image) {
      path = `cards/${contact.id}/${crypto.randomUUID()}.jpg`;
      const up = await bucket.upload(path, image, { contentType: "image/jpeg" });
      if (up.error) throw new Error(up.error.message);
    }
    const { error } = await client().from("contacts").update({ card_path: path }).eq("id", contact.id);
    if (error) {
      if (path) await bucket.remove([path]);
      throw new Error(error.message);
    }
    if (contact.card_path) await bucket.remove([contact.card_path]);
  },

  async listVisits(facilityId: string) {
    return unwrap<Visit[]>(
      await client()
        .from("visits")
        .select("*")
        .eq("facility_id", facilityId)
        .order("visited_on", { ascending: false }),
    );
  },
  async listAllVisits() {
    const all: Visit[] = [];
    const page = 1000;
    for (let from = 0; ; from += page) {
      const batch = unwrap<Visit[]>(
        await client()
          .from("visits")
          .select("*")
          .order("visited_on", { ascending: false })
          .order("id")
          .range(from, from + page - 1),
      );
      all.push(...batch);
      if (batch.length < page) break;
    }
    return all;
  },
  async createVisit(data: NewVisit) {
    return writeStrippingMissing<Visit>(
      (payload) => client().from("visits").insert(payload).select().single(),
      data as unknown as Record<string, unknown>,
    );
  },
  async updateVisit(id: string, patch: Partial<NewVisit>) {
    return writeStrippingMissing<Visit>(
      (payload) => client().from("visits").update(payload).eq("id", id).select().single(),
      patch as unknown as Record<string, unknown>,
    );
  },
  async deleteVisit(id: string) {
    const { error } = await client().from("visits").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listStaff() {
    const result = await client().from("staff").select("*").order("station").order("name");
    // staff テーブルの migration がまだの環境では空の名簿として扱う
    if (result.error) return [];
    return (result.data ?? []) as Staff[];
  },
  async createStaff(data: NewStaff) {
    return unwrap<Staff>(await client().from("staff").insert(data).select().single());
  },
  async deleteStaff(id: string) {
    const { error } = await client().from("staff").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },

  async listStations() {
    const result = await client().from("stations").select("name").order("created_at");
    // stations テーブルの migration がまだの環境では空として扱う
    if (result.error) return [];
    return ((result.data ?? []) as { name: string }[]).map((r) => r.name);
  },
  async createStation(name: string) {
    const { error } = await client().from("stations").insert({ name });
    if (error && !error.message.includes("duplicate")) {
      throw new Error(
        error.message.includes("stations")
          ? "拠点を保存する準備(SQL)がまだです。管理者に連絡してください。"
          : error.message,
      );
    }
  },
  async deleteStation(name: string) {
    const { error } = await client().from("stations").delete().eq("name", name);
    if (error) throw new Error(error.message);
  },

  async listPhotos(facilityId: string) {
    const rows = unwrap<Omit<FacilityPhoto, "url">[]>(
      await client().from("facility_photos").select("*").eq("facility_id", facilityId).order("created_at"),
    );
    return withPhotoUrls(rows);
  },
  async addPhoto(facilityId: string, image: Blob, caption: string, createdBy: string) {
    const path = `${facilityId}/${crypto.randomUUID()}.jpg`;
    const up = await client().storage.from(PHOTO_BUCKET).upload(path, image, { contentType: "image/jpeg" });
    if (up.error) throw new Error(up.error.message);
    const row = unwrap<Omit<FacilityPhoto, "url">>(
      await client().from("facility_photos").insert({ facility_id: facilityId, path, caption, created_by: createdBy }).select().single(),
    );
    return (await withPhotoUrls([row]))[0];
  },
  async updatePhotoCaption(id: string, caption: string) {
    const { error } = await client().from("facility_photos").update({ caption }).eq("id", id);
    if (error) throw new Error(error.message);
  },
  async deletePhoto(photo: FacilityPhoto) {
    const { error } = await client().from("facility_photos").delete().eq("id", photo.id);
    if (error) throw new Error(error.message);
    await client().storage.from(PHOTO_BUCKET).remove([photo.path]);
  },

  async listVisitHistory(facilityId?: string) {
    let q = client()
      .from("change_history")
      .select("*")
      .eq("table_name", "visits")
      .order("changed_at", { ascending: false })
      .limit(100);
    if (facilityId) q = q.eq("old_data->>facility_id", facilityId);
    const result = await q;
    // 履歴テーブルの migration がまだの環境では空として扱う
    if (result.error) return [];
    return (result.data ?? []) as HistoryEntry[];
  },
  async restoreVisit(old: Visit) {
    // 同じ id で書き戻す(削除済みなら作り直し、残っていれば上書き)
    return writeStrippingMissing<Visit>(
      (payload) => client().from("visits").upsert(payload).select().single(),
      old as unknown as Record<string, unknown>,
    );
  },
};
