// Edge Function "menu-pubblico" — Lou Tchappé
// La legge la pagina pubblica del QR code (lou-tchappe.netlify.app).
// Restituisce SOLO i piatti del giorno confermati dallo chef, con le
// traduzioni, e i pulsanti "Menù sul QR code" (menu completo, Capodanno…)
// visibili oggi ("speciale" = ha delle date, va in evidenza; "incorpora" =
// versione Canva da mostrare dentro la pagina). Nessun dato personale, nessuna chiave nella pagina:
// chiunque può leggere, nessuno può scrivere.
//
// GET  ?data=AAAA-MM-GG  (facoltativo, di default oggi in Italia)
//
// Copia di quanto pubblicato su Supabase (progetto prenotazioni-ristorante).

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const ORDINE = ["antipasti", "primi", "secondi", "contorni", "dolci", "altro"];
const CATEGORIE: Record<string, { it: string; en: string; fr: string }> = {
  antipasti: { it: "Antipasti", en: "Starters", fr: "Entrées" },
  primi: { it: "Primi", en: "First courses", fr: "Premiers plats" },
  secondi: { it: "Secondi", en: "Main courses", fr: "Plats principaux" },
  contorni: { it: "Contorni", en: "Side dishes", fr: "Accompagnements" },
  dolci: { it: "Dolci", en: "Desserts", fr: "Desserts" },
  altro: { it: "Speciali", en: "Specials", fr: "Spécialités" },
};

function oggiItalia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function statoUnico(s: Record<string, unknown>) {
  const st = s.status as string;
  if (["pending", "confermato", "non_disponibile", "modificato"].includes(st)) return st;
  if (s.approval === "rejected" || st === "esaurito") return "non_disponibile";
  if (s.approval === "approved") return "confermato";
  return "pending";
}

const testo = (v: unknown, max = 400) => String(v ?? "").trim().slice(0, max);
const isoOk = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

function linkSicuro(v: unknown) {
  try {
    const u = new URL(String(v ?? "").trim());
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

// Link corti di Canva (canva.link/…): si segue il rimando una volta e si
// ricorda finché la funzione resta accesa.
const corti = new Map<string, string>();
async function espandiCanva(link: string) {
  try {
    const u = new URL(link);
    if (u.hostname !== "canva.link") return link;
    if (corti.has(link)) return corti.get(link)!;
    const r = await fetch(link, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    const dove = linkSicuro(r.headers.get("location"));
    await r.body?.cancel();
    if (!dove) return link;
    corti.set(link, dove);
    return dove;
  } catch {
    return link;
  }
}

// Link di visualizzazione Canva → versione da incorporare nella pagina
// (il cliente resta su lou-tchappe.netlify.app). "" se non è un design Canva.
function incorporaCanva(link: string) {
  try {
    const u = new URL(link);
    const m = u.pathname.match(/^\/design\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\/view\/?$/);
    if (!/(^|\.)canva\.com$/.test(u.hostname) || !m) return "";
    return `https://www.canva.com/design/${m[1]}/${m[2]}/view?embed`;
  } catch {
    return "";
  }
}

// Pulsanti "Menù sul QR code": accesi, dentro le date (se ci sono), con un link https
async function menuDelGiorno(lista: unknown, data: string) {
  if (!Array.isArray(lista)) return [];
  const scelti = lista
    .filter((l: Record<string, unknown>) => l && l.active !== false)
    .filter((l: Record<string, unknown>) => !isoOk(l.startDate) || data >= (l.startDate as string))
    .filter((l: Record<string, unknown>) => !isoOk(l.endDate) || data <= (l.endDate as string))
    .map((l: Record<string, unknown>) => ({
      titolo: { it: testo(l.title, 60), en: testo(l.titleEn, 60), fr: testo(l.titleFr, 60) },
      link: linkSicuro(l.url),
      // con le date è un menu "a tempo" (Capodanno…): la pagina lo mette in evidenza
      speciale: isoOk(l.startDate) || isoOk(l.endDate),
      incorpora: "",
      // versione del menu per chi ha scelto l'inglese o il francese (facoltativa:
      // senza, la pagina apre quella italiana)
      lingue: {
        en: { link: linkSicuro(l.urlEn), incorpora: "" },
        fr: { link: linkSicuro(l.urlFr), incorpora: "" },
      } as Record<string, { link: string; incorpora: string }>,
    }))
    .filter((l) => l.titolo.it && l.link)
    .slice(0, 12);
  for (const m of scelti) {
    m.link = await espandiCanva(m.link);
    m.incorpora = incorporaCanva(m.link);
    for (const k of Object.keys(m.lingue)) {
      const v = m.lingue[k];
      if (!v.link) { delete m.lingue[k]; continue; }
      v.link = await espandiCanva(v.link);
      v.incorpora = incorporaCanva(v.link);
    }
  }
  return scelti;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const u = new URL(req.url);
    const richiesta = u.searchParams.get("data");
    const data = richiesta && isoOk(richiesta) ? richiesta : oggiItalia();
    const res = await fetch(`${URL_}/rest/v1/configurazione?id=eq.main&select=zone_tavoli`, {
      headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}` },
    });
    const rows = await res.json();
    const zt = rows?.[0]?.zone_tavoli || {};
    const lista: Record<string, unknown>[] = (zt._dailySpecials || {})[data] || [];
    const piatti = lista
      .filter((s) => statoUnico(s) === "confermato" && testo(s.name))
      .map((s) => {
        const cat = ORDINE.includes(s.category as string) ? (s.category as string) : "altro";
        return {
          categoria: cat,
          categoria_nome: CATEGORIE[cat],
          nome: { it: testo(s.name, 120), en: testo(s.nameEn, 120), fr: testo(s.nameFr, 120) },
          descrizione: { it: testo(s.description), en: testo(s.descriptionEn), fr: testo(s.descriptionFr) },
          prezzo: typeof s.price === "number" ? s.price : null,
        };
      })
      .sort((a, b) => ORDINE.indexOf(a.categoria) - ORDINE.indexOf(b.categoria));
    const menu = await menuDelGiorno(zt._menuLinks, data);
    return new Response(JSON.stringify({ data, piatti, menu }), {
      headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=60" },
    });
  } catch (e) {
    console.error("menu-pubblico:", (e as Error).message);
    return new Response(JSON.stringify({ data: null, piatti: [], menu: [], errore: "non disponibile" }), {
      status: 500, headers: { ...CORS, "Content-Type": "application/json" },
    });
  }
});
