-- The Feed and Social tabs now carry unread-count badges
-- (components/notification-badges-provider.tsx). Posts and messages were
-- already in the realtime publication (004_storage_and_realtime.sql), so a new
-- post or an incoming DM reaches the app while it sits on another tab -- but
-- `followers` was not, which left "someone followed you" as the one badge that
-- could only ever appear *after* opening the tab it was meant to advertise.
--
-- Add it. Only INSERTs are listened to and only with
-- `following_id=eq.<me>`, which realtime evaluates against the new row, so the
-- table's default replica identity is enough. No RLS change is needed either:
-- followers is already public-read ("Followers are viewable by everyone" in
-- scheme.sql), the same read that powers the follower lists and counts.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'followers'
  ) then
    alter publication supabase_realtime add table public.followers;
  end if;
end
$$;
