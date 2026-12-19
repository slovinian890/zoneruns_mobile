-- In-app account deletion (App Store Review Guideline 5.1.1(v)).
--
-- Deleting the auth.users row cascades to public.profiles, and every other
-- user-owned table references profiles with ON DELETE CASCADE / SET NULL, so
-- one delete removes runs, posts, messages, territory, coins, heroes, etc.
-- Storage files (avatars, post-images) are removed by the app through the
-- storage API before this runs, because Supabase blocks direct SQL deletes
-- on storage.objects.

create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in';
  end if;

  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
