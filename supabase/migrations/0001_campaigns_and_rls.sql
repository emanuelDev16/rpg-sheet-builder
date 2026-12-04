-- Phase 2: GridSheet Online schema, strict RLS, invite-code RPC, and Realtime
create extension if not exists pgcrypto;

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  system_id text not null check (char_length(btrim(system_id)) between 1 and 64),
  gm_user_id uuid not null references auth.users(id) on delete cascade,
  invite_code text unique not null check (char_length(btrim(invite_code)) between 4 and 32 and invite_code = upper(btrim(invite_code))),
  created_at timestamptz not null default now()
);

create table if not exists public.campaign_members (
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('gm', 'player')),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  joined_at timestamptz not null default now(),
  primary key (campaign_id, user_id)
);

create table if not exists public.campaign_sheets (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  sheet_id text not null check (char_length(btrim(sheet_id)) between 1 and 64),
  revision int not null default 1 check (revision >= 1),
  payload jsonb not null,
  is_secret boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (campaign_id, sheet_id)
);

create table if not exists public.campaign_roll_logs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_name text not null check (char_length(btrim(actor_name)) between 1 and 80),
  entry jsonb not null,
  is_gm_secret boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_campaign_members_user_id on public.campaign_members (user_id);
create index if not exists idx_campaign_sheets_campaign_updated on public.campaign_sheets (campaign_id, updated_at desc);
create index if not exists idx_campaign_roll_logs_campaign_created on public.campaign_roll_logs (campaign_id, created_at desc);

alter table public.campaigns enable row level security;
alter table public.campaign_members enable row level security;
alter table public.campaign_sheets enable row level security;
alter table public.campaign_roll_logs enable row level security;

-- Non-recursive SECURITY DEFINER helpers avoid 42P17 RLS recursion between campaigns and campaign_members
create or replace function public.is_campaign_member(p_campaign_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.campaign_members m where m.campaign_id = p_campaign_id and m.user_id = auth.uid());
$$;

create or replace function public.is_campaign_gm(p_campaign_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.campaigns c where c.id = p_campaign_id and c.gm_user_id = auth.uid());
$$;

revoke all on function public.is_campaign_member(uuid) from public;
grant execute on function public.is_campaign_member(uuid) to authenticated;
revoke all on function public.is_campaign_gm(uuid) from public;
grant execute on function public.is_campaign_gm(uuid) to authenticated;

create or replace function public.join_campaign_by_code(p_code text, p_display_name text)
returns public.campaigns language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text := btrim(coalesce(p_display_name, ''));
  v_campaign public.campaigns%rowtype;
  v_role text;
begin
  if v_uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if v_code = '' or v_name = '' then raise exception 'Invite code and display name are required' using errcode = '22023'; end if;
  select * into v_campaign from public.campaigns where invite_code = v_code limit 1;
  if not found then raise exception 'Invalid invite code' using errcode = 'P0002'; end if;
  v_role := case when v_campaign.gm_user_id = v_uid then 'gm' else 'player' end;
  insert into public.campaign_members (campaign_id, user_id, role, display_name)
  values (v_campaign.id, v_uid, v_role, left(v_name, 80))
  on conflict (campaign_id, user_id) do update set display_name = excluded.display_name;
  return v_campaign;
end;
$$;

revoke all on function public.join_campaign_by_code(text, text) from public;
grant execute on function public.join_campaign_by_code(text, text) to authenticated;

-- campaigns policies
create policy campaigns_select on public.campaigns for select to authenticated
  using (gm_user_id = auth.uid() or public.is_campaign_member(id));
create policy campaigns_insert on public.campaigns for insert to authenticated
  with check (gm_user_id = auth.uid());
create policy campaigns_update on public.campaigns for update to authenticated
  using (gm_user_id = auth.uid()) with check (gm_user_id = auth.uid());
create policy campaigns_delete on public.campaigns for delete to authenticated
  using (gm_user_id = auth.uid());

-- campaign_members policies
create policy campaign_members_select on public.campaign_members for select to authenticated
  using (public.is_campaign_member(campaign_id) or public.is_campaign_gm(campaign_id));
create policy campaign_members_insert_gm on public.campaign_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'gm' and public.is_campaign_gm(campaign_id));
create policy campaign_members_delete on public.campaign_members for delete to authenticated
  using (user_id = auth.uid() or public.is_campaign_gm(campaign_id));

-- campaign_sheets policies
create policy campaign_sheets_select on public.campaign_sheets for select to authenticated
  using ((public.is_campaign_member(campaign_id) and (not is_secret or owner_user_id = auth.uid())) or public.is_campaign_gm(campaign_id));
create policy campaign_sheets_insert on public.campaign_sheets for insert to authenticated
  with check ((public.is_campaign_member(campaign_id) and owner_user_id = auth.uid()) or public.is_campaign_gm(campaign_id));
create policy campaign_sheets_update on public.campaign_sheets for update to authenticated
  using ((public.is_campaign_member(campaign_id) and owner_user_id = auth.uid()) or public.is_campaign_gm(campaign_id))
  with check ((public.is_campaign_member(campaign_id) and owner_user_id = auth.uid()) or public.is_campaign_gm(campaign_id));
create policy campaign_sheets_delete on public.campaign_sheets for delete to authenticated
  using ((public.is_campaign_member(campaign_id) and owner_user_id = auth.uid()) or public.is_campaign_gm(campaign_id));

-- campaign_roll_logs policies
create policy campaign_roll_logs_select on public.campaign_roll_logs for select to authenticated
  using ((public.is_campaign_member(campaign_id) and not is_gm_secret) or public.is_campaign_gm(campaign_id));
create policy campaign_roll_logs_insert on public.campaign_roll_logs for insert to authenticated
  with check (user_id = auth.uid() and (public.is_campaign_gm(campaign_id) or (public.is_campaign_member(campaign_id) and not is_gm_secret)));

-- Enable Realtime on sheets and roll logs idempotently
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'campaign_sheets') then
      alter publication supabase_realtime add table public.campaign_sheets;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'campaign_roll_logs') then
      alter publication supabase_realtime add table public.campaign_roll_logs;
    end if;
  end if;
end $$;
