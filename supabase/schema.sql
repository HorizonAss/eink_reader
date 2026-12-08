-- 墨读 · Supabase 初始化脚本
-- 在 Supabase Dashboard → SQL Editor 中整段运行一次。
-- 运行后到 Authentication → Users 创建一个邮箱/密码账号，并用它登录阅读器。

create extension if not exists pgcrypto;

create table if not exists public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  hash text not null,
  title text not null,
  author text,
  format text,
  filename text,
  size bigint not null default 0,
  chapter_count integer not null default 0,
  total_chars integer not null default 0,
  storage_path text not null,
  created_at timestamptz not null default now(),
  unique (user_id, hash)
);

create table if not exists public.progress (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  chapter_index integer not null default 0,
  page_fraction real not null default 0,
  scroll_fraction real,
  percent integer not null default 0,
  finished boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, book_id)
);

create index if not exists books_user_created_idx
  on public.books (user_id, created_at desc);
create index if not exists progress_user_updated_idx
  on public.progress (user_id, updated_at desc);

alter table public.books enable row level security;
alter table public.progress enable row level security;

-- PostgREST checks table privileges before RLS. Grant only to authenticated;
-- the policies below still restrict every row to its owner.
grant usage on schema public to authenticated;
grant select, insert, delete on public.books to authenticated;
grant select, insert, update, delete on public.progress to authenticated;

drop policy if exists "books_select_own" on public.books;
drop policy if exists "books_insert_own" on public.books;
drop policy if exists "books_delete_own" on public.books;

create policy "books_select_own" on public.books
  for select to authenticated
  using (user_id = auth.uid());

create policy "books_insert_own" on public.books
  for insert to authenticated
  with check (user_id = auth.uid());

create policy "books_delete_own" on public.books
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists "progress_own" on public.progress;
create policy "progress_own" on public.progress
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- 私有存储桶：每本书放在 <user_id>/<hash>.<ext>
insert into storage.buckets (id, name, public)
values ('books', 'books', false)
on conflict (id) do update set public = false;

drop policy if exists "books_storage_select_own" on storage.objects;
drop policy if exists "books_storage_insert_own" on storage.objects;
drop policy if exists "books_storage_update_own" on storage.objects;
drop policy if exists "books_storage_delete_own" on storage.objects;

create policy "books_storage_select_own" on storage.objects
  for select to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "books_storage_insert_own" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "books_storage_update_own" on storage.objects
  for update to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "books_storage_delete_own" on storage.objects
  for delete to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text);
