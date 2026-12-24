-- A filter for slurs in names, bios, posts, comments and groups. Apple expects
-- one in every app where people can write things others see. Private messages
-- aren't checked: those can be reported.
--
-- Only adds things: one table, three functions and five triggers. Texts that
-- are already saved stay as they are, and other changes to such a row (coins,
-- Premium, a new photo) still work, because only a changed text is checked.
--
-- To block another word, add a row:
--   insert into public.blocked_words (word) values ('...');
-- Write it in small letters without č, š, ž or numbers.

create table public.blocked_words (
  word text primary key check (word ~ '^[a-z]{3,}$'),
  -- Also inside a longer word ("xxwordxx"). Only for words that no normal word contains.
  anywhere boolean not null default false
);

-- Nobody reads the list through the app. The functions below run as its owner.
alter table public.blocked_words enable row level security;
revoke all on public.blocked_words from anon, authenticated;

-- Slurs and the worst insults. Ordinary swearing isn't here on purpose.
insert into public.blocked_words (word, anywhere) values
  ('nigger', true), ('nigga', true), ('faggot', true), ('siptar', true), ('cefur', true),
  ('fag', false), ('fags', false), ('kike', false), ('kikes', false), ('spic', false), ('spics', false),
  ('chink', false), ('chinks', false), ('gook', false), ('gooks', false), ('coon', false), ('coons', false),
  ('paki', false), ('pakis', false), ('tranny', false), ('trannies', false), ('retard', false), ('retards', false),
  ('cunt', false), ('cunts', false), ('hitler', false), ('nazi', false), ('nazis', false),
  ('zamorc', false), ('zamorec', false), ('zamorci', false), ('crnuh', false), ('crnuhi', false),
  ('peder', false), ('pedri', false), ('pedercina', false), ('kurba', false), ('kurbe', false),
  ('picka', false), ('pizda', false);

-- Small letters, no accents, and numbers read as the letters they stand in for:
-- "N1GG3R" and "n.i.g.g.e.r" both become the plain word.
create function public.plain_letters(p_text text)
returns text
language sql immutable
set search_path to ''
as $$
  select regexp_replace(
    regexp_replace(
      translate(lower(p_text), 'čćšžđáàâäãåéèêëíìîïóòôöõúùûüñ013457@$', 'ccszdaaaaaaeeeeiiiiooooouuuunoieastas'),
      '[^a-z\s]', '', 'g'),
    '(.)\1{2,}', '\1\1', 'g');
$$;

create function public.has_blocked_word(p_text text)
returns boolean
language sql stable security definer
set search_path to ''
as $$
  select exists (
    select 1
    from public.blocked_words b
    where case when b.anywhere
      then position(b.word in public.plain_letters(p_text)) > 0
      -- With the signs left out, and with every sign as a space ("peder,ti").
      else b.word = any (regexp_split_to_array(public.plain_letters(p_text), '\s+'))
        or b.word = any (regexp_split_to_array(public.plain_letters(regexp_replace(p_text, '[^[:alnum:]@$]+', ' ', 'g')), '\s+'))
    end
  );
$$;

-- The app shows this sentence as it is (services/wordFilter.ts).
create function public.check_words()
returns trigger
language plpgsql security definer
set search_path to ''
as $$
declare
  v_column text;
  v_new jsonb := to_jsonb(new);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
begin
  foreach v_column in array tg_argv loop
    if (v_new ->> v_column) is distinct from (v_old ->> v_column)
      and public.has_blocked_word(v_new ->> v_column) then
      -- A new account must never fail on this, or someone couldn't sign up with
      -- Apple because of their email address. It gets a neutral name instead.
      if tg_table_name = 'profiles' and tg_op = 'INSERT' then
        new.username := 'runner_' || left(replace(new.id::text, '-', ''), 10);
        new.display_name := 'Runner';
        return new;
      end if;
      raise exception 'Some of those words aren’t allowed here. Try other ones.';
    end if;
  end loop;
  return new;
end;
$$;

revoke execute on function public.plain_letters(text) from public, anon, authenticated;
revoke execute on function public.has_blocked_word(text) from public, anon, authenticated;
revoke execute on function public.check_words() from public, anon, authenticated;

create trigger check_words_on_insert before insert on public.profiles
  for each row execute function public.check_words('username', 'display_name');
create trigger check_words_on_update before update of username, display_name, bio, location on public.profiles
  for each row execute function public.check_words('username', 'display_name', 'bio', 'location');
create trigger check_words before insert or update of title, content on public.posts
  for each row execute function public.check_words('title', 'content');
create trigger check_words before insert or update of content on public.post_comments
  for each row execute function public.check_words('content');
create trigger check_words before insert or update of name, description on public.groups
  for each row execute function public.check_words('name', 'description');
