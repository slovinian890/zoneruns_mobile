-- Pushes for messages, group chat, new followers, reactions and comments.
--
-- A trigger notes the event in push_events and wakes the send-push Edge
-- Function, which collects what is waiting (claim_push_events) and hands it to
-- Expo. It starts here and not in the sender's app, so it also works for the
-- website and when the sender closes the app right after sending.
--
-- "Under attack" pushes keep their own path (009 and send-attack-push).

create extension if not exists pg_net;

-- ── What each phone wants, from the switches in Settings ──
-- Phones already registered did that for attack alerts only. The other two stay
-- off until the app version that has those switches registers the phone again.
alter table public.push_tokens
  add column if not exists attacks boolean not null default true,
  add column if not exists messages boolean not null default false,
  add column if not exists social boolean not null default false;

-- Replaced, not overloaded: with both around, a call from an older app (token
-- and platform only) would match two functions and fail.
drop function if exists public.register_push_token(text, text);

create or replace function public.register_push_token(
  p_token text,
  p_platform text,
  p_attacks boolean default true,
  p_messages boolean default false,
  p_social boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  -- One phone, one account: the token moves to whoever is signed in now (036).
  insert into public.push_tokens (user_id, token, platform, attacks, messages, social, updated_at)
  values (auth.uid(), p_token, p_platform, p_attacks, p_messages, p_social, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        attacks = excluded.attacks,
        messages = excluded.messages,
        social = excluded.social,
        updated_at = excluded.updated_at;
end;
$$;

revoke execute on function public.register_push_token(text, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.register_push_token(text, text, boolean, boolean, boolean) to authenticated;

-- ── Waiting to be sent ──
-- Who did what to whom, never the text of a message.
create table if not exists public.push_events (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('message', 'group_message', 'follow', 'reaction', 'comment')),
  -- The group for group_message, the post for reaction and comment, otherwise the actor.
  subject_id uuid not null,
  -- Which reaction it was.
  detail text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);

create index if not exists idx_push_events_waiting on public.push_events (created_at) where claimed_at is null;
create index if not exists idx_push_events_repeat on public.push_events (recipient_id, actor_id, kind, subject_id);
create index if not exists idx_push_events_actor on public.push_events (actor_id);

-- No policies on purpose: only the functions below touch it.
alter table public.push_events enable row level security;
revoke all on public.push_events from public, anon, authenticated;

create or replace function public.queue_push(
  p_recipients uuid[],
  p_actor uuid,
  p_kind text,
  p_subject uuid,
  p_detail text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.push_events (recipient_id, actor_id, kind, subject_id, detail)
  select r.id, p_actor, p_kind, p_subject, p_detail
  from unnest(p_recipients) as r(id)
  where r.id <> p_actor
    and exists (
      select 1 from public.push_tokens t
      where t.user_id = r.id
        and case when p_kind in ('message', 'group_message') then t.messages else t.social end
    )
    and not exists (
      select 1 from public.blocked_users b
      where (b.blocker_id = r.id and b.blocked_id = p_actor)
         or (b.blocker_id = p_actor and b.blocked_id = r.id)
    )
    -- Undoing and redoing a follow or a reaction doesn't buzz a second time.
    and (
      p_kind not in ('follow', 'reaction')
      or not exists (
        select 1 from public.push_events e
        where e.recipient_id = r.id and e.actor_id = p_actor and e.kind = p_kind and e.subject_id = p_subject
      )
    );

  -- Goes out after the transaction commits. The function takes no input and only
  -- sends what is waiting in push_events, so it needs no secret.
  if found then
    perform net.http_post(
      url := 'https://hmbbggdiuocbbmwohroq.supabase.co/functions/v1/send-push',
      body := '{}'::jsonb
    );
  end if;
exception when others then
  -- A push must never stop the message itself from being saved.
  raise warning 'queue_push failed: %', sqlerrm;
end;
$$;

revoke execute on function public.queue_push(uuid[], uuid, text, uuid, text) from public, anon, authenticated;

create or replace function public.push_on_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'messages' then
    perform public.queue_push(array[new.recipient_id], new.sender_id, 'message', new.sender_id);
  elsif tg_table_name = 'group_messages' then
    perform public.queue_push(
      array(select m.user_id from public.group_members m where m.group_id = new.group_id),
      new.sender_id, 'group_message', new.group_id
    );
  elsif tg_table_name = 'followers' then
    perform public.queue_push(array[new.following_id], new.follower_id, 'follow', new.follower_id);
  elsif tg_table_name = 'post_likes' then
    perform public.queue_push(
      array(select p.user_id from public.posts p where p.id = new.post_id),
      new.user_id, 'reaction', new.post_id, new.reaction
    );
  elsif tg_table_name = 'post_comments' then
    perform public.queue_push(
      array(select p.user_id from public.posts p where p.id = new.post_id),
      new.user_id, 'comment', new.post_id
    );
  end if;
  return null;
end;
$$;

revoke execute on function public.push_on_insert() from public, anon, authenticated;

drop trigger if exists push_on_insert on public.messages;
create trigger push_on_insert after insert on public.messages
  for each row execute function public.push_on_insert();
drop trigger if exists push_on_insert on public.group_messages;
create trigger push_on_insert after insert on public.group_messages
  for each row execute function public.push_on_insert();
drop trigger if exists push_on_insert on public.followers;
create trigger push_on_insert after insert on public.followers
  for each row execute function public.push_on_insert();
drop trigger if exists push_on_insert on public.post_likes;
create trigger push_on_insert after insert on public.post_likes
  for each row execute function public.push_on_insert();
drop trigger if exists push_on_insert on public.post_comments;
create trigger push_on_insert after insert on public.post_comments
  for each row execute function public.push_on_insert();

-- ── Collected by send-push ──
-- Hands out each event once, even when two calls run at the same time. Events
-- that waited longer than 10 minutes are old news and never go out.
create or replace function public.claim_push_events(p_limit integer default 100)
returns table (
  kind text,
  actor_id uuid,
  subject_id uuid,
  detail text,
  actor_name text,
  group_name text,
  unread_messages integer,
  tokens text[]
)
language sql
security definer
set search_path = ''
as $$
  with purged as (
    delete from public.push_events e where e.created_at < now() - interval '30 days'
  ),
  picked as (
    select e.id from public.push_events e
    where e.claimed_at is null and e.created_at > now() - interval '10 minutes'
    order by e.created_at
    limit p_limit
    for update skip locked
  ),
  claimed as (
    update public.push_events e set claimed_at = now()
    from picked where e.id = picked.id
    returning e.*
  )
  select
    c.kind,
    c.actor_id,
    c.subject_id,
    c.detail,
    coalesce(nullif(trim(p.display_name), ''), p.username),
    g.name,
    (select count(*)::integer from public.messages m where m.recipient_id = c.recipient_id and m.read_at is null),
    array(
      select t.token from public.push_tokens t
      where t.user_id = c.recipient_id
        and case when c.kind in ('message', 'group_message') then t.messages else t.social end
    )
  from claimed c
  join public.profiles p on p.id = c.actor_id
  left join public.groups g on c.kind = 'group_message' and g.id = c.subject_id
  order by c.created_at;
$$;

revoke execute on function public.claim_push_events(integer) from public, anon, authenticated;
grant execute on function public.claim_push_events(integer) to service_role;
