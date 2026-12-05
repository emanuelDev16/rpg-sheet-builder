-- Phase 3: VTT scenes, tokens, strict RLS, and Realtime
create table if not exists public.vtt_scenes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  config jsonb not null check (jsonb_typeof(config) = 'object'),
  is_active boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint vtt_scenes_id_campaign_key unique (id, campaign_id)
);

create table if not exists public.vtt_tokens (
  id uuid primary key default gen_random_uuid(),
  scene_id uuid not null references public.vtt_scenes(id) on delete cascade,
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_user_id uuid references auth.users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  x double precision not null check (x between -1e9 and 1e9),
  y double precision not null check (y between -1e9 and 1e9),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  is_hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint vtt_tokens_id_campaign_key unique (id, campaign_id),
  foreign key (scene_id, campaign_id) references public.vtt_scenes(id, campaign_id) on delete cascade
);

alter table public.vtt_scenes replica identity using index vtt_scenes_id_campaign_key;
alter table public.vtt_tokens replica identity using index vtt_tokens_id_campaign_key;

create index if not exists idx_vtt_scenes_campaign_updated
  on public.vtt_scenes (campaign_id, updated_at desc);
create index if not exists idx_vtt_tokens_scene_updated
  on public.vtt_tokens (scene_id, updated_at desc);
create index if not exists idx_vtt_tokens_campaign
  on public.vtt_tokens (campaign_id);

alter table public.vtt_scenes enable row level security;
alter table public.vtt_tokens enable row level security;

-- vtt_scenes policies
create policy vtt_scenes_select on public.vtt_scenes for select to authenticated
  using (public.is_campaign_member(campaign_id) or public.is_campaign_gm(campaign_id));
create policy vtt_scenes_insert on public.vtt_scenes for insert to authenticated
  with check (public.is_campaign_gm(campaign_id));
create policy vtt_scenes_update on public.vtt_scenes for update to authenticated
  using (public.is_campaign_gm(campaign_id))
  with check (public.is_campaign_gm(campaign_id));
create policy vtt_scenes_delete on public.vtt_scenes for delete to authenticated
  using (public.is_campaign_gm(campaign_id));

-- vtt_tokens policies
create policy vtt_tokens_select on public.vtt_tokens for select to authenticated
  using (public.is_campaign_gm(campaign_id) or (public.is_campaign_member(campaign_id) and not is_hidden));
create policy vtt_tokens_insert on public.vtt_tokens for insert to authenticated
  with check (public.is_campaign_gm(campaign_id));
create policy vtt_tokens_update on public.vtt_tokens for update to authenticated
  using (
    public.is_campaign_gm(campaign_id)
    or (public.is_campaign_member(campaign_id) and owner_user_id = auth.uid() and not is_hidden)
  )
  with check (
    public.is_campaign_gm(campaign_id)
    or (public.is_campaign_member(campaign_id) and owner_user_id = auth.uid() and not is_hidden)
  );
create policy vtt_tokens_delete on public.vtt_tokens for delete to authenticated
  using (public.is_campaign_gm(campaign_id));

-- Prevent non-GM players from reassigning token scene, campaign, owner, or visibility
create or replace function public.guard_vtt_token_player_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_campaign_gm(old.campaign_id) then
    if new.campaign_id <> old.campaign_id
      or new.scene_id <> old.scene_id
      or new.owner_user_id is distinct from old.owner_user_id
      or new.is_hidden <> old.is_hidden then
      raise exception 'Players cannot change token campaign, scene, owner, or visibility' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_vtt_tokens_guard_player_update on public.vtt_tokens;
create trigger trg_vtt_tokens_guard_player_update
  before update on public.vtt_tokens
  for each row execute function public.guard_vtt_token_player_update();

-- Enable Realtime on VTT scenes and tokens idempotently
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vtt_scenes'
    ) then
      alter publication supabase_realtime add table public.vtt_scenes;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vtt_tokens'
    ) then
      alter publication supabase_realtime add table public.vtt_tokens;
    end if;
  end if;
end $$;
