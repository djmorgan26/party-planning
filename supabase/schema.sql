-- Party Planner database schema (Supabase project xnyrsyxxkzdyllamqjbx).
-- Reference snapshot generated from the live database. Change the schema with a migration,
-- then refresh this file. Tables, constraints, indexes, functions, row-level security policies.

create schema if not exists private;

-- Tables
create table public.activities (id uuid not null default gen_random_uuid(), event_id uuid not null, title text not null, description text, timing text, helper text, needs_helper boolean not null default false, sort integer not null default 0, tags text[] not null default '{}'::text[]);

create table public.activity (id uuid not null default gen_random_uuid(), event_id uuid not null, actor text, text text not null, created_at timestamp with time zone not null default now());

create table public.designs (id uuid not null default gen_random_uuid(), event_id uuid not null, title text not null, url text not null, sort integer not null default 0, created_at timestamp with time zone not null default now());

create table public.events (id uuid not null default gen_random_uuid(), share_key text not null default replace(replace(rtrim(encode(gen_random_bytes(18), 'base64'::text), '='::text), '+'::text, '-'::text), '/'::text, '_'::text), name text not null, kind text not null default 'Party'::text, honoree text, event_date date, start_time time without time zone, venue text, budget_cents integer, notes text, created_at timestamp with time zone not null default now(), code text not null default private.new_code(), venue_address text, venue_lat double precision, venue_lng double precision, theme text, dress_code text, end_time time without time zone, guest_code text not null default private.new_code(), look jsonb);

create table public.expenses (id uuid not null default gen_random_uuid(), event_id uuid not null, item text not null, person text, cost_cents integer not null, created_at timestamp with time zone not null default now());

create table public.guests (id uuid not null default gen_random_uuid(), event_id uuid not null, first_name text not null, last_name text, likely text, rsvp text, notes text, sort integer not null default 0, guest_note text);

create table public.helpers (id uuid not null default gen_random_uuid(), event_id uuid not null, name text not null, is_owner boolean not null default false, sort integer not null default 0);

create table public.inspiration (id uuid not null default gen_random_uuid(), event_id uuid not null, url text not null, caption text, sort integer not null default 0, created_at timestamp with time zone not null default now());

create table public.items (id uuid not null default gen_random_uuid(), event_id uuid not null, list text not null, category text, title text not null, assignee text, timing text, done boolean not null default false, store text, link text, cost_cents integer, sort integer not null default 0, updated_at timestamp with time zone not null default now(), due_date date, due_time time without time zone);

create table public.menu_items (id uuid not null default gen_random_uuid(), event_id uuid not null, section text not null, name text not null, qty numeric, servings text, price_cents integer, notes text, sort integer not null default 0);

create table public.pin_loves (id uuid not null default gen_random_uuid(), event_id uuid not null, pin_id text not null, who text not null, created_at timestamp with time zone not null default now());
create table public.look_photos (event_id uuid not null, photo text not null, updated_at timestamp with time zone not null default now());
create table public.photos (id uuid not null default gen_random_uuid(), event_id uuid not null, caption text, added_by text, thumb text not null, "full" text not null, created_at timestamp with time zone not null default now());
create table public.templates (id uuid not null default gen_random_uuid(), slug text not null, kind text not null, name text not null, blurb text, sample_name text, dress_code text, look jsonb, items jsonb not null default '[]'::jsonb, activities jsonb not null default '[]'::jsonb, menu jsonb not null default '[]'::jsonb, sort integer not null default 0);  -- belongs to no party; changed only by migrations

