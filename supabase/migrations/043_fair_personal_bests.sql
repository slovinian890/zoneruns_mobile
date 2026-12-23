-- Personal bests on profiles, fixed in three places. The rest of the function
-- is the same as in 042:
-- 1. A second copy of a run, imported from Apple Health, no longer counts as the
--    longest or the fastest one. Titles and weekly totals already skip those.
-- 2. A drive or a ride that was recorded as a run can't be someone's best pace.
-- 3. "Most tiles" shows the day of the run. It was the day the server saved the
--    claim, in UTC, so a run just after midnight showed the day before.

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
      select coalesce(jsonb_agg(jsonb_build_array(c.hex_col, c.hex_row, c.level)), '[]'::jsonb)
      from (
        select hex_col, hex_row, level from public.hex_claims
        where user_id = p.id order by claimed_at desc limit 1000
      ) c),
    'bests', jsonb_build_object(
      'longest_run', (
        select jsonb_build_object('run_id', r.id, 'km', r.distance_km, 'date', r.run_date)
        from public.runs r
        where r.user_id = p.id and r.duplicate_of is null and r.distance_km > 0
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
  left join public.heroes hero on hero.id = p.active_hero_id
  left join public.user_heroes owned_hero on owned_hero.hero_id = hero.id and owned_hero.user_id = p.id
  where p.id = p_user_id and not public.is_blocked_with(p.id);
$$;
