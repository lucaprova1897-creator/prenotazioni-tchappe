// Edge Function "richiesta-tavolo" — Lou Tchappé
// Richieste di prenotazione dal sito (tabella richieste_online).
//
//   POST {azione:"crea", nome, telefono, email?, giorno, servizio, ora, persone, seggioloni, allergie, consenso_allergie, note, lingua, sito:""}
//        → controlla i dati e che l'orario sia libero, salva la richiesta, avvisa il
//          personale (notifica push a chi riceve "nuova prenotazione"), risponde {token}
//   POST {azione:"iscrivi", token, push:{endpoint, keys}}
//        → il cliente accetta di ricevere la risposta come notifica
//   GET  ?token=…  → stato della richiesta per la pagina del cliente
//   GET  ?giorno=AAAA-MM-GG&servizio=lunch|dinner → orari liberi per il modulo del sito
//   POST {azione:"avvisa", id}  (dal gestionale, con l'accesso del personale)
//        → dopo Accetta/Rifiuta manda la notifica al cliente, se l'ha permessa
//
// Il sito non ha chiavi: scrive solo da qui, con i controlli qui sotto.

import webpush from "npm:web-push@3.6.7";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
webpush.setVapidDetails("mailto:info@loutchappe.it", Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const H = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "Content-Type": "application/json" };
const SITO = "https://lou-tchappe-anteprima.netlify.app/";

function risposta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
const testo = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const oggiItalia = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const dataIt = (iso: string) => iso.split("-").reverse().join("/");

