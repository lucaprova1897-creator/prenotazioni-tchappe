-- =====================================================================
-- Richieste di prenotazione dal sito (novembre 2026)
--
-- Il modulo "Prenota un tavolo" del sito manda qui la richiesta (tramite
-- la funzione "richiesta-tavolo", mai direttamente). Il personale la vede
-- nel gestionale in "Richieste dal sito": "Accetta" apre il modulo della
-- nuova prenotazione già compilato, "Rifiuta" chiede un messaggio. Il
-- cliente riceve la risposta come notifica (se l'ha permessa) e la vede
-- sulla pagina della sua richiesta.
--
-- Separata da "prenotazioni": una richiesta non occupa tavoli e non entra
-- nei conteggi finché qualcuno non la accetta.
-- Si può rieseguire senza danni.
-- =====================================================================

create table if not exists public.richieste_online (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- codice segreto della pagina "segui la tua richiesta" del cliente
  token text not null unique default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  nome text not null,
  telefono text not null,
  email text not null default '',
  giorno date not null,
  servizio text not null check (servizio in ('lunch', 'dinner')),
  persone integer not null check (persone between 1 and 60),
  navetta boolean not null default false,
  note text not null default '',
  lingua text not null default 'it',
  stato text not null default 'nuova' check (stato in ('nuova', 'accettata', 'rifiutata')),
  ora text not null default '',
  risposta text not null default '',
  deciso_da text,
  deciso_il timestamptz,
  prenotazione_id uuid,
  push jsonb
);

create index if not exists richieste_online_stato_idx on public.richieste_online (stato, created_at);

alter table public.richieste_online enable row level security;

-- Il personale (stessi ruoli che possono creare prenotazioni) legge e decide.
-- Nessuno può inserire o cancellare da fuori: lo fa solo la funzione.
drop policy if exists richieste_leggi on public.richieste_online;
create policy richieste_leggi on public.richieste_online for select to authenticated
  using (app_ruolo() = any (array['admin', 'staff', 'tablet', 'capo_chef']));

drop policy if exists richieste_decidi on public.richieste_online;
create policy richieste_decidi on public.richieste_online for update to authenticated
  using (app_ruolo() = any (array['admin', 'staff', 'tablet', 'capo_chef']))
  with check (app_ruolo() = any (array['admin', 'staff', 'tablet', 'capo_chef']));

-- Il codice segreto e l'iscrizione alle notifiche del cliente non si
-- cambiano dal gestionale.
revoke update on public.richieste_online from authenticated;
grant select on public.richieste_online to authenticated;
grant update (stato, ora, risposta, deciso_da, deciso_il, prenotazione_id) on public.richieste_online to authenticated;
revoke all on public.richieste_online from anon;

notify pgrst, 'reload schema';