-- Constraints (pk, fk, checks)
-- PRIMARY KEY (id)  -- events events_pkey
-- UNIQUE (share_key)  -- events events_share_key_key
-- PRIMARY KEY (id)  -- helpers helpers_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- helpers helpers_event_id_fkey
-- CHECK ((list = ANY (ARRAY['buy'::text, 'do'::text, 'bring'::text])))  -- items items_list_check
-- PRIMARY KEY (id)  -- items items_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- items items_event_id_fkey
-- CHECK ((likely = ANY (ARRAY['Yes'::text, 'Maybe'::text, 'No'::text])))  -- guests guests_likely_check
-- CHECK ((rsvp = ANY (ARRAY['Yes'::text, 'No'::text])))  -- guests guests_rsvp_check
-- PRIMARY KEY (id)  -- guests guests_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- guests guests_event_id_fkey
-- PRIMARY KEY (id)  -- menu_items menu_items_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- menu_items menu_items_event_id_fkey
-- PRIMARY KEY (id)  -- activities activities_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- activities activities_event_id_fkey
-- CHECK ((cost_cents >= 0))  -- expenses expenses_cost_cents_check
-- PRIMARY KEY (id)  -- expenses expenses_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- expenses expenses_event_id_fkey
-- CHECK ((url ~~ 'https://%'::text))  -- inspiration inspiration_url_check
-- PRIMARY KEY (id)  -- inspiration inspiration_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- inspiration inspiration_event_id_fkey
-- UNIQUE (guest_code)  -- events events_guest_code_key
-- CHECK ((char_length(guest_note) <= 300))  -- guests guests_guest_note_len
-- UNIQUE (code)  -- events events_code_key
-- CHECK ((length(text) <= 200))  -- activity activity_text_check
-- PRIMARY KEY (id)  -- activity activity_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- activity activity_event_id_fkey
-- CHECK (((venue_lat >= ('-90'::integer)::double precision) AND (venue_lat <= (90)::double precision)))  -- events events_venue_lat_check
-- CHECK (((venue_lng >= ('-180'::integer)::double precision) AND (venue_lng <= (180)::double precision)))  -- events events_venue_lng_check
-- CHECK ((length(pin_id) <= 40))  -- pin_loves pin_loves_pin_id_check
-- CHECK (((length(who) >= 1) AND (length(who) <= 60)))  -- pin_loves pin_loves_who_check
-- PRIMARY KEY (id)  -- pin_loves pin_loves_pkey
-- UNIQUE (event_id, pin_id, who)  -- pin_loves pin_loves_event_id_pin_id_who_key
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- pin_loves pin_loves_event_id_fkey
-- CHECK ((char_length(theme) <= 120))  -- events events_theme_len
-- CHECK ((char_length(dress_code) <= 120))  -- events events_dress_len
-- PRIMARY KEY (id)  -- designs designs_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- designs designs_event_id_fkey
-- CHECK (((char_length(title) >= 1) AND (char_length(title) <= 80)))  -- designs designs_title_check
-- CHECK (((char_length(url) <= 500) AND (url ~ '^https://www\.canva\.com/design/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/view\?embed$'::text)))  -- designs designs_url_check
-- CHECK (((look IS NULL) OR ((jsonb_typeof(look) = 'object'::text) AND (pg_column_size(look) <= 600) AND (COALESCE((look ->> 'accent'::text), '#000000'::text) ~ '^#[0-9A-Fa-f]{6}$'::text) AND (COALESCE((look ->> 'bg'::text), '#000000'::text) ~ '^#[0-9A-Fa-f]{6}$'::text))))  -- events events_look_check
-- CHECK (((char_length(photo) <= 300000) AND (photo ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'::text)))  -- look_photos look_photos_photo_check
-- PRIMARY KEY (event_id)  -- look_photos look_photos_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- look_photos look_photos_event_id_fkey
-- PRIMARY KEY (id)  -- photos photos_pkey
-- FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE  -- photos photos_event_id_fkey
-- CHECK (((caption IS NULL) OR (char_length(caption) <= 200)))  -- photos photos_caption_check
-- CHECK (((added_by IS NULL) OR (char_length(added_by) <= 60)))  -- photos photos_added_by_check
-- CHECK (((char_length(thumb) <= 64000) AND (thumb ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'::text)))  -- photos photos_thumb_check
-- CHECK (((char_length("full") <= 460000) AND ("full" ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$'::text)))  -- photos photos_full_check
-- CHECK (((jsonb_typeof(activities) = 'array'::text) AND (jsonb_array_length(activities) <= 30)))  -- templates templates_activities_check
-- CHECK ((char_length(blurb) <= 160))  -- templates templates_blurb_check
-- CHECK ((char_length(dress_code) <= 120))  -- templates templates_dress_code_check
-- CHECK (((jsonb_typeof(items) = 'array'::text) AND (jsonb_array_length(items) <= 80)))  -- templates templates_items_check
-- CHECK (((char_length(kind) >= 1) AND (char_length(kind) <= 60)))  -- templates templates_kind_check
-- CHECK (((look IS NULL) OR ((jsonb_typeof(look) = 'object'::text) AND (pg_column_size(look) <= 600))))  -- templates templates_look_check
-- CHECK (((jsonb_typeof(menu) = 'array'::text) AND (jsonb_array_length(menu) <= 40)))  -- templates templates_menu_check
-- CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60)))  -- templates templates_name_check
-- PRIMARY KEY (id)  -- templates templates_pkey
-- CHECK ((char_length(sample_name) <= 80))  -- templates templates_sample_name_check
-- CHECK ((slug ~ '^[a-z0-9-]{1,40}$'::text))  -- templates templates_slug_check
-- UNIQUE (slug)  -- templates templates_slug_key
-- CHECK ((char_length(name) <= 120))  -- events events_name_len
-- CHECK ((char_length(kind) <= 60))  -- events events_kind_len
-- CHECK ((char_length(honoree) <= 120))  -- events events_honoree_len
-- CHECK ((char_length(venue) <= 200))  -- events events_venue_len
-- CHECK ((char_length(venue_address) <= 300))  -- events events_venue_address_len
-- CHECK ((char_length(notes) <= 2000))  -- events events_notes_len
-- CHECK (((budget_cents >= 0) AND (budget_cents <= 100000000)))  -- events events_budget_range
-- CHECK ((char_length(title) <= 120))  -- items items_title_len
-- CHECK ((char_length(category) <= 60))  -- items items_category_len
-- CHECK ((char_length(assignee) <= 60))  -- items items_assignee_len
-- CHECK ((char_length(timing) <= 60))  -- items items_timing_len
-- CHECK ((char_length(store) <= 120))  -- items items_store_len
-- CHECK ((char_length(link) <= 2000))  -- items items_link_len
-- CHECK (((cost_cents >= 0) AND (cost_cents <= 100000000)))  -- items items_cost_range
-- CHECK ((char_length(first_name) <= 60))  -- guests guests_first_name_len
-- CHECK ((char_length(last_name) <= 60))  -- guests guests_last_name_len
-- CHECK ((char_length(notes) <= 1000))  -- guests guests_notes_len
-- CHECK ((char_length(name) <= 60))  -- helpers helpers_name_len
-- CHECK ((char_length(section) <= 60))  -- menu_items menu_items_section_len
-- CHECK ((char_length(name) <= 120))  -- menu_items menu_items_name_len
-- CHECK ((char_length(servings) <= 60))  -- menu_items menu_items_servings_len
-- CHECK ((char_length(notes) <= 1000))  -- menu_items menu_items_notes_len
-- CHECK (((price_cents >= 0) AND (price_cents <= 100000000)))  -- menu_items menu_items_price_range
-- CHECK (((qty >= (0)::numeric) AND (qty <= (100000)::numeric)))  -- menu_items menu_items_qty_range
-- CHECK ((char_length(title) <= 120))  -- activities activities_title_len
-- CHECK ((char_length(description) <= 2000))  -- activities activities_description_len
-- CHECK ((char_length(timing) <= 60))  -- activities activities_timing_len
-- CHECK ((char_length(helper) <= 60))  -- activities activities_helper_len
-- CHECK (((cardinality(tags) <= 6) AND (char_length(array_to_string(tags, ','::text)) <= 300)))  -- activities activities_tags_len
-- CHECK ((char_length(item) <= 120))  -- expenses expenses_item_len
-- CHECK ((char_length(person) <= 60))  -- expenses expenses_person_len
-- CHECK ((cost_cents <= 100000000))  -- expenses expenses_cost_max
-- CHECK ((char_length(url) <= 2000))  -- inspiration inspiration_url_len
-- CHECK ((char_length(caption) <= 120))  -- inspiration inspiration_caption_len
-- CHECK ((char_length(actor) <= 120))  -- activity activity_actor_len

-- Indexes
CREATE UNIQUE INDEX events_code_key ON public.events USING btree (code);
CREATE UNIQUE INDEX events_share_key_key ON public.events USING btree (share_key);
CREATE INDEX helpers_event_id_idx ON public.helpers USING btree (event_id);
CREATE INDEX guests_event_id_idx ON public.guests USING btree (event_id);
CREATE INDEX menu_items_event_id_idx ON public.menu_items USING btree (event_id);
CREATE INDEX expenses_event_id_idx ON public.expenses USING btree (event_id);
CREATE INDEX inspiration_event_id_idx ON public.inspiration USING btree (event_id);
CREATE INDEX activities_event_id_idx ON public.activities USING btree (event_id);
CREATE INDEX activity_event_id_created_at_idx ON public.activity USING btree (event_id, created_at DESC);
CREATE UNIQUE INDEX pin_loves_event_id_pin_id_who_key ON public.pin_loves USING btree (event_id, pin_id, who);
CREATE INDEX pin_loves_event_id_idx ON public.pin_loves USING btree (event_id);
CREATE INDEX designs_event_id_idx ON public.designs USING btree (event_id);
CREATE INDEX items_event_id_idx ON public.items USING btree (event_id);
CREATE INDEX photos_event_id_idx ON public.photos USING btree (event_id, created_at);

-- Functions
-- private.event_matches
CREATE OR REPLACE FUNCTION private.event_matches(share_key text, code text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select length(public.request_event_key()) >= 6
     and (share_key = public.request_event_key() or code = upper(public.request_event_key()))
$function$
;

-- private.can_access_event
CREATE OR REPLACE FUNCTION private.can_access_event(eid uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.events e where e.id = eid and private.event_matches(e.share_key, e.code))
$function$
;

-- public.touch_updated_at
CREATE OR REPLACE FUNCTION public.touch_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin new.updated_at = now(); return new; end $function$
;

-- public.request_event_key
CREATE OR REPLACE FUNCTION public.request_event_key()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce((current_setting('request.headers', true))::json ->> 'x-event-key', '')
$function$
;

-- public.claim_item
CREATE OR REPLACE FUNCTION public.claim_item(item_id uuid, who text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare n int;
begin
  update public.items set assignee = who where id = item_id and (assignee is null or assignee = '');
  get diagnostics n = row_count;
  return n = 1;
end $function$
;

-- private.new_code
CREATE OR REPLACE FUNCTION private.new_code()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; c text; i int;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
    exit when not exists (select 1 from public.events where code = c or guest_code = c);
  end loop;
  return c;
end $function$
;

-- public.create_event (copies a party, or starts one from a template with only the picked items)
CREATE OR REPLACE FUNCTION public.create_event(p_name text, p_kind text, p_honoree text, p_date date, p_copy_from text, p_creator text,
  p_template text DEFAULT NULL::text, p_items integer[] DEFAULT NULL::integer[])
 returns table(share_key text, code text, id uuid) language plpgsql security definer set search_path to ''
as $function$
declare e public.events; src uuid; src_look jsonb; t public.templates; who text := nullif(left(trim(coalesce(p_creator, '')), 60), '');
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'name required'; end if;
  insert into public.events(name, kind, honoree, event_date)
    values (left(trim(p_name), 120), coalesce(nullif(left(trim(p_kind), 60), ''), 'Party'), nullif(left(trim(p_honoree), 120), ''), p_date)
    returning * into e;
  if coalesce(p_copy_from, '') <> '' then
    select s.id, s.look into src, src_look from public.events s where s.share_key = p_copy_from or s.code = upper(p_copy_from);
  end if;
  if src is not null then
    if src_look is not null then update public.events set look = src_look - 'photo' where events.id = e.id; end if;
    insert into public.helpers(event_id, name, is_owner, sort) select e.id, h.name, h.is_owner, h.sort from public.helpers h where h.event_id = src;
    if who is not null and not exists (select 1 from public.helpers h where h.event_id = e.id and lower(h.name) = lower(who)) then
      insert into public.helpers(event_id, name, is_owner, sort) values (e.id, who, false, 99);
    end if;
    insert into public.items(event_id, list, category, title, timing, store, link, sort)
      select e.id, i.list, i.category, i.title, i.timing, i.store, i.link, i.sort from public.items i where i.event_id = src;
    insert into public.activities(event_id, title, description, timing, needs_helper, sort, tags)
      select e.id, a.title, a.description, a.timing, a.needs_helper, a.sort, a.tags from public.activities a where a.event_id = src;
    insert into public.menu_items(event_id, section, name, qty, servings, notes, sort)
      select e.id, m.section, m.name, m.qty, m.servings, m.notes, m.sort from public.menu_items m where m.event_id = src;
    insert into public.designs(event_id, title, url, sort)
      select e.id, d.title, d.url, d.sort from public.designs d where d.event_id = src;
  else
    if coalesce(p_template, '') <> '' then select * into t from public.templates tp where tp.slug = p_template; end if;
    if t.id is not null then
      update public.events set look = t.look, dress_code = t.dress_code,
        kind = case when nullif(trim(p_kind), '') is null then t.kind else events.kind end where events.id = e.id;
      insert into public.items(event_id, list, category, title, timing, sort)
        select e.id, x->>'list', nullif(x->>'category', ''), x->>'title', nullif(x->>'timing', ''), (o - 1)::int
        from jsonb_array_elements(t.items) with ordinality as a(x, o) where p_items is null or (o - 1)::int = any(p_items);
      insert into public.activities(event_id, title, description, timing, needs_helper, sort, tags)
        select e.id, x->>'title', x->>'description', x->>'timing', coalesce((x->>'needs_helper')::boolean, false), (o - 1)::int,
          coalesce(array(select jsonb_array_elements_text(coalesce(x->'tags', '[]'))), '{}')
        from jsonb_array_elements(t.activities) with ordinality as a(x, o);
      insert into public.menu_items(event_id, section, name, servings, notes, sort)
        select e.id, x->>'section', x->>'name', x->>'servings', x->>'notes', (o - 1)::int
        from jsonb_array_elements(t.menu) with ordinality as a(x, o);
    end if;
    if who is not null then insert into public.helpers(event_id, name, is_owner, sort) values (e.id, who, true, 0); end if;
  end if;
  return query select e.share_key, e.code, e.id;
end $function$;

-- Guest RSVP link (/?g=<guest_code>). Guests never read tables: these three functions are all they can call.
-- public.guest_party
CREATE OR REPLACE FUNCTION public.guest_party(p_code text)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select json_build_object('name', e.name, 'kind', e.kind, 'honoree', e.honoree, 'event_date', e.event_date, 'start_time', e.start_time, 'end_time', e.end_time,
    'venue', e.venue, 'venue_address', e.venue_address, 'venue_lat', e.venue_lat, 'venue_lng', e.venue_lng,
    'theme', e.theme, 'dress_code', e.dress_code, 'look', e.look,
    'photo', (select p.photo from public.look_photos p where p.event_id = e.id))
  from public.events e where e.guest_code = upper(trim(p_code)) and length(trim(p_code)) >= 6
$function$
;

-- public.guest_lookup
CREATE OR REPLACE FUNCTION public.guest_lookup(p_code text, p_name text)
 RETURNS TABLE(id uuid, name text, rsvp text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid uuid; q text := lower(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g')); w text;
begin
  select e.id into eid from public.events e where e.guest_code = upper(trim(p_code)) and length(trim(p_code)) >= 6;
  if eid is null or char_length(q) < 2 or char_length(q) > 80 then return; end if;
  w := split_part(q, ' ', 1);
  return query
    select g.id, g.first_name || coalesce(' ' || left(nullif(trim(g.last_name), ''), 1) || '.', ''), g.rsvp
    from public.guests g
    where g.event_id = eid and (
      lower(trim(g.first_name)) in (q, w)
      or lower(trim(g.first_name || ' ' || coalesce(g.last_name, ''))) = q
      or (char_length(w) >= 3 and lower(trim(g.first_name)) like replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%'))
    order by g.first_name, g.last_name
    limit 8;
end $function$
;

-- public.guest_rsvp
CREATE OR REPLACE FUNCTION public.guest_rsvp(p_code text, p_guest_id uuid, p_rsvp text, p_note text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.events; g public.guests; n text := nullif(trim(coalesce(p_note, '')), ''); who text; msg text;
begin
  select * into e from public.events where guest_code = upper(trim(p_code)) and length(trim(p_code)) >= 6;
  if e.id is null then raise exception 'party not found'; end if;
  if e.event_date is not null and e.event_date < current_date - 1 then raise exception 'rsvp closed'; end if;
  if p_rsvp not in ('Yes', 'No') then raise exception 'bad rsvp'; end if;
  if char_length(n) > 300 then n := left(n, 300); end if;
  select * into g from public.guests where id = p_guest_id and event_id = e.id;
  if g.id is null then raise exception 'guest not found'; end if;
  update public.guests set rsvp = p_rsvp, guest_note = coalesce(n, guest_note) where id = g.id;
  who := trim(g.first_name || ' ' || coalesce(g.last_name, ''));
  msg := case when g.rsvp is null then 'RSVP''d: ' when g.rsvp = p_rsvp then 'confirmed their RSVP: ' else 'changed their RSVP to ' end
    || case when p_rsvp = 'Yes' then 'coming' else 'can''t come' end || case when n is not null then ', with a note' else '' end;
  insert into public.activity(event_id, actor, text) values (e.id, left(who, 120), msg);
  return p_rsvp;
end $function$
;
-- Execute on the three guest functions is granted to anon and authenticated only.

-- Row-level security (enabled on every table)
create policy "edit own event" on public.events for UPDATE to anon,authenticated using (private.event_matches(share_key, code)) with check (private.event_matches(share_key, code));
create policy "read own event" on public.events for SELECT to anon,authenticated using (private.event_matches(share_key, code));
create policy "event members" on public.helpers for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.guests for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.menu_items for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.expenses for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.inspiration for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.activities for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members add" on public.activity for INSERT to anon,authenticated using (true) with check (private.can_access_event(event_id));
create policy "event members read" on public.activity for SELECT to anon,authenticated using (private.can_access_event(event_id));
create policy "event members" on public.pin_loves for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.items for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.designs for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.photos for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "event members" on public.look_photos for ALL to anon,authenticated using (private.can_access_event(event_id)) with check (private.can_access_event(event_id));
create policy "anyone reads templates" on public.templates for SELECT to anon,authenticated using (true);
