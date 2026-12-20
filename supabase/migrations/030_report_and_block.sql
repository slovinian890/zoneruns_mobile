-- Reporting and blocking for user-generated content
-- (App Store Review Guideline 1.2: apps with user content must let people
-- report objectionable content and block abusive users).
--
-- Blocking works in both directions and is enforced in the database with
-- RESTRICTIVE row-level-security policies, so posts, comments, direct
-- messages, group messages, realtime updates and get_conversations() all
-- stop showing content between the two users without any query changes.

-- ── Blocked users ──
create table if not exists public.blocked_users (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

alter table public.blocked_users enable row level security;

drop policy if exists "Users see their own blocks" on public.blocked_users;
create policy "Users see their own blocks"
on public.blocked_users for select
using (auth.uid() = blocker_id);

drop policy if exists "Users block others" on public.blocked_users;
create policy "Users block others"
on public.blocked_users for insert
with check (auth.uid() = blocker_id);

drop policy if exists "Users unblock others" on public.blocked_users;
create policy "Users unblock others"
on public.blocked_users for delete
using (auth.uid() = blocker_id);

-- True when the signed-in user blocked `other`, or `other` blocked them.
-- security definer so it can see blocks made by the other person too.
create or replace function public.is_blocked_with(other uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.blocked_users
    where (blocker_id = auth.uid() and blocked_id = other)
       or (blocker_id = other and blocked_id = auth.uid())
  );
$$;

revoke all on function public.is_blocked_with(uuid) from public, anon;
grant execute on function public.is_blocked_with(uuid) to authenticated;

-- ── Hide content between blocked users ──
drop policy if exists "Hide posts from blocked users" on public.posts;
create policy "Hide posts from blocked users"
on public.posts as restrictive for select
using (not public.is_blocked_with(user_id));

drop policy if exists "Hide comments from blocked users" on public.post_comments;
create policy "Hide comments from blocked users"
on public.post_comments as restrictive for select
using (not public.is_blocked_with(user_id));

drop policy if exists "Hide messages from blocked users" on public.messages;
create policy "Hide messages from blocked users"
on public.messages as restrictive for select
using (not public.is_blocked_with(sender_id) and not public.is_blocked_with(recipient_id));

drop policy if exists "No messages to blocked users" on public.messages;
create policy "No messages to blocked users"
on public.messages as restrictive for insert
with check (not public.is_blocked_with(recipient_id));

drop policy if exists "Hide group messages from blocked users" on public.group_messages;
create policy "Hide group messages from blocked users"
on public.group_messages as restrictive for select
using (not public.is_blocked_with(sender_id));

-- ── Reports ──
-- Reviewed by the developer in the Supabase dashboard (Table Editor →
-- content_reports). Apple expects action on a report within 24 hours.
create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles(id) on delete set null,
  reported_user_id uuid references public.profiles(id) on delete cascade,
  content_type text not null check (content_type in ('user', 'post', 'comment', 'message', 'group_message')),
  content_id uuid,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists idx_content_reports_open on public.content_reports(created_at) where status = 'open';

alter table public.content_reports enable row level security;

drop policy if exists "Users file reports" on public.content_reports;
create policy "Users file reports"
on public.content_reports for insert
with check (auth.uid() = reporter_id);
