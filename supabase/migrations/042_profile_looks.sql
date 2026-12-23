-- Profile looks: banner themes, titles, the showcase, and the reads behind the
-- new profile screens.
--
-- 1. banner_themes and titles are catalogs. user_banners and user_titles say who
--    owns what, and only the functions below write to them.
-- 2. profiles.banner_theme, title_slug and showcase can't be changed by writing
--    to the table directly, so nobody can wear something they haven't earned.
-- 3. get_profile_card and get_rivalry return nothing for blocked people.
--    get_month_review and get_my_run_heat only ever read the caller's own runs.

-- ---------------------------------------------------------------- catalogs --

create table if not exists public.banner_themes (
  slug text primary key,
  name text not null,
  coin_cost integer not null default 0 check (coin_cost >= 0),
  premium_only boolean not null default false,
  sort_order integer not null
);

insert into public.banner_themes (slug, name, coin_cost, premium_only, sort_order) values
  ('plain',  'Plain',  0,   false, 0),
  ('dawn',   'Dawn',   100, false, 1),
  ('sunset', 'Sunset', 150, false, 2),
  ('night',  'Night',  0,   true,  3)
on conflict (slug) do update
  set name = excluded.name, coin_cost = excluded.coin_cost,
      premium_only = excluded.premium_only, sort_order = excluded.sort_order;

create table if not exists public.titles (
  slug text primary key,
  name text not null,
  requirement text not null,
  metric text not null check (metric in
    ('runs', 'early_runs', 'night_runs', 'longest_streak', 'longest_km', 'total_km', 'tiles_taken', 'tiles_held')),
  goal integer not null check (goal > 0),
  color text not null,
  sort_order integer not null
);

insert into public.titles (slug, name, requirement, metric, goal, color, sort_order) values
  ('pathfinder',    'Pathfinder',    'Finish 10 runs',                          'runs',           10,   '#7BDFC2', 0),
  ('early_bird',    'Early Bird',    'Finish 10 runs before 8 in the morning',  'early_runs',     10,   '#F4E97A', 1),
  ('night_owl',     'Night Owl',     'Finish 10 runs between 21:00 and 6:00',   'night_runs',     10,   '#F7C48A', 2),
  ('streak_keeper', 'Streak Keeper', 'Run 7 days in a row',                     'longest_streak', 7,    '#F7C48A', 3),
  ('long_hauler',   'Long Hauler',   'Run 10 km in one go',                     'longest_km',     10,   '#7BDFC2', 4),
  ('hundred_club',  'Hundred Club',  'Run 100 km in total',                     'total_km',       100,  '#F4E97A', 5),
  ('tile_thief',    'Tile Thief',    'Take 50 tiles from rivals',               'tiles_taken',    50,   '#FF9F9E', 6),
  ('land_baron',    'Land Baron',    'Hold 100 tiles at the same time',         'tiles_held',     100,  '#6FD6E3', 7),
  ('zone_legend',   'Zone Legend',   'Finish 1000 runs',                        'runs',           1000, '#6FD6E3', 8)
on conflict (slug) do update
  set name = excluded.name, requirement = excluded.requirement, metric = excluded.metric,
      goal = excluded.goal, color = excluded.color, sort_order = excluded.sort_order;

create table if not exists public.user_banners (
  user_id uuid not null references public.profiles(id) on delete cascade,
  theme_slug text not null references public.banner_themes(slug) on delete cascade,
  bought_at timestamptz not null default now(),
  primary key (user_id, theme_slug)
);

-- A title stays earned even if its number drops later (lost tiles, a deleted run).
create table if not exists public.user_titles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  title_slug text not null references public.titles(slug) on delete cascade,
  earned_at timestamptz not null default now(),
  primary key (user_id, title_slug)
);

create index if not exists idx_user_banners_theme on public.user_banners (theme_slug);
create index if not exists idx_user_titles_title on public.user_titles (title_slug);

alter table public.banner_themes enable row level security;
alter table public.titles enable row level security;
alter table public.user_banners enable row level security;
alter table public.user_titles enable row level security;

revoke all on public.banner_themes, public.titles, public.user_banners, public.user_titles
  from public, anon, authenticated;
grant select on public.banner_themes, public.titles, public.user_banners, public.user_titles to authenticated;
grant all on public.banner_themes, public.titles, public.user_banners, public.user_titles to service_role;

drop policy if exists "Signed-in users see the banner themes" on public.banner_themes;
create policy "Signed-in users see the banner themes" on public.banner_themes
  for select to authenticated using (true);

