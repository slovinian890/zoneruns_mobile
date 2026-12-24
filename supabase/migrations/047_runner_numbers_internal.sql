-- 045 made runner_numbers() see everyone's runs, so nobody may call it
-- directly any more: it would also count for people who are blocked.
-- get_profile_card() and get_rivalry() still use it, and they check for blocks first.
revoke execute on function public.runner_numbers(uuid, date) from public, anon, authenticated;
