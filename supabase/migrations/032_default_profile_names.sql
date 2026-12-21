-- handle_new_user()'s fallback (when a signup doesn't supply a username in
-- raw_user_meta_data -- Apple Sign In never does, and neither does a profile
-- added straight from the Supabase dashboard/SQL for testing) just copied the
-- email's local part into both username and display_name. profiles.username
-- is UNIQUE NOT NULL, so two signups sharing a local part (two throwaway
-- test emails, two Apple private-relay addresses, ...) made the whole signup
-- fail on a raw constraint-violation error instead of creating the account.
--
-- Give the fallback a deterministic-but-unique username (sanitized local
-- part, then +2, +3... on collision -- same idea as groups' invite codes,
-- not a random string) and a friendly display_name placeholder instead of
-- the email handle. Deliberately scoped to the fallback only: a username the
-- signup form actually supplied is still inserted as-is, so a real user
-- picking an already-taken name still gets today's "that name's taken" error
-- instead of being silently renamed.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_username text := new.raw_user_meta_data->>'username';
  v_base text;
  v_suffix int := 1;
begin
  if v_username is null then
    v_base := coalesce(nullif(regexp_replace(lower(split_part(new.email, '@', 1)), '[^a-z0-9_]', '', 'g'), ''), 'runner');
    v_username := v_base;

    while exists (select 1 from public.profiles where username = v_username) loop
      v_suffix := v_suffix + 1;
      v_username := v_base || v_suffix::text;
    end loop;
  end if;

  insert into public.profiles (id, username, display_name, email)
  values (
    new.id,
    v_username,
    coalesce(new.raw_user_meta_data->>'display_name', 'Janez'),
    new.email
  );

  insert into public.user_stats (user_id)
  values (new.id);

  insert into public.profile_settings (user_id)
  values (new.id);

  return new;
end;
$function$;
