-- Optional production Supabase schema for public persistent reviews.
-- Apply via Supabase CLI or SQL Editor when deploying with VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY.

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  username text not null check (char_length(trim(username)) between 2 and 48),
  rating integer not null check (rating between 1 and 5),
  title text not null check (char_length(trim(title)) between 3 and 90),
  message text not null check (char_length(trim(message)) between 10 and 800),
  verified_user boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_reviews_created_at on public.reviews (created_at desc);
create index if not exists idx_reviews_rating on public.reviews (rating desc);

alter table public.reviews enable row level security;

-- Public read access for published reviews
create policy "Public reviews are viewable by everyone"
  on public.reviews
  for select
  to anon, authenticated
  using (true);

-- Validated insert policy: unauthenticated posts cannot claim verified_user = true or impersonate user_id
create policy "Anyone can submit a valid review"
  on public.reviews
  for insert
  to anon, authenticated
  with check (
    rating between 1 and 5
    and char_length(trim(username)) between 2 and 48
    and char_length(trim(title)) between 3 and 90
    and char_length(trim(message)) between 10 and 800
    and (
      (auth.uid() is null and user_id is null and verified_user = false)
      or (auth.uid() is not null and user_id = auth.uid() and verified_user = true)
    )
  );

-- Authenticated authors can delete their own reviews
create policy "Authors can delete own reviews"
  on public.reviews
  for delete
  to authenticated
  using (auth.uid() = user_id);
