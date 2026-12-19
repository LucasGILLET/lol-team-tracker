// Schéma de la base (idempotent : exécuté au démarrage de l'API).
export const SCHEMA_SQL = `-- Schéma de la base (idempotent : exécuté au démarrage de l'API).

create table if not exists team (
  id   int primary key default 1 check (id = 1),
  name text not null default 'Mon équipe'
);
insert into team (id) values (1) on conflict do nothing;

create table if not exists players (
  id      text primary key,
  name    text not null,
  role    text not null,
  riot_id text,
  sort    int not null default 0,
  active  boolean not null default true
);

create table if not exists members (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  name          text not null,
  password_hash text not null,
  role          text not null check (role in ('player', 'coach', 'admin')),
  player_id     text references players(id) on delete set null,
  created_at    timestamptz not null default now()
);

create table if not exists invites (
  token      text primary key,
  role       text not null check (role in ('player', 'coach', 'admin')),
  player_id  text references players(id) on delete set null,
  created_by uuid references members(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at    timestamptz
);

create table if not exists series (
  id         text primary key,
  kind       text not null check (kind in ('scrim', 'tournoi')),
  date       text not null,
  opp        text not null,
  fmt        int  not null default 3,
  patch      text not null default '',
  side       text not null default 'Blue',
  notes      text not null default '',
  comp       text not null default '',
  phase      text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references members(id) on delete set null
);

create table if not exists games (
  id          bigserial primary key,
  series_id   text not null references series(id) on delete cascade,
  idx         int  not null,
  lcu_game_id bigint unique,
  win         boolean not null,
  side        text not null,
  dur         int  not null default 0,
  patch       text not null default '',
  bo          text not null default '',
  bt          text not null default '',
  picks       jsonb not null default '[]',
  epicks      jsonb not null default '[]'
);
create index if not exists games_series_idx on games (series_id, idx);
-- Scrims et matchs planifiés (avant de les jouer) : date, heure, adversaire, lien op.gg, format.
create table if not exists planned (
  id         text primary key,
  kind       text not null check (kind in ('scrim', 'tournoi')),
  date       text not null,
  time       text not null default '',
  opp        text not null,
  opgg       text not null default '',
  fmt        int  not null default 3,
  comp       text not null default '',
  phase      text not null default '',
  notes      text not null default '',
  updated_at timestamptz not null default now()
);
-- Objectif d'entraînement du scrim (ex. « strong side top »), sur le créneau planifié et sur le résultat.
alter table planned add column if not exists goal text not null default '';
alter table series add column if not exists goal text not null default '';
-- Réinitialisation de mot de passe par lien (créé par un admin) + invalidation des anciennes sessions.
alter table members add column if not exists session_version int not null default 0;
create table if not exists password_resets (
  token      text primary key,
  member_id  uuid not null references members(id) on delete cascade,
  created_by uuid references members(id) on delete set null,
  expires_at timestamptz not null,
  used_at    timestamptz
);
-- MVP désigné par le coach (en plus du MVP calculé) : pid d'un de nos joueurs, ou « e:pid » pour son vis-à-vis.
alter table series add column if not exists mvp text not null default '';
alter table games add column if not exists mvp text not null default '';
-- Région op.gg de l'équipe (pour les liens vers les profils des joueurs).
alter table team add column if not exists region text not null default 'euw';
-- Logo de l'équipe : image recadrée et réduite dans le navigateur (256 px), gardée en data URL base64.
-- logo_v change à chaque modification, pour que les navigateurs rechargent l'image.
alter table team add column if not exists logo text not null default '';
alter table team add column if not exists logo_v int not null default 0;
-- Déroulé de la partie (kills et objectifs horodatés), ajouté après la première version.
alter table games add column if not exists events jsonb not null default '[]';
-- Draft de la game : 20 étapes dans l'ordre officiel (bans et picks), saisie par le coach.
alter table games add column if not exists draft jsonb;
-- Revue d'une game : lien de la VOD et notes horodatées.
alter table games add column if not exists review jsonb;
-- Bilan de l'objectif du scrim : atteint (yes), en partie (partial) ou non (no), et une note.
alter table series add column if not exists goal_ok text not null default '';
alter table series add column if not exists goal_note text not null default '';
-- Pool de champions d'un joueur en tier list : [{ champ, tier (S, A, B, C, eviter), note }], dans l'ordre.
-- Les anciens niveaux (confort, apprentissage) sont convertis à la lecture (server/validation.ts).
alter table players add column if not exists pool jsonb not null default '[]';
-- Tier list voulue par le coach pour ce joueur (même format que pool) : le joueur compare la sienne à celle-ci.
alter table players add column if not exists coach_pool jsonb not null default '[]';
-- Comptes secondaires d'un joueur (Riot ID) et son icône d'invocateur (lue chez Riot).
alter table players add column if not exists alts jsonb not null default '[]';
alter table players add column if not exists icon int;
-- Webhook Discord : un résumé est posté dans le salon après chaque import (réglé par un admin).
alter table team add column if not exists discord_webhook text not null default '';
-- Réponses de l'API Riot gardées un moment (préparation des scrims) : comptes, classements, parties.
create table if not exists riot_cache (
  key        text primary key,
  data       jsonb not null,
  expires_at timestamptz not null
);
-- Date de lecture chez Riot : un bouton « Mettre à jour » relit ce qui est plus ancien que le clic.
alter table riot_cache add column if not exists updated_at timestamptz not null default now();
-- Rang de chaque compte, noté chaque jour où il est lu (évolution des LP sur la semaine).
create table if not exists rank_history (
  riot_id text not null,
  day     date not null,
  queue   text not null,
  tier    text not null,
  rank    text not null,
  lp      int not null,
  wins    int not null,
  losses  int not null,
  primary key (riot_id, day, queue)
);
-- Lectures Riot demandées : faites par le serveur en arrière-plan, même l'appli fermée.
create table if not exists riot_queue (
  riot_id      text not null,
  region       text not null,
  depth        text not null default 'full',
  since        bigint,
  requested_at timestamptz not null default now(),
  done_at      timestamptz,
  have         int not null default 0,
  need         int not null default 0,
  err          text,
  primary key (riot_id, region)
);
-- Demandes faites depuis l'appli (« Mettre à jour », Prépa) : avant la mise à jour quotidienne automatique.
alter table riot_queue add column if not exists prio int not null default 0;
alter table riot_queue add column if not exists started_at timestamptz;

-- Export en un clic : ticket temporaire (haché) donné au script d'export local, et parties envoyées par ce script
-- en attente sur la page Importer.
create table if not exists export_tickets (
  hash       text primary key,
  member_id  uuid not null references members(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists export_inbox (
  game_id    bigint primary key,
  member_id  uuid references members(id) on delete set null,
  data       jsonb not null,
  created_at timestamptz not null default now()
);

-- Essais de connexion ratés (limite anti-robot : trop d'échecs sur un email ou une adresse IP = attente).
create table if not exists login_failures (
  id   bigserial primary key,
  email text not null,
  ip    text not null default '',
  at    timestamptz not null default now()
);
create index if not exists login_failures_at_idx on login_failures (at);

-- Objectifs du moment fixés par le coach : pour l'équipe (target = 'team') ou un joueur (target = id du joueur).
-- En cours (active), atteint (done) ou abandonné (dropped).
create table if not exists objectives (
  id         text primary key,
  target     text not null,
  text       text not null,
  status     text not null default 'active' check (status in ('active', 'done', 'dropped')),
  created_at timestamptz not null default now(),
  closed_at  timestamptz,
  created_by uuid references members(id) on delete set null
);
-- Objectif « champions à jouer cette semaine » d'un joueur : semaine du lundi (week, AAAA-MM-JJ), début de la semaine
-- chez le coach (start_ms : lundi 0 h, heure de son appareil), champions et nombre de games à atteindre ([{ c, n }]).
-- Compté sur les parties classées ET normales de tous ses comptes (lecture à part, voir weekGames dans server/riot.ts).
create table if not exists champ_goals (
  player_id  text not null references players(id) on delete cascade,
  week       text not null,
  start_ms   bigint not null,
  champs     jsonb not null default '[]',
  updated_at timestamptz not null default now(),
  created_by uuid references members(id) on delete set null,
  primary key (player_id, week)
);
-- Ce que le coach considère comme « en forme » / « en difficulté » / « inactif » (seuils, voir src/lib/coach.ts).
alter table team add column if not exists form_cfg jsonb;

-- Notes (coach et joueurs). Visibilité : privée (l'auteur seul), staff (coachs et admins), équipe (tout le monde),
-- joueurs choisis (shared : ids des joueurs, plus le staff). Liens facultatifs (série et game, moment de la game,
-- scrim planifié, joueur), étiquettes libres, état pour le staff : à revoir en équipe (todo), vu en équipe (seen), traité (done).
-- Filtrée par le serveur selon qui demande : une note privée n'est jamais envoyée à quelqu'un d'autre que son auteur.
create table if not exists notes (
  id         text primary key,
  author     uuid references members(id) on delete set null,
  body       text not null,
  vis        text not null check (vis in ('private', 'staff', 'team', 'players')),
  shared     jsonb not null default '[]',
  links      jsonb not null default '{}',
  tags       jsonb not null default '[]',
  status     text not null default '' check (status in ('', 'todo', 'seen', 'done')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists notes_created_idx on notes (created_at desc);

create table if not exists availability (
  player_id text not null references players(id) on delete cascade,
  slot      text not null,
  status    int  not null,
  primary key (player_id, slot)
);

-- Dispos du staff (coachs et admins sans joueur lié) : mêmes clés et statuts que celles des joueurs,
-- rattachées au compte (effacées avec lui). Affichées à part dans le planning, hors du compte des joueurs.
create table if not exists staff_availability (
  member_id uuid not null references members(id) on delete cascade,
  slot      text not null,
  status    int  not null,
  primary key (member_id, slot)
);
`;
