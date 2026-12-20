-- ① 内部(併設)の訪問看護の有無。各事務所のスタッフが調べて登録する
--    null = 未確認 / true = あり / false = なし
alter table facilities add column if not exists inhouse_vn boolean;
alter table facilities add column if not exists inhouse_vn_checked_by text not null default '';
alter table facilities add column if not exists inhouse_vn_checked_at timestamptz;

-- ② 営業先の写真(入り方・入口・駐車場など、文章だけでは伝わらない説明用)
create table if not exists facility_photos (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references facilities (id) on delete cascade,
  path text not null,                 -- Storage(facility-photos)の中のファイルの場所
  caption text not null default '',   -- 写真の説明文
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists facility_photos_facility_idx on facility_photos (facility_id);
alter table facility_photos enable row level security;
drop policy if exists "team read photos" on facility_photos;
create policy "team read photos" on facility_photos for select to authenticated using (true);
drop policy if exists "team write photos" on facility_photos;
create policy "team write photos" on facility_photos for insert to authenticated with check (true);
drop policy if exists "team update photos" on facility_photos;
create policy "team update photos" on facility_photos for update to authenticated using (true);
drop policy if exists "team delete photos" on facility_photos;
create policy "team delete photos" on facility_photos for delete to authenticated using (true);

-- 写真ファイルの置き場所(非公開: ログインしたスタッフだけが見られる)
insert into storage.buckets (id, name, public)
values ('facility-photos', 'facility-photos', false)
on conflict (id) do nothing;
drop policy if exists "team read facility photos" on storage.objects;
create policy "team read facility photos" on storage.objects for select to authenticated using (bucket_id = 'facility-photos');
drop policy if exists "team upload facility photos" on storage.objects;
create policy "team upload facility photos" on storage.objects for insert to authenticated with check (bucket_id = 'facility-photos');
drop policy if exists "team delete facility photos" on storage.objects;
create policy "team delete facility photos" on storage.objects for delete to authenticated using (bucket_id = 'facility-photos');
