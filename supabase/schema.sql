-- Hand and Foot Scorer: Supabase schema
-- Run this once in Supabase: SQL Editor -> New query -> paste -> Run.

create table if not exists public.games (
  id           bigint generated always as identity primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at   timestamptz not null default now(),
  completed_at timestamptz,
  status       text not null default 'active' check (status in ('active', 'completed'))
);

create table if not exists public.teams (
  id        bigint generated always as identity primary key,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  game_id   bigint not null references public.games(id) on delete cascade,
  name      text not null,
  position  int not null
);

create table if not exists public.round_scores (
  id                bigint generated always as identity primary key,
  user_id           uuid not null default auth.uid() references auth.users(id) on delete cascade,
  game_id           bigint not null references public.games(id) on delete cascade,
  team_id           bigint not null references public.teams(id) on delete cascade,
  round_number      int not null check (round_number between 1 and 4),
  finished_first    boolean not null default false,
  threes_hearts     int not null default 0 check (threes_hearts >= 0),
  clean_books       int not null default 0 check (clean_books >= 0),
  dirty_books       int not null default 0 check (dirty_books >= 0),
  discarded_points  int not null default 0 check (discarded_points >= 0),
  total_score       int not null default 0,
  created_at        timestamptz not null default now(),
  unique (game_id, team_id, round_number)   -- blocks double-submits
);

create index if not exists idx_games_user         on public.games(user_id);
create index if not exists idx_teams_game         on public.teams(game_id);
create index if not exists idx_round_scores_game  on public.round_scores(game_id);
create index if not exists idx_round_scores_team  on public.round_scores(team_id);

-- Row Level Security: each signed-in user can only see and change their own rows.
alter table public.games        enable row level security;
alter table public.teams        enable row level security;
alter table public.round_scores enable row level security;

create policy "own games"  on public.games
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own teams"  on public.teams
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own round_scores" on public.round_scores
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
