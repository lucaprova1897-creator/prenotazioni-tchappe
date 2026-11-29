-- Richieste dal sito: allergie e seggioloni in campi a sé (novembre 2026)
-- Le allergie scritte dal cliente vanno nel campo "allergie" della
-- prenotazione quando il personale accetta; i seggioloni nel loro contatore.
-- Si può rieseguire senza danni.

alter table public.richieste_online add column if not exists allergie text not null default '';
alter table public.richieste_online add column if not exists seggioloni integer not null default 0;

notify pgrst, 'reload schema';