async function conta(filtro: string) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/richieste_online?select=id&${filtro}`, {
    method: "HEAD", headers: { ...H, Prefer: "count=exact" },
  });
  return Number((r.headers.get("content-range") || "*/0").split("/")[1]) || 0;
}

/* ------------------------------ Orari liberi ------------------------------ */
// Stesse regole del gestionale (zone_tavoli._regolePrenotazioni, vedi
// SharedTables.getBookingRules): se cambiano i valori di partenza là,
// cambiarli anche qui.
const REGOLE_BASE = {
  services: { lunch: { start: "12:00", end: "14:30" }, dinner: { start: "19:00", end: "22:00" } },
  slotDurationMinutes: 15,
  maxBookingsPerSlot: 4,
};
const minuti = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const hhmm = (t: number) => String(Math.floor(t / 60) % 24).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0");

async function configurazione() {
  const conf = await fetch(`${SUPABASE_URL}/rest/v1/configurazione?id=eq.main&select=zone_tavoli`, { headers: H });
  return (await conf.json())?.[0]?.zone_tavoli || {};
}

function regole(zt: Record<string, any>) {
  const r = zt._regolePrenotazioni || {};
  const s = r.services || {};
  const ok = (v: unknown, d: string) => (typeof v === "string" && /^\d{2}:\d{2}$/.test(v) ? v : d);
  return {
    services: {
      lunch: { start: ok(s.lunch?.start, REGOLE_BASE.services.lunch.start), end: ok(s.lunch?.end, REGOLE_BASE.services.lunch.end) },
      dinner: { start: ok(s.dinner?.start, REGOLE_BASE.services.dinner.start), end: ok(s.dinner?.end, REGOLE_BASE.services.dinner.end) },
    } as Record<string, { start: string; end: string }>,
    passo: Math.max(5, Number(r.slotDurationMinutes) || REGOLE_BASE.slotDurationMinutes),
    max: Math.max(1, Number(r.maxBookingsPerSlot) || REGOLE_BASE.maxBookingsPerSlot),
  };
}

async function disponibilita(giorno: string, servizio: string) {
  const zt = await configurazione();
  const R = regole(zt);
  const chiusura = (zt._closures || []).find((c: any) =>
    giorno >= c.startDate && giorno <= (c.endDate || c.startDate) && (c.service === "all" || c.service === servizio));
  if (chiusura) return { chiuso: true, max: R.max, orari: [] as { ora: string; libero: boolean }[] };

  const conteggi: Record<string, number> = {};
  const pren = await fetch(`${SUPABASE_URL}/rest/v1/prenotazioni?date=eq.${giorno}&service=eq.${servizio}&select=time,status`, { headers: H });
  for (const b of (await pren.json()) || []) {
    if (["cancelled", "archived", "completed"].includes(b.status)) continue;
    conteggi[b.time] = (conteggi[b.time] || 0) + 1;
  }
  // anche le richieste in attesa di risposta tengono il posto
  const ric = await fetch(`${SUPABASE_URL}/rest/v1/richieste_online?giorno=eq.${giorno}&servizio=eq.${servizio}&stato=eq.nuova&select=ora`, { headers: H });
  for (const r of (await ric.json()) || []) if (r.ora) conteggi[r.ora] = (conteggi[r.ora] || 0) + 1;

  // oggi: niente orari già passati (almeno un'ora di anticipo)
  let daMinuti = 0;
  if (giorno === oggiItalia()) {
    const ora = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    daMinuti = minuti(ora) + 60;
  }
  const sv = R.services[servizio];
  const orari: { ora: string; libero: boolean }[] = [];
  for (let t = minuti(sv.start); t < minuti(sv.end); t += R.passo) {
    if (t < daMinuti) continue;
    const o = hhmm(t);
    orari.push({ ora: o, libero: (conteggi[o] || 0) < R.max });
  }
  return { chiuso: false, max: R.max, orari };
}

/* ------------------------------ Testi al cliente ------------------------------ */
const TESTI: Record<string, Record<string, string>> = {
  it: { okT: "✅ Tavolo confermato", koT: "Lou Tchappé · la tua richiesta", ok: "Ti aspettiamo {giorno}{ora}, {persone} persone.", ko: "Purtroppo non abbiamo posto per quella data.", pranzo: "a pranzo", cena: "a cena", alle: " alle " },
  en: { okT: "✅ Table confirmed", koT: "Lou Tchappé · your request", ok: "We look forward to seeing you {giorno}{ora}, {persone} guests.", ko: "Unfortunately we have no table available for that date.", pranzo: "for lunch", cena: "for dinner", alle: " at " },
  fr: { okT: "✅ Table confirmée", koT: "Lou Tchappé · votre demande", ok: "Nous vous attendons {giorno}{ora}, {persone} personnes.", ko: "Malheureusement nous n'avons pas de place pour cette date.", pranzo: "au déjeuner", cena: "au dîner", alle: " à " },
};

function messaggioCliente(r: Record<string, any>) {
  const t = TESTI[r.lingua] || TESTI.it;
  const giorno = dataIt(r.giorno) + " " + (r.servizio === "lunch" ? t.pranzo : t.cena);
  if (r.stato === "accettata") {
    const corpo = t.ok.replace("{giorno}", giorno).replace("{ora}", r.ora ? t.alle + r.ora : "").replace("{persone}", String(r.persone));
    return { title: t.okT, body: corpo + (r.risposta ? "\n" + r.risposta : "") };
  }
  return { title: t.koT, body: r.risposta || t.ko };
}

/* ------------------------------ Avviso al personale ------------------------------ */
async function avvisaPersonale(r: Record<string, any>) {
  try {
    const conf = await fetch(`${SUPABASE_URL}/rest/v1/configurazione?id=eq.main&select=zone_tavoli`, { headers: H });
    const subs: any[] = ((await conf.json())?.[0]?.zone_tavoli?._pushSubscriptions) || [];
    const oggi = r.giorno === oggiItalia();
    const perDispositivo = new Map<string, any>();
    for (const s of subs) {
      const k = s.deviceId || s.endpoint;
      const old = perDispositivo.get(k);
      if (!old || new Date(s.updatedAt || 0) > new Date(old.updatedAt || 0)) perDispositivo.set(k, s);
    }
    const corpo = r.nome + " — " + r.persone + " persone " + dataIt(r.giorno) + " (" + (r.servizio === "lunch" ? "Pranzo" : "Cena") + (r.ora ? " " + r.ora : "") + ")" + (r.seggioloni ? " + " + r.seggioloni + " seggiolone" : "") + (r.navetta ? " · navetta" : "") + (r.allergie ? " · ⚠️ allergie" : "");
    const scelti = [...perDispositivo.values()]
      .filter((s) => { const p = s.notificationPrefs || {}; return p.new_booking_any || (oggi && p.new_booking_today); });
    const esiti = await Promise.allSettled(scelti.map((s) => webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys },
      JSON.stringify({ title: "📩 RICHIESTA DAL SITO", body: corpo, url: "/?open=richieste" }))));
    esiti.forEach((e, i) => {
      if (e.status === "rejected") {
        console.error("avviso personale fallito:", scelti[i].operatorName || "?", (e.reason as any)?.statusCode || "", String(e.reason).slice(0, 200));
      }
    });
    console.log("avviso personale: inviati", esiti.filter((e) => e.status === "fulfilled").length, "su", scelti.length);
  } catch (e) {
    console.error("avviso personale:", (e as Error).message);
  }
}

/* ------------------------------ Chi è del personale ------------------------------ */
async function personaleValido(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const u = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } });
  if (!u.ok) return false;
  const user = await u.json();
  const p = await fetch(`${SUPABASE_URL}/rest/v1/rpc/acc_profilo`, { method: "POST", headers: H, body: JSON.stringify({ p_uid: user.id }) });
  const prof = p.ok ? await p.json() : null;
  return !!prof && prof.sospeso === false;
}

/* ------------------------------------ Azioni ------------------------------------ */
async function crea(b: Record<string, any>) {
  if (testo(b.sito, 10)) return risposta({ ok: true, token: "" }); // trappola per i programmi automatici
  const nome = testo(b.nome, 80);
  const telefono = testo(b.telefono, 25);
  const email = testo(b.email, 120);
  const giorno = testo(b.giorno, 10);
  const servizio = b.servizio === "lunch" ? "lunch" : b.servizio === "dinner" ? "dinner" : "";
  const persone = Math.floor(Number(b.persone));
  const lingua = ["it", "en", "fr"].includes(b.lingua) ? b.lingua : "it";
  const oggi = oggiItalia();
  const traUnAnno = new Date(Date.now() + 366 * 864e5).toISOString().slice(0, 10);

  if (nome.length < 2) return risposta({ errore: "nome" }, 400);
  if (!/^\+?[\d\s().-]{6,25}$/.test(telefono) || telefono.replace(/\D/g, "").length < 6) return risposta({ errore: "telefono" }, 400);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return risposta({ errore: "email" }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno) || giorno < oggi || giorno > traUnAnno) return risposta({ errore: "giorno" }, 400);
  if (!servizio) return risposta({ errore: "servizio" }, 400);
  if (!(persone >= 1 && persone <= 40)) return risposta({ errore: "persone" }, 400);
  const ora = testo(b.ora, 5);
  if (!/^\d{2}:\d{2}$/.test(ora)) return risposta({ errore: "orario" }, 400);
  const disp = await disponibilita(giorno, servizio);
  if (disp.chiuso) return risposta({ errore: "chiuso" }, 409);
  const scelta = disp.orari.find((o) => o.ora === ora);
  if (!scelta) return risposta({ errore: "orario" }, 400);
  if (!scelta.libero) return risposta({ errore: "pieno" }, 409);

  // freno agli invii ripetuti: 3 per numero ogni 10 minuti, 40 in tutto ogni 10 minuti
  const dieciMinuti = new Date(Date.now() - 10 * 60000).toISOString();
  if (await conta(`telefono=eq.${encodeURIComponent(telefono)}&created_at=gte.${dieciMinuti}`) >= 3 ||
      await conta(`created_at=gte.${dieciMinuti}`) >= 40) {
    return risposta({ errore: "troppe" }, 429);
  }

  const seggioloni = Math.min(6, Math.max(0, Math.floor(Number(b.seggioloni) || 0)));
  // allergie: solo con il consenso spuntato dal cliente (stessa frase del pop-up del gestionale)
  const allergie = testo(b.allergie, 300);
  if (allergie && b.consenso_allergie !== true) return risposta({ errore: "consenso" }, 400);
  const riga = {
    nome, telefono, email, giorno, servizio, persone, ora, seggioloni, allergie,
    consenso_allergie: allergie ? new Date().toISOString() : null,
    navetta: b.navetta === true, note: testo(b.note, 500), lingua,
  };
  const ins = await fetch(`${SUPABASE_URL}/rest/v1/richieste_online`, {
    method: "POST", headers: { ...H, Prefer: "return=representation" }, body: JSON.stringify(riga),
  });
  if (!ins.ok) { console.error("inserimento:", await ins.text()); return risposta({ errore: "salvataggio" }, 500); }
  const creata = (await ins.json())[0];
  await avvisaPersonale(creata);
  return risposta({ ok: true, token: creata.token });
}

async function iscrivi(b: Record<string, any>) {
  const token = testo(b.token, 64);
  const p = b.push || {};
  const endpoint = testo(p.endpoint, 1000);
  if (!/^[a-f0-9]{64}$/.test(token) || !/^https:\/\//.test(endpoint) || !p.keys?.p256dh || !p.keys?.auth) return risposta({ errore: "dati" }, 400);
  const push = { endpoint, keys: { p256dh: testo(p.keys.p256dh, 200), auth: testo(p.keys.auth, 100) } };
  const r = await fetch(`${SUPABASE_URL}/rest/v1/richieste_online?token=eq.${token}`, {
    method: "PATCH", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ push }),
  });
  return risposta({ ok: r.ok });
}

async function stato(token: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return risposta({ errore: "token" }, 400);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/richieste_online?token=eq.${token}&select=nome,giorno,servizio,persone,seggioloni,navetta,stato,ora,risposta,lingua`, { headers: H });
  const riga = (await r.json())?.[0];
  return riga ? risposta(riga) : risposta({ errore: "non trovata" }, 404);
}

