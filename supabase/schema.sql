-- schema.sql
-- -----------------------------------------------------------------------------
-- À exécuter une fois dans l'éditeur SQL de votre projet Supabase.
-- -----------------------------------------------------------------------------

-- Table des commandes passées via le site (SPA)
create table if not exists orders (
  id bigint generated always as identity primary key,
  client_name text not null,
  client_phone text not null,
  client_phone_normalized text,
  client_address text not null,
  client_email text,
  items jsonb not null,             -- [{ id, name, price, qty }, ...]
  total integer not null,           -- montant total en FCFA
  payment_method text default 'Paiement à la livraison',
  status text default 'en_attente', -- en_attente | confirmee | en_livraison | livree | annulee
  notes text,
  created_at timestamptz default now()
);

alter table orders add column if not exists notes text;
alter table orders add column if not exists client_email text;
alter table orders add column if not exists client_phone_normalized text;

-- Table des clients (commandes en ligne ET inscriptions manuelles admin)
create table if not exists clients (
  id bigint generated always as identity primary key,
  name text not null,
  phone text not null,
  email text,
  address text,
  source text default 'en_ligne',   -- 'en_ligne' | 'manuel'
  notes text,
  created_at timestamptz default now()
);

-- Catalogue des produits utilisé par la boutique et l'espace admin.
create table if not exists products (
  id text primary key,
  category text not null,
  name text not null,
  "desc" text not null default '',
  price integer not null check (price >= 0),
  stock integer not null default 0 check (stock >= 0),
  "alertThreshold" integer not null default 3 check ("alertThreshold" >= 0),
  is_active boolean not null default true,
  img text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table products add column if not exists is_active boolean not null default true;

-- Index utiles pour les recherches admin
create index if not exists idx_orders_created_at on orders (created_at desc);
create index if not exists idx_orders_client_email on orders (client_email);
create index if not exists idx_orders_client_phone_normalized on orders (client_phone_normalized);
create index if not exists idx_clients_phone on clients (phone);
create index if not exists idx_products_category on products (category);

-- Codes OTP d'administration : seule l'API service_role peut les lire ou modifier.
create table if not exists admin_otps (
  id text primary key,
  email text not null,
  purpose text not null,
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create table if not exists customer_otps (
  id text primary key,
  target text not null,
  purpose text not null,
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- Sécurité : Row Level Security activée, mais aucune policy publique n'est créée.
-- Seule la clé "service_role" (utilisée uniquement côté serveur dans /api)
-- peut lire/écrire ces tables. Le frontend n'a jamais accès direct à Supabase.
alter table orders enable row level security;
alter table clients enable row level security;
alter table products enable row level security;
alter table admin_otps enable row level security;

-- Codes OTP de vérification des clients (e-mail ou téléphone).
alter table customer_otps enable row level security;

-- Catégories configurables par l'administrateur.
create table if not exists categories (
  id text primary key,
  name text not null,
  description text not null default '',
  icon text not null default 'tag',
  is_active boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into categories (id, name, description, icon, is_active, is_default)
values
  ('caps', 'Casquettes', 'Collection de casquettes de luxe et brodées', 'shirt', true, true),
  ('sacs', 'Sacs & Maroquinerie', 'Sacs classiques, bandoulières et cuirs de luxe', 'shopping-bag', true, true),
  ('parfums', 'Parfums', 'Fragrances envoûtantes et collections spéciales', 'spray-can', true, true),
  ('chaînette & bijoux', 'Chaînette & Bijoux', 'Accessoires, chaînettes et bijoux raffinés', 'gem', true, true)
on conflict (id) do nothing;

alter table categories enable row level security;

-- Paramètres centralisés de la boutique, persistants sur les déploiements serverless.
create table if not exists site_settings (
  id text primary key,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table site_settings enable row level security;
