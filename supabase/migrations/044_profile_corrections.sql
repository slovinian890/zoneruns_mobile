-- Small corrections to the profile functions from 042 and 043. Everything not
-- listed here is unchanged.

-- Blocked runners can't look up each other's numbers by calling this directly.
create or replace function public.runner_numbers(p_user_id uuid, p_today date)
returns table (tiles integer, month_km numeric, streak integer, longest_streak integer)
language sql
stable
set search_path to 'public'
as $$
  with streaks as (
    select count(*)::int as days, max(d) as last_day
    from (
      select d, d - (row_number() over (order by d))::int as streak_key
      from (select distinct run_date as d from public.runs where user_id = p_user_id and run_date <= p_today) run_days
    ) keyed
    group by streak_key
  )
  select
    (select count(*)::int from public.hex_claims where user_id = p_user_id),
    (select coalesce(sum(distance_km), 0) from public.runs
      where user_id = p_user_id and duplicate_of is null
        and run_date >= date_trunc('month', p_today)::date and run_date <= p_today),
    -- Yesterday still counts: today's run may be ahead.
    coalesce((select max(days) from streaks where last_day >= p_today - 1), 0),
    coalesce((select max(days) from streaks), 0)
  where not public.is_blocked_with(p_user_id);
$$;

-- 1. Tiles come sorted by place. In order of time they gave away the way someone
--    ran, and so where they start and finish.
-- 2. A hero only shows while the runner owns it, so it always has a level.
-- 3. A drive or a ride recorded as a run can't be the longest run either.
create or replace function public.get_profile_card(p_user_id uuid, p_today date)
returns jsonb
language sql
stable
set search_path to 'public', 'extensions'
as $$
  select jsonb_build_object(
    'id', p.id,
    'username', p.username,
    'display_name', p.display_name,
    'bio', p.bio,
    'location', p.location,
    'avatar_url', p.avatar_url,
    'trail_color', p.trail_color,
    'is_premium', p.is_premium,
    -- Saved Premium looks are kept through a lapse but not shown.
    'hex_skin', case when p.is_premium then p.premium_hex_skin else 'solid' end,
    'banner_theme', case when banner.premium_only and not p.is_premium then 'plain' else p.banner_theme end,
    'title', case when title.slug is not null then
      jsonb_build_object('slug', title.slug, 'name', title.name, 'color', title.color) end,
    'hero', case when hero.id is not null then
      jsonb_build_object('id', hero.id, 'slug', hero.slug, 'name', hero.name, 'rarity', hero.rarity, 'tier', owned_hero.tier) end,
    'followers', (select count(*) from public.followers f where f.following_id = p.id),
    'following', (select count(*) from public.followers f where f.follower_id = p.id),
    'is_following', exists (
      select 1 from public.followers f where f.follower_id = (select auth.uid()) and f.following_id = p.id),
    'tiles', n.tiles,
    'month_km', n.month_km,
    'streak', n.streak,
    'cells', (
      select coalesce(jsonb_agg(jsonb_build_array(c.hex_col, c.hex_row, c.level) order by c.hex_col, c.hex_row), '[]'::jsonb)
      from (
        select hex_col, hex_row, level from public.hex_claims
        where user_id = p.id order by claimed_at desc limit 1000
      ) c),
    'bests', jsonb_build_object(
      'longest_run', (
        select jsonb_build_object('run_id', r.id, 'km', r.distance_km, 'date', r.run_date)
        from public.runs r
        where r.user_id = p.id and r.duplicate_of is null and r.distance_km > 0
          and (r.duration is null or extract(epoch from r.duration) >= 132 * r.distance_km)
        order by r.distance_km desc, r.run_date limit 1),
      -- Under 1 km the GPS is too rough to call it a pace. Faster than the world
      -- record over 1 km (2:12) was a car or a bike.
      'best_pace', (
        select jsonb_build_object('run_id', r.id, 'seconds_per_km', round(extract(epoch from r.duration) / r.distance_km), 'date', r.run_date)
        from public.runs r
        where r.user_id = p.id and r.duplicate_of is null and r.distance_km >= 1
          and extract(epoch from r.duration) >= 132 * r.distance_km
        order by extract(epoch from r.duration) / r.distance_km, r.run_date limit 1),
      'most_tiles', (
        select jsonb_build_object('run_id', c.run_id, 'tiles', public.claimed_tile_count(c.area_m2, c.geom),
          'date', coalesce(r.run_date, c.created_at::date))
        from public.territory_claims c left join public.runs r on r.id = c.run_id
        where c.user_id = p.id and c.area_m2 > 0
        order by c.area_m2 desc limit 1),
      'longest_streak', n.longest_streak),
    'showcase', (
      select coalesce(jsonb_agg(pinned.item order by pinned.ord), '[]'::jsonb)
      from (
        select listed.ord, case listed.item->>'kind'
          when 'badge' then (
            select jsonb_build_object('kind', 'badge', 'id', a.id, 'title', a.title, 'icon', a.icon,
              'category', a.category, 'requirement_value', a.requirement_value)
            from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
            where ua.user_id = p.id and a.id = (listed.item->>'id')::uuid)
          when 'hero' then (
            select jsonb_build_object('kind', 'hero', 'id', h.id, 'slug', h.slug, 'name', h.name,
              'rarity', h.rarity, 'tier', uh.tier)
            from public.user_heroes uh join public.heroes h on h.id = uh.hero_id
            where uh.user_id = p.id and h.id = (listed.item->>'id')::uuid)
          when 'run' then (
            select jsonb_build_object('kind', 'run', 'id', r.id, 'km', r.distance_km, 'date', r.run_date,
              'seconds_per_km', case when r.distance_km > 0 then round(extract(epoch from r.duration) / r.distance_km) end)
            from public.runs r
            where r.user_id = p.id and r.id = (listed.item->>'id')::uuid)
        end as item
        from jsonb_array_elements(p.showcase) with ordinality as listed(item, ord)
      ) pinned
      where pinned.item is not null),
    'badges', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'description', a.description,
        'icon', a.icon, 'category', a.category, 'requirement_value', a.requirement_value,
        'earned_at', ua.earned_at) order by ua.earned_at desc), '[]'::jsonb)
      from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
      where ua.user_id = p.id)
  )
  from public.profiles p
  cross join lateral public.runner_numbers(p.id, p_today) n
  left join public.banner_themes banner on banner.slug = p.banner_theme
  left join public.titles title on title.slug = p.title_slug
  left join public.user_heroes owned_hero on owned_hero.hero_id = p.active_hero_id and owned_hero.user_id = p.id
  left join public.heroes hero on hero.id = owned_hero.hero_id
  where p.id = p_user_id and not public.is_blocked_with(p.id);
