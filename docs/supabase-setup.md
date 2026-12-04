# Supabase Setup (GridSheet Online)

GridSheet runs **offline-only by default**. Configure Supabase only when enabling online campaigns and live rolls.

## 1. Create a Free Tier Project

1. Sign in at [supabase.com](https://supabase.com) and create a new project (Free Tier).
2. Wait for the database to finish provisioning.

## 2. Configure Local Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local`) and fill in the values from **Project Settings -> API**:

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-public-key>
```

> Leave both variables empty to keep GridSheet in zero-config offline mode.

## 3. Run the SQL Migration

1. Open **SQL Editor -> New query** in the Supabase Dashboard.
2. Paste the full contents of [`supabase/migrations/0001_campaigns_and_rls.sql`](../supabase/migrations/0001_campaigns_and_rls.sql) and run it (or run `supabase db push` via the Supabase CLI).
3. Confirm all four tables (`campaigns`, `campaign_members`, `campaign_sheets`, `campaign_roll_logs`) and their RLS policies appear under **Authentication -> Policies**.

## 4. Verify Auth & Realtime

1. Under **Authentication -> Providers**, ensure **Email** (OTP / Magic Link) is enabled and add your app URL to **URL Configuration -> Redirect URLs**.
2. Under **Database -> Publications (`supabase_realtime`)**, confirm `campaign_sheets` and `campaign_roll_logs` are enabled (configured automatically by the migration).
