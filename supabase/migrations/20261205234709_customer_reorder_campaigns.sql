create table public.customer_reorder_settings (
 id boolean primary key default true check (id is true),
 subject text not null check (length(subject) between 1 and 200),
 body_text text not null check (length(body_text) between 1 and 20000),
 postal_address text not null check (length(postal_address) between 10 and 300),
 updated_at timestamptz not null default now()
);
alter table public.customer_reorder_settings enable row level security;
revoke all on public.customer_reorder_settings from public,anon,authenticated,service_role;
grant select,insert,update on public.customer_reorder_settings to service_role;
comment on table public.customer_reorder_settings is 'Private owner-approved reorder template and postal footer; never embedded in public JavaScript.';

-- Private capabilities and manual service holds for owner-approved reorder outreach.
create table public.customer_reorder_holds (
 email_hash text primary key check (email_hash ~ '^[a-f0-9]{64}$'),
 reason text not null check (reason in ('service_issue_review','identity_review','refund_review','owner_hold')),
 is_active boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.customer_reorder_previews (
 id uuid primary key default gen_random_uuid(),
 created_by uuid not null references auth.users(id) on delete cascade,
 capability_hash text not null unique check (capability_hash ~ '^[a-f0-9]{64}$'),
 subject text not null check (length(subject) between 1 and 200),
 body_text text not null check (length(body_text) between 1 and 20000),
 postal_address text not null check (length(postal_address) between 10 and 300),
 recipients jsonb not null check (jsonb_typeof(recipients)='array' and jsonb_array_length(recipients)<=50),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null,
 status text not null default 'draft' check (status in ('draft','sending','complete','review')),
 claimed_at timestamptz,
 campaign_id bigint references public.email_campaigns(id) on delete set null,
 result jsonb,
 check (expires_at>created_at and expires_at<=created_at+interval '15 minutes')
);
create index customer_reorder_previews_campaign_idx on public.customer_reorder_previews(campaign_id);
create index customer_reorder_previews_creator_created_idx on public.customer_reorder_previews(created_by,created_at desc);
create table public.marketing_unsubscribe_links (
 token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
 subscriber_id uuid not null references public.newsletter_subscribers(id) on delete cascade,
 provider_sync_status text not null default 'not_requested' check(provider_sync_status in ('not_requested','pending','complete')),
 provider_sync_pending jsonb not null default '[]'::jsonb check(jsonb_typeof(provider_sync_pending)='array'),
 unsubscribed_at timestamptz,
 last_provider_sync_at timestamptz,
 created_at timestamptz not null default now()
);
create index marketing_unsubscribe_links_subscriber_idx on public.marketing_unsubscribe_links(subscriber_id);
alter table public.customer_reorder_holds enable row level security;
alter table public.customer_reorder_previews enable row level security;
alter table public.marketing_unsubscribe_links enable row level security;
revoke all on public.customer_reorder_holds,public.customer_reorder_previews,public.marketing_unsubscribe_links from public,anon,authenticated,service_role;
grant select on public.customer_reorder_holds to authenticated;
create policy "Active admins read reorder holds" on public.customer_reorder_holds for select to authenticated
 using (exists(select 1 from public.admin_users where id=(select auth.uid()) and is_active is true));
grant select,insert,update on public.customer_reorder_holds,public.customer_reorder_previews to service_role;
grant select,insert,update on public.marketing_unsubscribe_links to service_role;
comment on table public.customer_reorder_holds is 'Hashed business identities requiring owner review before reorder outreach. No customer correspondence or personal details.';
comment on table public.customer_reorder_previews is 'Private, short-lived frozen admin preview capabilities. No public Data API access.';
comment on table public.marketing_unsubscribe_links is 'Hashed unsubscribe-only capabilities. Raw tokens are sent only to their recipient; links do not expire when application API keys rotate.';

-- One order cycle remains unique even if its subscribed email alias changes.
create unique index email_attempts_customer_reorder_order_key on public.email_attempts(entity_id) where automation='customer-reorder';
