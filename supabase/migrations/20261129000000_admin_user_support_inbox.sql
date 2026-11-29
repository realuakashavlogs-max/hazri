create table if not exists public.admin_support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_role text not null check (sender_role in ('user','admin')),
  message text not null check (char_length(trim(message)) between 1 and 5000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists admin_support_messages_user_created_idx on public.admin_support_messages(user_id, created_at);
alter table public.admin_support_messages enable row level security;
create policy "Users read own support thread" on public.admin_support_messages for select to authenticated using (user_id = (select auth.uid()));
create policy "Admins read all support threads" on public.admin_support_messages for select to authenticated using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
create policy "Users send support messages" on public.admin_support_messages for insert to authenticated with check (user_id = (select auth.uid()) and sender_id = (select auth.uid()) and sender_role = 'user');
create policy "Admins reply to support messages" on public.admin_support_messages for insert to authenticated with check (sender_id = (select auth.uid()) and sender_role = 'admin' and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
create policy "Admins mark support messages read" on public.admin_support_messages for update to authenticated using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin')) with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin'));
grant select, insert, update on public.admin_support_messages to authenticated;