drop policy if exists "Signed-in users see the titles" on public.titles;
create policy "Signed-in users see the titles" on public.titles
  for select to authenticated using (true);

drop policy if exists "Users see their own banners" on public.user_banners;
create policy "Users see their own banners" on public.user_banners
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users see their own titles" on public.user_titles;
create policy "Users see their own titles" on public.user_titles
  for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------- profile columns --

alter table public.profiles
  add column if not exists banner_theme text not null default 'plain'
    references public.banner_themes(slug) on update cascade on delete set default,
  add column if not exists title_slug text
    references public.titles(slug) on update cascade on delete set null,
  add column if not exists showcase jsonb not null default '[]'::jsonb
    check (jsonb_typeof(showcase) = 'array');

-- Runs with the caller's rights on purpose: a direct write arrives as
-- 'authenticated', a write from the functions below as their owner.
create or replace function public.protect_profile_looks()
returns trigger
language plpgsql
set search_path to 'public'
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.banner_theme := 'plain';
      new.title_slug := null;
      new.showcase := '[]'::jsonb;
    else
      new.banner_theme := old.banner_theme;
      new.title_slug := old.title_slug;
      new.showcase := old.showcase;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_looks on public.profiles;
create trigger trg_protect_profile_looks
  before insert or update on public.profiles
  for each row execute function public.protect_profile_looks();

alter table public.coin_transactions drop constraint if exists coin_transactions_kind_check;
alter table public.coin_transactions add constraint coin_transactions_kind_check check (kind in (
  'run', 'login', 'fortify', 'bounty_place', 'bounty_payout', 'bounty_refund',
  'purchase', 'purchase_refund', 'banner'));

-- ------------------------------------------------------------------ writes --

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
    return jsonb_build_object('success', false, 'reason', 'not_enough_coins', 'cost', v_theme.coin_cost);
  end if;

  insert into public.coin_transactions (user_id, amount, distance_km, kind)
  values (v_user_id, -v_theme.coin_cost, 0, 'banner');

  return jsonb_build_object('success', true, 'coins', v_coins);
end;
$$;

