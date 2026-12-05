-- Campaign codes only. Orders, payments and customer data remain unchanged.
create table public.order_marketing_attribution (
 order_id uuid primary key references public.orders(id) on delete cascade,
 source text not null check (source ~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$'),
 medium text not null check (medium ~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$'),
 campaign text check (campaign ~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$'),
 content text check (content ~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$'),
 term text check (term ~ '^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,99}$'),
 landing_path text not null check (length(landing_path)<=160 and landing_path ~ '^/([a-z0-9/-]*)$'),
 captured_at timestamptz not null,
 method text not null check (method in ('utm','click_marker','referrer','direct')),
 recorded_at timestamptz not null default now()
);
alter table public.order_marketing_attribution enable row level security;
revoke all on public.order_marketing_attribution from public,anon,authenticated,service_role;
grant select on public.order_marketing_attribution to authenticated;
grant select,insert on public.order_marketing_attribution to service_role;
create policy "Active admins read campaign attribution" on public.order_marketing_attribution for select to authenticated
 using (exists(select 1 from public.admin_users where id=(select auth.uid()) and is_active is true));
comment on table public.order_marketing_attribution is 'Immutable first checkout campaign capture; not proof of incremental sales. No customer details or advertising click identifiers.';
