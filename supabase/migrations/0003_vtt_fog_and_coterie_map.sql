-- Phase 4: VTT Fog of War persistence + shared campaign relationship (coterie/party) maps

-- Fog of War lives on the scene row; existing GM-only write RLS on vtt_scenes protects it.
alter table public.vtt_scenes
  add column if not exists fog_of_war jsonb not null
    default '{"enabled":false,"defaultCovered":true,"ops":[]}'::jsonb
    check (jsonb_typeof(fog_of_war) = 'object' and octet_length(fog_of_war::text) <= 65536);

create table if not exists public.campaign_relationship_maps (
  campaign_id uuid primary key references public.campaigns(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 131072),
  revision int not null default 1 check (revision >= 1),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.campaign_relationship_maps enable row level security;

-- Readable and collaboratively editable by campaign members (optimistic revision check lives in the client service).
create policy campaign_relationship_maps_select on public.campaign_relationship_maps for select to authenticated
  using (public.is_campaign_member(campaign_id) or public.is_campaign_gm(campaign_id));
create policy campaign_relationship_maps_insert on public.campaign_relationship_maps for insert to authenticated
  with check ((public.is_campaign_member(campaign_id) or public.is_campaign_gm(campaign_id)) and updated_by = auth.uid());
create policy campaign_relationship_maps_update on public.campaign_relationship_maps for update to authenticated
  using (public.is_campaign_member(campaign_id) or public.is_campaign_gm(campaign_id))
  with check ((public.is_campaign_member(campaign_id) or public.is_campaign_gm(campaign_id)) and updated_by = auth.uid());
create policy campaign_relationship_maps_delete on public.campaign_relationship_maps for delete to authenticated
  using (public.is_campaign_gm(campaign_id));

-- Map pings use PRIVATE Realtime Broadcast topics `vtt-pings:<campaign uuid>`: only campaign members/GM may send or receive.
-- CASE guards the uuid cast so unrelated topics never raise while policies are evaluated.
do $$
begin
  if to_regclass('realtime.messages') is not null then
    drop policy if exists vtt_pings_select on realtime.messages;
    drop policy if exists vtt_pings_insert on realtime.messages;
    create policy vtt_pings_select on realtime.messages for select to authenticated
      using (
        realtime.messages.extension = 'broadcast'
        and case when realtime.topic() ~* '^vtt-pings:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then public.is_campaign_member(substr(realtime.topic(), 11)::uuid) or public.is_campaign_gm(substr(realtime.topic(), 11)::uuid)
          else false end
      );
    create policy vtt_pings_insert on realtime.messages for insert to authenticated
      with check (
        realtime.messages.extension = 'broadcast'
        and case when realtime.topic() ~* '^vtt-pings:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then public.is_campaign_member(substr(realtime.topic(), 11)::uuid) or public.is_campaign_gm(substr(realtime.topic(), 11)::uuid)
          else false end
      );
  end if;
end $$;

-- Enable Realtime idempotently
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'campaign_relationship_maps'
    ) then
      alter publication supabase_realtime add table public.campaign_relationship_maps;
    end if;
  end if;
end $$;