-- Null means "leave it as it is". The app only sends what the runner changed,
-- so a skin or banner saved during Premium survives a lapse.
create or replace function public.save_profile_look(
  p_trail_color text default null,
  p_hex_skin text default null,
  p_banner text default null,
  p_hero_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user_id uuid := auth.uid();
  v_is_premium boolean;
  v_banner public.banner_themes%rowtype;
begin
  select is_premium into v_is_premium from public.profiles where id = v_user_id;
  if not found then
    return jsonb_build_object('success', false, 'reason', 'not_signed_in');
  end if;

  if p_trail_color is not null and p_trail_color !~ '^#[0-9A-Fa-f]{6}$' then
    return jsonb_build_object('success', false, 'reason', 'bad_color');
  end if;

  if p_hex_skin is not null then
    if p_hex_skin not in ('solid', 'rainbow', 'gold', 'sparkle') then
      return jsonb_build_object('success', false, 'reason', 'not_found');
    end if;
    if p_hex_skin <> 'solid' and not v_is_premium then
      return jsonb_build_object('success', false, 'reason', 'premium_only');
    end if;
  end if;

  if p_banner is not null then
    select * into v_banner from public.banner_themes where slug = p_banner;
    if not found then
      return jsonb_build_object('success', false, 'reason', 'not_found');
    end if;
    if v_banner.premium_only and not v_is_premium then
      return jsonb_build_object('success', false, 'reason', 'premium_only');
    end if;
    if v_banner.coin_cost > 0 and not exists (
      select 1 from public.user_banners where user_id = v_user_id and theme_slug = p_banner
    ) then
      return jsonb_build_object('success', false, 'reason', 'not_owned');
    end if;
  end if;

  if p_hero_id is not null and not exists (
    select 1 from public.user_heroes where user_id = v_user_id and hero_id = p_hero_id
  ) then
    return jsonb_build_object('success', false, 'reason', 'not_owned');
  end if;

  update public.profiles set
    trail_color = coalesce(p_trail_color, trail_color),
    premium_hex_skin = coalesce(p_hex_skin, premium_hex_skin),
    banner_theme = coalesce(p_banner, banner_theme),
    active_hero_id = coalesce(p_hero_id, active_hero_id)
  where id = v_user_id;

  return jsonb_build_object('success', true);
end;
$$;

-- Every title with the caller's progress. Titles reached since the last call
-- are stored here, and is_new says which ones.
create or replace function public.get_my_titles()
returns table (
  slug text, name text, requirement text, color text,
  goal integer, progress numeric, earned boolean, is_new boolean
)
language sql
volatile
security definer
set search_path to 'public'
as $$
  with my_runs as (
    select run_date, run_time, distance_km
    from public.runs
    where user_id = (select auth.uid()) and duplicate_of is null
  ),
  streaks as (
    -- Days in a row share the same (day - position).
    select count(*) as days
    from (
      select d - (row_number() over (order by d))::int as streak_key
      from (select distinct run_date as d from my_runs) run_days
    ) keyed
    group by streak_key
  ),
  numbers(metric, value) as (
    select 'runs', count(*)::numeric from my_runs
    union all
    select 'early_runs', count(*) from my_runs where run_time >= time '04:00' and run_time < time '08:00'
    union all
    select 'night_runs', count(*) from my_runs where run_time >= time '21:00' or run_time < time '06:00'
    union all
    select 'longest_streak', coalesce(max(days), 0) from streaks
    union all
    select 'longest_km', coalesce(max(distance_km), 0) from my_runs
    union all
    select 'total_km', coalesce(sum(distance_km), 0) from my_runs
    union all
    select 'tiles_taken', coalesce(sum((victim->>'zones_lost')::int), 0)
      from public.territory_claims c, jsonb_array_elements(coalesce(c.stolen_from, '[]'::jsonb)) as victim
      where c.user_id = (select auth.uid())
    union all
    select 'tiles_held', count(*) from public.hex_claims where user_id = (select auth.uid())
  ),
  newly_earned as (
    insert into public.user_titles (user_id, title_slug)
    select (select auth.uid()), t.slug
    from public.titles t join numbers n on n.metric = t.metric
    where n.value >= t.goal and (select auth.uid()) is not null
    on conflict do nothing
    returning title_slug
  )
  select t.slug, t.name, t.requirement, t.color, t.goal, n.value,
    owned.title_slug is not null or fresh.title_slug is not null,
    fresh.title_slug is not null
  from public.titles t
  join numbers n on n.metric = t.metric
  left join public.user_titles owned on owned.title_slug = t.slug and owned.user_id = (select auth.uid())
  left join newly_earned fresh on fresh.title_slug = t.slug
  order by t.sort_order;
$$;

-- Null takes the title off.
create or replace function public.set_my_title(p_slug text)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if p_slug is not null and not exists (
    select 1 from public.user_titles where user_id = v_user_id and title_slug = p_slug
  ) then
    return false;
  end if;

  update public.profiles set title_slug = p_slug where id = v_user_id;
  return found;
end;
$$;

-- p_items: [{"kind": "badge" | "hero" | "run", "id": uuid}, ...]. Anything the
-- caller doesn't own is dropped. Returns what was saved.
create or replace function public.set_my_showcase(p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_user_id uuid := auth.uid();
  v_saved jsonb;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'The showcase must be a list';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'id', id) order by first_at), '[]'::jsonb)
  into v_saved
  from (
    select kind, id, min(ord) as first_at
    from (
      select item->>'kind' as kind, item->>'id' as id, ord
      from jsonb_array_elements(p_items) with ordinality as listed(item, ord)
    ) wanted
    where case kind
      when 'badge' then exists (
        select 1 from public.user_achievements where user_id = v_user_id and achievement_id::text = wanted.id)
      when 'hero' then exists (
        select 1 from public.user_heroes where user_id = v_user_id and hero_id::text = wanted.id)
      when 'run' then exists (
        select 1 from public.runs where user_id = v_user_id and runs.id::text = wanted.id)
      else false
    end
    group by kind, id
    order by first_at
    limit 4
  ) kept;

  update public.profiles set showcase = v_saved where id = v_user_id;
  return v_saved;
end;
$$;

-- ------------------------------------------------------------------- reads --

-- Tiles, km this month and streaks of one runner. p_today is the date on the
-- caller's phone, because run_date is a local date too.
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
    coalesce((select max(days) from streaks), 0);
$$;

-- How many tiles a claim captured. Claims store area, and a tile's real size
-- depends on how far north it is.
create or replace function public.claimed_tile_count(p_area_m2 numeric, p_geom extensions.geometry)
returns integer
language sql
stable
set search_path to 'public', 'extensions'
as $$
  select coalesce(round(p_area_m2 / extensions.ST_Area(public.hex_polygon(h.col, h.h_row)::extensions.geography)), 0)::int
  from (select extensions.ST_PointOnSurface(p_geom) as pt) spot
  cross join lateral public.lonlat_to_hex(extensions.ST_X(spot.pt), extensions.ST_Y(spot.pt)) h;