$$;

-- Also says how many coins there are when they aren't enough, for the app to show.
create or replace function public.buy_banner(p_theme text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user_id uuid := auth.uid();
  v_theme public.banner_themes%rowtype;
  v_coins integer;
begin
  if v_user_id is null then
    return jsonb_build_object('success', false, 'reason', 'not_signed_in');
  end if;

  select * into v_theme from public.banner_themes where slug = p_theme;
  if not found or v_theme.premium_only or v_theme.coin_cost = 0 then
    return jsonb_build_object('success', false, 'reason', 'not_for_sale');
  end if;

  -- The insert comes first: a second tap waits here and is never charged.
  insert into public.user_banners (user_id, theme_slug) values (v_user_id, p_theme)
  on conflict do nothing;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'already_owned');
  end if;

  update public.user_stats set coins = coins - v_theme.coin_cost
  where user_id = v_user_id and coins >= v_theme.coin_cost
  returning coins into v_coins;
  if not found then
    delete from public.user_banners where user_id = v_user_id and theme_slug = p_theme;
    return jsonb_build_object('success', false, 'reason', 'not_enough_coins', 'cost', v_theme.coin_cost,
      'coins', (select coins from public.user_stats where user_id = v_user_id));
  end if;

  insert into public.coin_transactions (user_id, amount, distance_km, kind)
  values (v_user_id, -v_theme.coin_cost, 0, 'banner');

  return jsonb_build_object('success', true, 'coins', v_coins);
end;
$$;
