-- Richieste dal sito: consenso allergie, eliminazione, conservazione (novembre 2026)
--  1. consenso_allergie: quando il cliente ha spuntato il consenso sul sito
--     (stessa frase del pop-up del gestionale). Accettando la richiesta, la
--     prenotazione riceve questo consenso e il pop-up non si ripete.
--  2. Il personale può eliminare una richiesta (pulsante "Elimina").
--  3. Conservazione, ogni notte alle 3:27: le allergie delle richieste si
--     cancellano 10 giorni dopo la data del servizio (come per le
--     prenotazioni); le richieste si eliminano 90 giorni dopo.
-- Si può rieseguire senza danni.

alter table public.richieste_online add column if not exists consenso_allergie timestamptz;

drop policy if exists richieste_elimina on public.richieste_online;
create policy richieste_elimina on public.richieste_online for delete to authenticated
  using (app_ruolo() = any (array['admin', 'staff', 'tablet', 'capo_chef']));
grant delete on public.richieste_online to authenticated;

create or replace function private.conserva_richieste()
returns void
language sql
security definer
set search_path to ''
as $$
  update public.richieste_online set allergie = '' where allergie <> '' and giorno < current_date - 10;
  delete from public.richieste_online where giorno < current_date - 90;
$$;

select cron.unschedule('conservazione-richieste') where exists (select 1 from cron.job where jobname = 'conservazione-richieste');
select cron.schedule('conservazione-richieste', '27 3 * * *', 'select private.conserva_richieste();');

notify pgrst, 'reload schema';