$$;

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
        where r.user_id = p.id and r.distance_km > 0
        order by r.distance_km desc, r.run_date limit 1),
      -- Under 1 km the GPS is too rough to call it a pace.
      'best_pace', (
        select jsonb_build_object('run_id', r.id, 'seconds_per_km', round(extract(epoch from r.duration) / r.distance_km), 'date', r.run_date)
        from public.runs r
        where r.user_id = p.id and r.distance_km >= 1 and r.duration > interval '0'
        order by extract(epoch from r.duration) / r.distance_km, r.run_date limit 1),
      'most_tiles', (
        select jsonb_build_object('run_id', c.run_id, 'tiles', public.claimed_tile_count(c.area_m2, c.geom), 'date', c.created_at::date)
        from public.territory_claims c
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

-- "They took" comes from the caller's attack notifications, which ghost runs
-- never write, so this can't give a ghost run away.
create or replace function public.get_rivalry(p_user_id uuid, p_today date)
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  select jsonb_build_object(
    'me', (select to_jsonb(n) from public.runner_numbers((select auth.uid()), p_today) n),
    'them', (select to_jsonb(n) from public.runner_numbers(p_user_id, p_today) n),
    'i_took', (
      select coalesce(sum((victim->>'zones_lost')::int), 0)
      from public.territory_claims c, jsonb_array_elements(coalesce(c.stolen_from, '[]'::jsonb)) as victim
      where c.user_id = (select auth.uid()) and victim->>'user_id' = p_user_id::text),
    'they_took', (
      select coalesce(sum(a.zones_lost), 0) from public.attack_notifications a
      where a.victim_id = (select auth.uid()) and a.attacker_id = p_user_id)
  )
  where (select auth.uid()) is not null and not public.is_blocked_with(p_user_id);
$$;

-- The caller's month in numbers. p_month is any day in that month.
create or replace function public.get_month_review(p_month date)
returns jsonb
language sql
stable
set search_path to 'public', 'extensions'
as $$
  with span as (
    select date_trunc('month', p_month)::date as first_day,
      (date_trunc('month', p_month) + interval '1 month')::date as next_month,
      (date_trunc('month', p_month) - interval '1 month')::date as month_before
  ),
  month_runs as (
    select r.id, r.title, r.run_date, r.distance_km, extract(epoch from r.duration) as seconds
    from public.runs r, span
    where r.user_id = (select auth.uid()) and r.duplicate_of is null
      and r.run_date >= span.first_day and r.run_date < span.next_month
  ),
  claims as (
    select c.area_m2, c.geom, coalesce(c.stolen_from, '[]'::jsonb) as stolen_from
    from public.territory_claims c join month_runs r on r.id = c.run_id
  ),
  taken as (
    select (victim->>'user_id')::uuid as rival_id, sum((victim->>'zones_lost')::int)::int as tiles
    from claims, jsonb_array_elements(claims.stolen_from) as victim
    group by 1
  ),
  lost as (
    select a.attacker_id as rival_id, sum(a.zones_lost)::int as tiles
    from public.attack_notifications a, span
    where a.victim_id = (select auth.uid()) and a.created_at >= span.first_day and a.created_at < span.next_month
    group by 1
  ),
  top_rival as (
    select p.id, p.username, p.display_name, p.avatar_url,
      coalesce(taken.tiles, 0) as i_took, coalesce(lost.tiles, 0) as they_took
    from taken full join lost on lost.rival_id = taken.rival_id
    join public.profiles p on p.id = coalesce(taken.rival_id, lost.rival_id)
    where not public.is_blocked_with(p.id)
    order by coalesce(taken.tiles, 0) + coalesce(lost.tiles, 0) desc
    limit 1
  )
  select jsonb_build_object(
    'month', span.first_day,
    'runs', (select count(*) from month_runs),
    'km', (select coalesce(sum(distance_km), 0) from month_runs),
    'seconds', (select coalesce(sum(seconds), 0) from month_runs),
    'active_days', (select count(distinct run_date) from month_runs),
    'km_before', (
      select coalesce(sum(r.distance_km), 0) from public.runs r
      where r.user_id = (select auth.uid()) and r.duplicate_of is null
        and r.run_date >= span.month_before and r.run_date < span.first_day),
    'best_run', (
      select jsonb_build_object('run_id', id, 'title', title, 'date', run_date, 'km', distance_km, 'seconds', seconds)
      from month_runs where distance_km > 0 order by distance_km desc, run_date limit 1),
    'new_tiles', (select coalesce(sum(public.claimed_tile_count(area_m2, geom)), 0) from claims),
    'rival', (select to_jsonb(top_rival) from top_rival),
    'heroes', (
      select coalesce(jsonb_agg(jsonb_build_object('id', h.id, 'slug', h.slug, 'name', h.name,
        'rarity', h.rarity, 'tier', uh.tier) order by uh.unlocked_at), '[]'::jsonb)
      from public.user_heroes uh join public.heroes h on h.id = uh.hero_id
      where uh.user_id = (select auth.uid()) and uh.unlocked_at >= span.first_day and uh.unlocked_at < span.next_month),
    'badges', (
      select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'title', a.title, 'icon', a.icon,
        'category', a.category, 'requirement_value', a.requirement_value) order by ua.earned_at), '[]'::jsonb)
      from public.user_achievements ua join public.achievements a on a.id = ua.achievement_id
      where ua.user_id = (select auth.uid()) and ua.earned_at >= span.first_day and ua.earned_at < span.next_month)
  )
  from span
  where (select auth.uid()) is not null;
