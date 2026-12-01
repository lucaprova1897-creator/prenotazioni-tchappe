-- ============================================================================
-- Sezione "Sito" del gestionale (dicembre 2026)
--
-- I titolari aggiornano da soli alcune parti del sito loutchappe.it:
--  - avviso in evidenza (testo in 3 lingue, dal/al)
--  - apertura e orari (testo in 3 lingue)
--  - foto dei piatti con didascalia (3 lingue) e foto del locale
-- Tutto sta in UNA riga di public.sito_contenuti (colonna "dati", jsonb).
-- Le foto stanno nel contenitore pubblico "sito" di Supabase Storage.
--
-- Chi può fare cosa:
--  - leggere: chiunque (sono contenuti pubblici del sito);
--  - modificare e caricare foto: solo gli amministratori (app_admin()).
--
-- Si può rieseguire senza danni.
-- ============================================================================

create table if not exists public.sito_contenuti (
  id text primary key default 'main',
  dati jsonb not null default '{}'::jsonb,
  aggiornato_il timestamptz not null default now(),
  aggiornato_da text not null default ''
);
insert into public.sito_contenuti (id) values ('main') on conflict (id) do nothing;

alter table public.sito_contenuti enable row level security;

drop policy if exists sito_leggi on public.sito_contenuti;
create policy sito_leggi on public.sito_contenuti for select to anon, authenticated using (true);

drop policy if exists sito_modifica on public.sito_contenuti;
create policy sito_modifica on public.sito_contenuti for update to authenticated
  using (app_admin()) with check (app_admin());

grant select on public.sito_contenuti to anon, authenticated;
grant update on public.sito_contenuti to authenticated;

-- Contenitore delle foto: pubblico in lettura, max 6 MB, solo immagini
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sito', 'sito', true, 6291456, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = true, file_size_limit = 6291456,
  allowed_mime_types = array['image/webp', 'image/jpeg', 'image/png'];

drop policy if exists sito_foto_leggi on storage.objects;
create policy sito_foto_leggi on storage.objects for select to anon, authenticated
  using (bucket_id = 'sito');

drop policy if exists sito_foto_carica on storage.objects;
create policy sito_foto_carica on storage.objects for insert to authenticated
  with check (bucket_id = 'sito' and public.app_admin());

drop policy if exists sito_foto_cambia on storage.objects;
create policy sito_foto_cambia on storage.objects for update to authenticated
  using (bucket_id = 'sito' and public.app_admin()) with check (bucket_id = 'sito' and public.app_admin());

drop policy if exists sito_foto_elimina on storage.objects;
create policy sito_foto_elimina on storage.objects for delete to authenticated
  using (bucket_id = 'sito' and public.app_admin());

notify pgrst, 'reload schema';
