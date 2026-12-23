-- One phone, one account. A push token belongs to a phone, not to a runner, so
-- when a second runner signed in on the same phone their registration hit the
-- first runner's row and row-level security refused it. The second runner got
-- no attack alerts, and the phone kept getting the first runner's.
--
-- This hands the token to whoever is signed in now. It needs SECURITY DEFINER
-- to update a row that still belongs to the previous account.
create or replace function public.register_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  insert into public.push_tokens (user_id, token, platform, updated_at)
  values (auth.uid(), p_token, p_platform, now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = excluded.updated_at;
end;
$$;

-- New functions are executable by everyone unless that is taken away.
revoke execute on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
