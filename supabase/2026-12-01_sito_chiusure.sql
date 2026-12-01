-- ============================================================================
-- Chiusure per il sito (dicembre 2026)
--
-- Il sito mostra da solo l'avviso "Siamo chiusi dal … al …" sulla base delle
-- chiusure decise nel gestionale (Impostazioni → Chiusure).
-- La configurazione resta protetta: questa funzione dà al sito SOLO date e
-- servizio (pranzo/cena/tutto) delle chiusure non ancora finite, MAI il
-- motivo (che può essere una nota interna).
--
-- Si può rieseguire senza danni.
-- ============================================================================

create or replace function public.sito_chiusure()
returns table (dal date, al date, servizio text)
language sql
stable
security definer
set search_path to ''
as $$
  select (c->>'startDate')::date as dal,
         coalesce(nullif(c->>'endDate', ''), c->>'startDate')::date as al,
         coalesce(nullif(c->>'service', ''), 'all') as servizio
    from public.configurazione k,
         jsonb_array_elements(coalesce(k.zone_tavoli->'_closures', '[]'::jsonb)) c
   where k.id = 'main'
     and c->>'startDate' ~ '^\d{4}-\d{2}-\d{2}$'
     and coalesce(nullif(c->>'endDate', ''), c->>'startDate')::date >= current_date
   order by 1
   limit 20;
$$;

revoke all on function public.sito_chiusure() from public;
grant execute on function public.sito_chiusure() to anon, authenticated;

notify pgrst, 'reload schema';