async function avvisa(req: Request, b: Record<string, any>) {
  if (!(await personaleValido(req))) return risposta({ errore: "non autorizzato" }, 401);
  const id = testo(b.id, 40);
  if (!/^[0-9a-f-]{36}$/.test(id)) return risposta({ errore: "id" }, 400);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/richieste_online?id=eq.${id}&select=*`, { headers: H });
  const riga = (await r.json())?.[0];
  if (!riga || riga.stato === "nuova") return risposta({ inviato: false, motivo: "non decisa" });
  if (!riga.push?.endpoint) return risposta({ inviato: false, motivo: "senza notifiche" });
  const m = messaggioCliente(riga);
  try {
    await webpush.sendNotification(riga.push, JSON.stringify({ title: m.title, body: m.body, url: SITO + "#richiesta=" + riga.token }));
    return risposta({ inviato: true });
  } catch (e) {
    console.error("notifica cliente:", (e as any)?.statusCode || "", String(e));
    return risposta({ inviato: false, motivo: "invio fallito" });
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.method === "GET") {
      const q = new URL(req.url).searchParams;
      if (q.has("giorno")) {
        const giorno = q.get("giorno") || "";
        const servizio = q.get("servizio") || "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(giorno) || giorno < oggiItalia() || !["lunch", "dinner"].includes(servizio)) {
          return risposta({ errore: "dati" }, 400);
        }
        return risposta(await disponibilita(giorno, servizio));
      }
      return await stato(q.get("token") || "");
    }
    if (req.method !== "POST") return risposta({ errore: "metodo" }, 405);
    const b = await req.json().catch(() => ({}));
    if (b.azione === "crea") return await crea(b);
    if (b.azione === "iscrivi") return await iscrivi(b);
    if (b.azione === "avvisa") return await avvisa(req, b);
    return risposta({ errore: "azione" }, 400);
  } catch (e) {
    console.error("richiesta-tavolo:", (e as Error).message);
    return risposta({ errore: "interno" }, 500);
  }
});
