-- 担当者に名刺の写真を1枚付けられるようにする(ファイルは非公開の facility-photos に保存)
alter table contacts add column if not exists card_path text not null default '';
