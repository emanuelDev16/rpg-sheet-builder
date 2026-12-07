-- Phase 5.2: Multi-scene unique active constraint + atomic GM scene activation RPC

-- Idempotent cleanup: ensure at most one active scene per campaign before creating unique index
with ranked as (
  select
    id,
    row_number() over (partition by campaign_id order by updated_at desc, id desc) as rn
  from public.vtt_scenes
  where is_active
)
update public.vtt_scenes s
set is_active = false, updated_at = now()
from ranked r
where s.id = r.id and r.rn > 1;

create unique index if not exists idx_vtt_scenes_one_active_per_campaign
  on public.vtt_scenes (campaign_id)
  where is_active;

create or replace function public.activate_vtt_scene(p_campaign_id uuid, p_scene_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if (auth.uid() is null) then
    raise exception 'Only the campaign GM can activate scenes' using errcode = '42501';
  end if;

  -- Atomically verify GM ownership and serialize concurrent switches for the campaign
  perform 1 from public.campaigns
  where id = p_campaign_id and gm_user_id = auth.uid()
  for update;
  if not found then
    raise exception 'Only the campaign GM can activate scenes' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.vtt_scenes where id = p_scene_id and campaign_id = p_campaign_id
  ) then
    raise exception 'Scene does not belong to campaign' using errcode = 'P0002';
  end if;

  -- Deactivate other active scenes first to satisfy the non-deferrable partial unique index
  update public.vtt_scenes
  set is_active = false, updated_at = now()
  where campaign_id = p_campaign_id and is_active and id <> p_scene_id;

  update public.vtt_scenes
  set is_active = (id = p_scene_id), updated_at = now()
  where campaign_id = p_campaign_id and is_active is distinct from (id = p_scene_id);
end;
$$;

revoke all on function public.activate_vtt_scene(uuid, uuid) from public, anon;
grant execute on function public.activate_vtt_scene(uuid, uuid) to authenticated;