$$;

-- [[col, row, runs], ...]: how many of the caller's last 200 runs crossed each
-- tile. Same maths as lonlat_to_hex, written inline because calling it for
-- every GPS point takes seconds. Never for anyone else: it shows where you live.
create or replace function public.get_my_run_heat()
returns jsonb
language sql
stable
set search_path to 'public'
as $$
  with recent as (
    select id, route_data->'coordinates' as points
    from public.runs
    where user_id = (select auth.uid()) and duplicate_of is null
      and jsonb_typeof(route_data->'coordinates') = 'array'
    order by run_date desc, created_at desc
    limit 200
  ),
  spots as (
    select recent.id,
      radians((pt->>'longitude')::float8) * 6378137 as x,
      ln(tan(pi() / 4 + radians((pt->>'latitude')::float8) / 2)) * 6378137 as y
    from recent, jsonb_array_elements(recent.points) as pt
    where pt->>'longitude' is not null and (pt->>'latitude')::float8 between -85 and 85
  ),
  axial as (
    select id, (2.0 / 3.0 * x) / public.hex_size_m() as q,
      (-1.0 / 3.0 * x + sqrt(3.0) / 3.0 * y) / public.hex_size_m() as r
    from spots
  ),
  rounded as (
    select id, round(q) as rq, round(r) as rr, round(-q - r) as rs,
      abs(round(q) - q) as dq, abs(round(r) - r) as dr, abs(round(-q - r) - (-q - r)) as ds
    from axial
  ),
  tiles as (
    select distinct id,
      case when dq > ds and dq > dr then -rs - rr else rq end::int as hex_col,
      case when (dq > ds and dq > dr) or ds > dr then rr else -rq - rs end::int as hex_row
    from rounded
  ),
  busiest as (
    select hex_col, hex_row, count(*) as runs from tiles group by hex_col, hex_row
    order by runs desc, hex_col, hex_row limit 3000
  )
  select coalesce(jsonb_agg(jsonb_build_array(hex_col, hex_row, runs)), '[]'::jsonb) from busiest;
$$;

-- ------------------------------------------------------------------ access --

revoke execute on function public.protect_profile_looks() from public, anon, authenticated;

revoke execute on function
  public.buy_banner(text),
  public.save_profile_look(text, text, text, uuid),
  public.get_my_titles(),
  public.set_my_title(text),
  public.set_my_showcase(jsonb),
  public.runner_numbers(uuid, date),
  public.claimed_tile_count(numeric, extensions.geometry),
  public.get_profile_card(uuid, date),
  public.get_rivalry(uuid, date),
  public.get_month_review(date),
  public.get_my_run_heat()
from public, anon;

grant execute on function
  public.buy_banner(text),
  public.save_profile_look(text, text, text, uuid),
  public.get_my_titles(),
  public.set_my_title(text),
  public.set_my_showcase(jsonb),
  public.runner_numbers(uuid, date),
  public.claimed_tile_count(numeric, extensions.geometry),
  public.get_profile_card(uuid, date),
  public.get_rivalry(uuid, date),
  public.get_month_review(date),
  public.get_my_run_heat()
to authenticated;
