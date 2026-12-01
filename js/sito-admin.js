/**
 * sito-admin.js — sezione "Sito internet" (dicembre 2026), solo amministratori.
 * Si scarica solo quando la si apre (UI.showScreen('sito')): per sala e
 * cucina il gestionale non pesa di più.
 *
 * I titolari aggiornano da soli, senza passare dallo sviluppatore:
 *  - avviso in evidenza (con date: compare e sparisce da solo)
 *  - apertura e orari
 *  - foto dei piatti con didascalia, foto del locale: ogni foto mostra
 *    dove si trova nella pagina e l'anteprima prima di confermare
 *  - menù di Canva (spostati qui da Impostazioni)
 * Testi in italiano; inglese e francese con "Traduci" (correggibili).
 *
 * Dati: riga "main" di public.sito_contenuti (colonna dati, jsonb);
 * foto nel contenitore pubblico "sito" di Supabase Storage.
 * Il sito li legge con js/contenuti.js.
 */
const SitoAdmin = {
  URL: SUPABASE_URL + '/rest/v1/sito_contenuti?id=eq.main',
  STORAGE: SUPABASE_URL + '/storage/v1/object/',
  // dove stanno le foto originali del sito (per le miniature "com'è ora")
  SITO: 'https://lou-tchappe-anteprima.netlify.app/img/',
  dati: {},
  aggiornato: null,

  PIATTI: [
    { img: 'fonduta-800.jpg', it: 'Fonduta', en: 'Fondue', fr: 'Fondue' },
    { img: 'agnello-800.jpg', it: 'Agnello', en: 'Lamb', fr: 'Agneau' },
    { img: 'tagliatelle-800.jpg', it: 'Pasta fresca', en: 'Fresh pasta', fr: 'Pâtes fraîches' },
    { img: 'trota-800.jpg', it: 'Trota', en: 'Trout', fr: 'Truite' },
    { img: 'polenta-800.jpg', it: 'Polenta', en: 'Polenta', fr: 'Polenta' },
    { img: 'anatra-800.jpg', it: 'Anatra', en: 'Duck', fr: 'Canard' },
    { img: 'carpaccio-800.jpg', it: 'Taglieri', en: 'Cheese & cured meats', fr: 'Planches du terroir' },
    { img: 'dolce-800.jpg', it: 'Dolci', en: 'Desserts', fr: 'Desserts' },
    { img: 'tegole-800.jpg', it: 'Tegole', en: 'Tegole biscuits', fr: 'Tuiles de Cogne' },
  ],
  LOCALE: [
    { img: 'facciata2-1600.jpg', nome: 'Foto grande (larga)', forma: 'wide' },
    { img: 'fiori-800.jpg', nome: 'Foto alta', forma: 'tall' },
    { img: 'sala-800.jpg', nome: 'Foto piccola' },
    { img: 'sala2-800.jpg', nome: 'Foto piccola' },
    { img: 'tavolo-800.jpg', nome: 'Foto piccola' },
    { img: 'cantina-800.jpg', nome: 'Foto piccola' },
  ],

  esc(s) { return UI.escapeHTML(s == null ? '' : String(s)); },
  slot(k) { return (this.dati.foto && this.dati.foto[k]) || {}; },
  fotoAttuale(k) {
    const s = this.slot(k);
    if (s.url) return s.url;
    if (k === 'apertura') return this.SITO + 'lillaz-cascata-ghiaccio-1200.webp';
    const [tipo, n] = k.split('-');
    const def = (tipo === 'piatto' ? this.PIATTI : this.LOCALE)[Number(n) - 1];
    return def ? this.SITO + def.img : '';
  },
  didascalia(k, l) {
    const s = this.slot(k);
    if (s.didascalia && s.didascalia[l]) return s.didascalia[l];
    const def = this.PIATTI[Number(k.split('-')[1]) - 1];
    return def ? def[l] : '';
  },

  /* ------------------------------ Dati ------------------------------ */
  async carica() {
    const res = await fetch(this.URL + '&select=dati,aggiornato_il,aggiornato_da');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rows = await res.json();
    this.dati = (rows[0] && rows[0].dati) || {};
    this.aggiornato = rows[0] || null;
  },

  // Salva una sola parte (avviso, orari, foto…): rilegge prima, così non
  // cancella quello che un altro amministratore ha appena salvato.
  async salva(parte, valore) {
    await this.carica();
    const dati = Object.assign({}, this.dati, { [parte]: valore });
    const res = await fetch(this.URL, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
      body: JSON.stringify({ dati, aggiornato_il: new Date().toISOString(), aggiornato_da: (DB.getOperator && DB.getOperator()) || '' }),
    });
    const rows = res.ok ? await res.json() : null;
    if (!rows || !rows.length) throw new Error(res.ok ? 'permesso' : 'HTTP ' + res.status);
    this.dati = rows[0].dati || dati;
    this.aggiornato = rows[0];
  },

  async traduci(testi) {
    const r = await DB.accesso('traduci', { testi });
    if (!r || r.errore || !r.traduzioni) throw new Error((r && r.errore) || 'Traduzione non riuscita');
    return r.traduzioni; // { en: [...], fr: [...] }
  },

  /* ----------------------------- Schermata ----------------------------- */
  async render() {
    this.stile();
    const box = document.getElementById('sitoContent');
    if (!box) return;
    // i menù di Canva tornano al loro posto prima di ridisegnare (se no si perderebbero)
    const menuPrima = document.getElementById('cfgMenuLinksSection'), parcheggio = document.getElementById('sitoParking');
    if (menuPrima && parcheggio && menuPrima.parentNode !== parcheggio) parcheggio.appendChild(menuPrima);
    if (!DB.isFullAdmin()) { box.innerHTML = '<p class="sa-note">Questa sezione è riservata agli amministratori.</p>'; return; }
    box.innerHTML = '<p class="sa-note">Carico i contenuti del sito…</p>';
    try { await this.carica(); } catch (e) {
      box.innerHTML = '<p class="sa-note">Non riesco a leggere i contenuti del sito: controlla la connessione e riprova.</p>';
      return;
    }
    const agg = this.aggiornato && this.aggiornato.aggiornato_da
      ? 'Ultima modifica: ' + this.esc(this.aggiornato.aggiornato_da) + ', ' + new Date(this.aggiornato.aggiornato_il).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
      : '';
    box.innerHTML =
      '<p class="sa-note">Quello che salvi qui compare sul sito entro pochi secondi, in italiano, inglese e francese. ' + agg + '</p>' +
      this.htmlAvviso() + this.htmlOrari() + this.htmlFoto() +
      '<div id="sitoMenuSlot"></div>';
    this.bindAvviso(); this.bindOrari(); this.bindFoto();
    // menù di Canva: la sezione di sempre, spostata qui
    const menu = document.getElementById('cfgMenuLinksSection');
    if (menu) {
      document.getElementById('sitoMenuSlot').appendChild(menu);
      menu.style.display = '';
      UI.renderMenuLinksEditor();
    }
  },

  htmlTre(id, val, righe, ph) {
    const v = val || {};
    const campo = (l) => righe > 1
      ? '<textarea class="text-input sa-ta" id="' + id + '_' + l + '" rows="' + righe + '" placeholder="' + (l === 'it' ? ph : '') + '">' + this.esc(v[l]) + '</textarea>'
      : '<input type="text" class="text-input" id="' + id + '_' + l + '" maxlength="120" value="' + this.esc(v[l]) + '">';
    return campo('it') +
      '<details class="sa-lingue"><summary>🌍 Inglese e francese' + (v.en && v.fr ? ' ✓' : '') + '</summary>' +
        '<button type="button" class="sa-traduci" data-tr="' + id + '">Traduci dall\'italiano</button>' +
        '<label class="sa-lab">🇬🇧 Inglese</label>' + campo('en') +
        '<label class="sa-lab">🇫🇷 Francese</label>' + campo('fr') +
      '</details>';
  },
  leggiTre(id) {
    const o = {};
    ['it', 'en', 'fr'].forEach(l => { const el = document.getElementById(id + '_' + l); if (el) o[l] = el.value.trim(); });
    return o;
  },
  bindTraduci(scope) {
    scope.querySelectorAll('.sa-traduci').forEach(btn => btn.addEventListener('click', async () => {
      const id = btn.dataset.tr, it = document.getElementById(id + '_it').value.trim();
      if (!it) { UI.toast('Scrivi prima il testo in italiano', 'warning'); return; }
      btn.disabled = true; btn.textContent = 'Traduco…';
      try {
        const t = await this.traduci([it]);
        ['en', 'fr'].forEach(l => { const el = document.getElementById(id + '_' + l); el.value = (t[l] || [])[0] || ''; el.classList.add('sa-fresh'); });
        UI.toast('Traduzioni pronte: controllale prima di salvare');
      } catch (e) { UI.toast(e.message, 'warning'); }
      btn.disabled = false; btn.textContent = 'Traduci dall\'italiano';
    }));
  },

  /* ------------------------------ Avviso ------------------------------ */
  htmlAvviso() {
    const a = this.dati.avviso || {};
    const oggi = Utils.todayISO ? Utils.todayISO() : new Date().toISOString().slice(0, 10);
    const stato = !a.testo || !a.testo.it ? 'Nessun avviso sul sito'
      : a.attivo === false ? 'Spento: non si vede sul sito'
      : (a.al && a.al < oggi) ? 'Scaduto: non si vede più'
      : (a.dal && a.dal > oggi) ? 'Comparirà dal ' + UI.dateLabel(a.dal)
      : 'Visibile adesso sul sito';
    return '<div class="config-section sa-card" id="saAvviso"><h3>📢 Avviso in evidenza</h3>' +
      '<p class="sa-help">Un riquadro che compare in basso su tutte le pagine del sito. Le chiusure ci finiscono da sole; qui sotto potete aggiungere un avviso vostro ("Sabato sera polenta e musica"), che con le date compare e sparisce da solo.</p>' +
      this.htmlChiusure() +
      '<p class="sa-lab" style="margin-top:16px">Avviso scritto da voi</p>' +
      '<p class="sa-stato">' + this.esc(stato) + '</p>' +
      this.htmlTre('saAvv', a.testo, 2, 'Es. Chiusi per ferie dal 7 al 20 gennaio. Buone feste!') +
      '<div class="sa-date"><label>Dal <input type="date" class="text-input" id="saAvvDal" value="' + this.esc(a.dal || '') + '"></label>' +
      '<label>Al <input type="date" class="text-input" id="saAvvAl" value="' + this.esc(a.al || '') + '"></label></div>' +
      '<p class="sa-help">Date facoltative: senza date l\'avviso resta finché non lo spegni.</p>' +
      '<div class="sa-anteprima"><span class="sa-ico">!</span><span id="saAvvPrev">' + this.esc((a.testo && a.testo.it) || 'Anteprima dell\'avviso') + '</span></div>' +
      '<div class="sa-azioni"><button type="button" class="save-btn" id="saAvvSalva">Salva e mostra sul sito</button>' +
      (a.testo && a.testo.it ? '<button type="button" class="zone-add-btn" id="saAvvSpegni">' + (a.attivo === false ? 'Riaccendi' : 'Spegni avviso') + '</button>' : '') + '</div></div>';
  },
  bindAvviso() {
    const card = document.getElementById('saAvviso');
    this.bindTraduci(card);
    this.bindChiusure();
    document.getElementById('saAvv_it').addEventListener('input', (e) => { document.getElementById('saAvvPrev').textContent = e.target.value || 'Anteprima dell\'avviso'; });
    document.getElementById('saAvvSalva').addEventListener('click', async () => {
      const testo = this.leggiTre('saAvv'), dal = document.getElementById('saAvvDal').value, al = document.getElementById('saAvvAl').value;
      if (!testo.it) { UI.toast('Scrivi il testo dell\'avviso', 'warning'); return; }
      if (dal && al && al < dal) { UI.toast('La data "al" viene prima di "dal"', 'warning'); return; }
      if (!testo.en || !testo.fr) {
        if (!confirm('Manca la versione in inglese o in francese: chi legge in quella lingua vedrà l\'avviso in italiano.\n\nSalvare lo stesso?')) return;
      }
      await this.conferma(() => this.salva('avviso', { testo, dal: dal || null, al: al || null, attivo: true }), 'Avviso salvato: è sul sito');
    });
    document.getElementById('saAvvSpegni')?.addEventListener('click', async () => {
      const a = Object.assign({}, this.dati.avviso || {});
      a.attivo = a.attivo === false;
      await this.conferma(() => this.salva('avviso', a), a.attivo ? 'Avviso riacceso' : 'Avviso spento: non si vede più sul sito');
    });
  },

  /* ----------------- Chiusure del gestionale → avviso ----------------- */
  // Stessa frase che scrive il sito (js/contenuti.js), qui in italiano per l'anteprima
  fraseChiusura(c, oggi) {
    const giorno = (iso, nome) => new Date(iso + 'T12:00:00').toLocaleDateString('it-IT', nome ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long' });
    const dopo = (iso) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };
    const srv = { lunch: ' a pranzo', dinner: ' a cena' }[c.servizio] || '';
    const g = giorno(c.dal, true);
    if (c.dal === c.al) return c.dal <= oggi ? 'Oggi siamo chiusi' + srv + '.' : g.charAt(0).toUpperCase() + g.slice(1) + ' siamo chiusi' + srv + '.';
    if (c.dal <= oggi) return 'Siamo chiusi' + srv + ' fino al ' + giorno(c.al) + (srv ? '.' : ': riapriamo ' + giorno(dopo(c.al), true) + '.');
    return 'Siamo chiusi' + srv + ' dal ' + giorno(c.dal) + ' al ' + giorno(c.al) + '.';
  },
  htmlChiusure() {
    const auto = this.dati.chiusureAuto || {}, attivo = auto.attivo !== false, giorni = auto.giorni || 21;
    const oggi = Utils.todayISO ? Utils.todayISO() : new Date().toISOString().slice(0, 10);
    const lim = new Date(oggi + 'T12:00:00'); lim.setDate(lim.getDate() + giorni);
    const limIso = lim.toISOString().slice(0, 10);
    const tutte = (SharedTables.getClosures ? SharedTables.getClosures() : [])
      .map(c => ({ dal: c.startDate, al: c.endDate || c.startDate, servizio: c.service || 'all' }))
      .filter(c => c.dal && c.al >= oggi).sort((a, b) => a.dal.localeCompare(b.dal));
    const ora = tutte.filter(c => c.dal <= limIso).slice(0, 2).map(c => this.fraseChiusura(c, oggi)).join(' ');
    const dopo = tutte.find(c => c.dal > limIso);
    const opz = [7, 14, 21, 30].map(n => '<option value="' + n + '"' + (n === giorni ? ' selected' : '') + '>' + n + ' giorni prima</option>').join('');
    return '<div class="sa-auto"><div class="sa-auto-head"><span>🚫 Chiusure decise nel gestionale</span>' +
      '<label class="sa-switch" title="Mostra le chiusure sul sito"><input type="checkbox" id="saAutoOn"' + (attivo ? ' checked' : '') + ' aria-label="Mostra le chiusure sul sito"><i></i></label></div>' +
      (attivo
        ? '<p>Compaiono da sole sul sito, in tre lingue, a partire da <select id="saAutoGiorni" aria-label="Quanti giorni prima">' + opz + '</select>, e spariscono a chiusura finita.</p>' +
          '<p><b>Sul sito adesso:</b> ' + (ora ? '«' + this.esc(ora) + '»' : 'niente, nessuna chiusura nei prossimi ' + giorni + ' giorni.') + '</p>' +
          (dopo ? '<p class="sa-help" style="margin:6px 0 0">Prossima più avanti: ' + this.esc(this.fraseChiusura(dopo, oggi)) + ' Comparirà ' + giorni + ' giorni prima.</p>' : '')
        : '<p>Spento: le chiusure non compaiono sul sito.</p>') +
      '<p class="sa-help" style="margin:6px 0 0">Le chiusure si decidono in Impostazioni → Chiusure. Sul sito vanno solo le date, mai il motivo.</p></div>';
  },
  bindChiusure() {
    const salva = async () => {
      const on = document.getElementById('saAutoOn').checked, sel = document.getElementById('saAutoGiorni');
      const giorni = sel ? Number(sel.value) : ((this.dati.chiusureAuto || {}).giorni || 21);
      await this.conferma(() => this.salva('chiusureAuto', { attivo: on, giorni }), on ? 'Chiusure sul sito: attive' : 'Chiusure sul sito: spente');
    };
    document.getElementById('saAutoOn').addEventListener('change', salva);
    document.getElementById('saAutoGiorni')?.addEventListener('change', salva);
  },

  /* ------------------------------ Orari ------------------------------ */
  htmlOrari() {
    return '<div class="config-section sa-card" id="saOrari"><h3>🕒 Apertura e orari</h3>' +
      '<p class="sa-help">Compaiono nella pagina "Dove siamo", sotto l\'indirizzo. Una riga per ogni informazione. Lasciato vuoto, il riquadro non compare.</p>' +
      this.htmlTre('saOra', this.dati.orari, 4, 'Es.\nTutti i giorni 12:00–14:30 e 19:00–21:30\nChiuso il martedì\nDa novembre a metà dicembre: chiuso per ferie') +
      '<div class="sa-azioni"><button type="button" class="save-btn" id="saOraSalva">Salva orari</button></div></div>';
  },
  bindOrari() {
    this.bindTraduci(document.getElementById('saOrari'));
    document.getElementById('saOraSalva').addEventListener('click', async () => {
      const o = this.leggiTre('saOra');
      if (o.it && (!o.en || !o.fr) && !confirm('Manca la versione in inglese o in francese: in quella lingua si vedranno gli orari in italiano.\n\nSalvare lo stesso?')) return;
      await this.conferma(() => this.salva('orari', o), o.it ? 'Orari salvati: sono sul sito' : 'Orari tolti dal sito');
    });
  },

  /* ------------------------------- Foto ------------------------------- */
  htmlFoto() {
    const tile = (k, titolo) => {
      const s = this.slot(k);
      return '<button type="button" class="sa-tile" data-k="' + k + '">' +
        '<img src="' + this.esc(this.fotoAttuale(k)) + '" alt="" loading="lazy">' +
        '<span class="sa-tile-n">' + this.esc(titolo) + '</span>' +
        (s.url || s.didascalia ? '<span class="sa-tile-mod">cambiata</span>' : '') + '</button>';
    };
    return '<div class="config-section sa-card"><h3>🖼️ Foto d’apertura</h3>' +
      '<p class="sa-help">La foto grande in alto nella prima pagina del sito: è la prima cosa che vede chi arriva. Meglio una foto orizzontale e luminosa.</p>' +
      '<div class="sa-grid sa-grid-1">' + tile('apertura', 'Prima pagina · foto grande') + '</div></div>' +
      '<div class="config-section sa-card"><h3>🍽️ Foto dei piatti</h3>' +
      '<p class="sa-help">Pagina "Ristorante e menu", sezione "Dalla nostra cucina": 9 piatti, ognuno con il suo nome sotto. Tocca un piatto per cambiare foto o nome.</p>' +
      '<div class="sa-grid sa-grid-3">' + this.PIATTI.map((p, i) => tile('piatto-' + (i + 1), (i + 1) + '. ' + this.didascalia('piatto-' + (i + 1), 'it'))).join('') + '</div></div>' +
      '<div class="config-section sa-card"><h3>🏡 Foto del locale</h3>' +
      '<p class="sa-help">Pagina "Ristorante e menu", sezione "Il locale": 6 foto senza scritte. Tocca una foto per cambiarla.</p>' +
      '<div class="sa-grid sa-grid-3">' + this.LOCALE.map((p, i) => tile('locale-' + (i + 1), (i + 1) + '. ' + p.nome)).join('') + '</div></div>';
  },
  bindFoto() {
    document.querySelectorAll('#sitoContent .sa-tile').forEach(t => t.addEventListener('click', () => this.apriFoto(t.dataset.k)));
  },

  // Disegnino della pagina: dove sta la foto che si sta cambiando
  mappa(k) {
    if (k === 'apertura') {
      return '<div class="sa-mappa" aria-hidden="true"><div class="sa-m-top">Lou Tchappé · Prima pagina</div>' +
        '<div class="sa-m-sez on sa-m-hero"><b>Foto grande</b><i class="on">★</i></div>' +
        '<div class="sa-m-blk">La valle di Cogne</div><div class="sa-m-blk">Tre riquadri</div></div>';
    }
    const [tipo, n] = k.split('-'), num = Number(n);
    const piatti = Array.from({ length: 9 }, (_, i) => '<i class="' + (tipo === 'piatto' && i + 1 === num ? 'on' : '') + '">' + (i + 1) + '</i>').join('');
    const locale = this.LOCALE.map((p, i) => '<i class="' + (p.forma || '') + (tipo === 'locale' && i + 1 === num ? ' on' : '') + '">' + (i + 1) + '</i>').join('');
    return '<div class="sa-mappa" aria-hidden="true">' +
      '<div class="sa-m-top">Lou Tchappé · Ristorante e menu</div>' +
      '<div class="sa-m-blk">La nostra storia</div>' +
      '<div class="sa-m-sez' + (tipo === 'locale' ? ' on' : '') + '"><b>Il locale</b><div class="sa-m-loc">' + locale + '</div></div>' +
      '<div class="sa-m-blk">Il menu</div>' +
      '<div class="sa-m-sez' + (tipo === 'piatto' ? ' on' : '') + '"><b>Dalla nostra cucina</b><div class="sa-m-pia">' + piatti + '</div></div>' +
      '</div>';
  },

  apriFoto(k) {
    const piatto = k.startsWith('piatto'), num = k.split('-')[1];
    const s = this.slot(k);
    const apertura = k === 'apertura';
    const titolo = apertura ? 'Foto d’apertura' : piatto ? 'Piatto ' + num + ' · ' + this.didascalia(k, 'it') : 'Foto del locale ' + num;
    const ov = document.createElement('div');
    ov.className = 'sa-ov';
    ov.innerHTML = '<div class="sa-sheet" role="dialog" aria-modal="true" aria-label="' + this.esc(titolo) + '">' +
      '<div class="sa-sheet-head"><h3>' + this.esc(titolo) + '</h3><button type="button" class="sa-x" aria-label="Chiudi">✕</button></div>' +
      (apertura
        ? '<p class="sa-dove">📍 Dove si trova: <b>prima pagina</b>, la foto grande in alto (evidenziata). Nella versione "interattiva" del sito prende il posto della cascata animata.</p>'
        : '<p class="sa-dove">📍 Dove si trova: pagina <b>Ristorante e menu</b> → <b>' + (piatto ? 'Dalla nostra cucina' : 'Il locale') + '</b>, posto ' + num + ' (evidenziato).</p>') +
      '<div class="sa-sheet-body">' + this.mappa(k) +
        '<div class="sa-confronto"><figure><img id="saOra" src="' + this.esc(this.fotoAttuale(k)) + '" alt=""><figcaption>Adesso sul sito</figcaption></figure>' +
        '<figure id="saNuovaFig" hidden><img id="saNuova" alt=""><figcaption>Nuova (non ancora salvata)</figcaption></figure></div></div>' +
      '<input type="file" accept="image/*" id="saFile" hidden>' +
      '<button type="button" class="zone-add-btn" id="saScegli">📷 Scegli una foto nuova</button>' +
      (piatto ? '<label class="sa-lab">Nome del piatto (sotto la foto)</label>' + this.htmlTre('saCap', {
        it: this.didascalia(k, 'it'), en: this.didascalia(k, 'en'), fr: this.didascalia(k, 'fr') }, 1, '') : '') +
      '<div class="sa-azioni"><button type="button" class="save-btn" id="saFotoSalva">Salva sul sito</button>' +
      (s.url || s.didascalia ? '<button type="button" class="zone-add-btn" id="saFotoOrig">Torna alla foto originale</button>' : '') + '</div>' +
      '</div>';
    document.body.appendChild(ov);
    let nuova = null; // { blob, tipo }
    const chiudi = () => ov.remove();
    ov.querySelector('.sa-x').addEventListener('click', chiudi);
    ov.addEventListener('pointerdown', (e) => { if (e.target === ov) chiudi(); });
    if (piatto) this.bindTraduci(ov);
    const file = ov.querySelector('#saFile');
    ov.querySelector('#saScegli').addEventListener('click', () => file.click());
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      try {
        nuova = await this.prepara(f, apertura ? 2200 : 1600);
        ov.querySelector('#saNuova').src = URL.createObjectURL(nuova.blob);
        ov.querySelector('#saNuovaFig').hidden = false;
        ov.querySelector('#saScegli').textContent = '📷 Scegli un\'altra foto';
      } catch (e) { UI.toast('Questa foto non si riesce ad aprire: prova con un\'altra', 'warning'); }
    });
    ov.querySelector('#saFotoSalva').addEventListener('click', async () => {
      const btn = ov.querySelector('#saFotoSalva');
      const foto = Object.assign({}, this.dati.foto || {});
      const voce = Object.assign({}, foto[k] || {});
      if (piatto) {
        const cap = this.leggiTre('saCap');
        if (!cap.it) { UI.toast('Scrivi il nome del piatto', 'warning'); return; }
        const def = this.PIATTI[Number(num) - 1];
        const prima = { it: this.didascalia(k, 'it'), en: this.didascalia(k, 'en'), fr: this.didascalia(k, 'fr') };
        if (cap.it !== prima.it && (!cap.en || !cap.fr || cap.en === prima.en || cap.fr === prima.fr) &&
            !confirm('Hai cambiato il nome in italiano ma inglese o francese sono rimasti quelli di prima.\nTocca "Traduci dall\'italiano" per aggiornarli.\n\nSalvare lo stesso?')) return;
        if (cap.it !== def.it || cap.en !== def.en || cap.fr !== def.fr) voce.didascalia = cap; else delete voce.didascalia;
      }
      if (!nuova && !piatto) { UI.toast('Scegli prima la foto nuova', 'warning'); return; }
      btn.disabled = true; btn.textContent = nuova ? 'Carico la foto…' : 'Salvo…';
      try {
        if (nuova) {
          const nome = k + '-' + Date.now() + (nuova.tipo === 'image/webp' ? '.webp' : '.jpg');
          const res = await fetch(this.STORAGE + 'sito/' + nome, { method: 'POST', headers: { 'Content-Type': nuova.tipo, 'x-upsert': 'false' }, body: nuova.blob });
          if (!res.ok) throw new Error(res.status === 403 || res.status === 401 ? 'permesso' : 'caricamento');
          const vecchia = voce.url;
          voce.url = SUPABASE_URL + '/storage/v1/object/public/sito/' + nome;
          voce.il = new Date().toISOString();
          if (vecchia) this.elimina(vecchia);
        }
        if (voce.url || voce.didascalia) foto[k] = voce; else delete foto[k];
        await this.salva('foto', foto);
        chiudi();
        UI.toast(nuova ? 'Foto salvata: è sul sito' : 'Nome del piatto salvato');
        this.render();
      } catch (e) {
        btn.disabled = false; btn.textContent = 'Salva sul sito';
        UI.toast(e.message === 'permesso' ? 'Solo un amministratore può cambiare il sito' : 'Non salvato: controlla la connessione e riprova', 'warning');
      }
    });
    ov.querySelector('#saFotoOrig')?.addEventListener('click', async () => {
      if (!confirm('Rimettere la foto' + (piatto ? ' e il nome' : '') + ' di prima?')) return;
      const foto = Object.assign({}, this.dati.foto || {});
      const vecchia = foto[k] && foto[k].url;
      delete foto[k];
      try {
        await this.salva('foto', foto);
        if (vecchia) this.elimina(vecchia);
        chiudi(); UI.toast('Rimessa la foto originale'); this.render();
      } catch (e) { UI.toast('Non salvato: controlla la connessione e riprova', 'warning'); }
    });
  },

  // Foto dal telefono: girata come va, lato lungo al massimo 1600 px,
  // compressa (webp, o jpeg dove il browser non sa fare webp)
  async prepara(file, max) {
    const bmp = await (window.createImageBitmap
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
      : null) || await new Promise((ok, ko) => { const im = new Image(); im.onload = () => ok(im); im.onerror = ko; im.src = URL.createObjectURL(file); });
    const w = bmp.width, h = bmp.height, k = Math.min(1, (max || 1600) / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/webp', 0.82));
    if (blob && blob.type === 'image/webp') return { blob, tipo: 'image/webp' };
    const jpg = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
    if (!jpg) throw new Error('foto');
    return { blob: jpg, tipo: 'image/jpeg' };
  },

  // toglie dal contenitore una foto non più usata (se non riesce, pazienza)
  elimina(url) {
    const nome = String(url).split('/public/sito/')[1];
    if (!nome) return;
    fetch(this.STORAGE + 'sito/' + nome, { method: 'DELETE' }).catch(() => {});
  },

  async conferma(azione, ok) {
    UI.showSyncIndicator && UI.showSyncIndicator(true);
    try { await azione(); UI.toast(ok); this.render(); }
    catch (e) { UI.toast(e.message === 'permesso' ? 'Solo un amministratore può cambiare il sito' : 'Non salvato: controlla la connessione e riprova', 'warning'); }
    finally { UI.showSyncIndicator && UI.showSyncIndicator(false); }
  },

  stile() {
    if (document.getElementById('saStile')) return;
    const s = document.createElement('style');
    s.id = 'saStile';
    s.textContent = [
      '#sitoContent{padding:12px 14px 120px;max-width:760px;margin:0 auto}',
      '.sa-note{font-size:13px;color:var(--color-ink-soft);margin:4px 2px 14px}',
      '.sa-help{font-size:12.5px;color:var(--color-ink-soft);margin:0 0 10px}',
      '.sa-stato{font-size:13px;font-weight:600;margin:0 0 10px}',
      '.sa-ta{resize:vertical;min-height:0;font:inherit;line-height:1.4;padding:10px 12px;height:auto}',
      '.sa-lingue{margin:8px 0}.sa-lingue summary{font-size:13px;cursor:pointer;padding:4px 0}',
      '.sa-lab{display:block;font-size:12px;font-weight:600;margin:10px 0 4px;color:var(--color-ink-soft)}',
      '.sa-traduci{margin:6px 0 2px;font:inherit;font-size:13px;padding:8px 12px;border-radius:10px;border:1px solid var(--color-border,#ddd);background:transparent;cursor:pointer}',
      '.sa-fresh{background:#FFF8E1}',
      '.sa-date{display:flex;gap:10px;margin-top:8px}.sa-date label{flex:1;font-size:12px;color:var(--color-ink-soft)}',
      '.sa-anteprima{display:flex;gap:10px;align-items:flex-start;margin:12px 0;padding:12px 14px;border-radius:12px;background:#FFFDF8;border:1px solid rgba(0,0,0,.08);border-left:4px solid #A33A2C;font-size:14px;white-space:pre-line}',
      '.sa-ico{flex:none;display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#A33A2C;color:#fff;font-weight:800;font-size:13px}',
      '.sa-azioni{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.sa-azioni .save-btn{flex:1;min-width:180px}.sa-azioni .zone-add-btn{flex:1;min-width:140px}',
      '.sa-grid{display:grid;gap:8px}.sa-grid-3{grid-template-columns:repeat(3,1fr)}.sa-grid-1{grid-template-columns:1fr}.sa-grid-1 .sa-tile img{aspect-ratio:16/9}',
      '.sa-m-hero i{height:46px}',
      '.sa-auto{border-radius:12px;background:var(--color-surface-2,#f4f2ee);padding:12px 14px;margin:6px 0 4px}',
      '.sa-auto-head{display:flex;align-items:center;gap:10px;font-weight:600;font-size:14px}.sa-auto-head span{flex:1}',
      '.sa-auto p{margin:8px 0 0;font-size:13px}.sa-auto select{font:inherit;font-size:13px;padding:6px 8px;border-radius:8px;border:1px solid var(--color-border,#ddd);background:#fff}',
      '.sa-switch{position:relative;width:46px;height:28px;flex:none}.sa-switch input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}',
      '.sa-switch i{position:absolute;inset:0;border-radius:14px;background:#c9c4bc;transition:background .2s}.sa-switch i::after{content:"";position:absolute;left:3px;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;transition:transform .2s;box-shadow:0 1px 3px rgba(0,0,0,.25)}',
      '.sa-switch input:checked+i{background:#2F6B4F}.sa-switch input:checked+i::after{transform:translateX(18px)}',
      '.sa-tile{position:relative;padding:0;border:1px solid var(--color-border,#ddd);border-radius:12px;overflow:hidden;background:#fff;cursor:pointer;text-align:left;font:inherit}',
      '.sa-tile img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover}',
      '.sa-tile-n{display:block;font-size:12px;font-weight:600;padding:6px 8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.sa-tile-mod{position:absolute;top:6px;left:6px;font-size:10px;font-weight:700;background:#2F6B4F;color:#fff;padding:2px 6px;border-radius:6px}',
      '.sa-ov{position:fixed;inset:0;z-index:300;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center}',
      '.sa-sheet{background:var(--color-bg,#fff);width:min(640px,100%);max-height:92vh;overflow:auto;border-radius:18px 18px 0 0;padding:14px 16px calc(18px + env(safe-area-inset-bottom,0px))}',
      '@media(min-width:700px){.sa-ov{align-items:center}.sa-sheet{border-radius:18px}}',
      '.sa-sheet-head{display:flex;align-items:center;gap:10px}.sa-sheet-head h3{flex:1;margin:0;font-size:17px}',
      '.sa-x{width:36px;height:36px;border:0;border-radius:10px;background:transparent;font-size:18px;cursor:pointer}',
      '.sa-dove{font-size:13px;margin:8px 0 10px}',
      '.sa-sheet-body{display:grid;grid-template-columns:150px 1fr;gap:12px;align-items:start;margin-bottom:12px}',
      '@media(max-width:420px){.sa-sheet-body{grid-template-columns:118px 1fr}}',
      '.sa-mappa{border:2px solid #9aa;border-radius:12px;padding:6px;font-size:9px;line-height:1.2;color:#666;display:grid;gap:4px;background:#fafafa}',
      '.sa-m-top{font-weight:700;text-align:center;padding-bottom:3px;border-bottom:1px solid #ddd}',
      '.sa-m-blk{background:#e9e9e9;border-radius:4px;padding:5px 4px;text-align:center}',
      '.sa-m-sez{border-radius:5px;padding:4px;background:#f0f0f0}.sa-m-sez.on{background:#FFF1D6;outline:2px solid #E0A030}',
      '.sa-m-sez b{display:block;text-align:center;margin-bottom:3px}',
      '.sa-m-pia{display:grid;grid-template-columns:repeat(3,1fr);gap:2px}.sa-m-loc{display:grid;grid-template-columns:repeat(4,1fr);gap:2px}',
      '.sa-mappa i{font-style:normal;display:grid;place-items:center;height:16px;background:#d6d6d6;border-radius:2px;font-weight:600}',
      '.sa-m-loc i.wide{grid-column:span 2}.sa-m-loc i.tall{grid-row:span 2;height:auto}',
      '.sa-mappa i.on{background:#E0A030;color:#fff}',
      '.sa-confronto{display:grid;gap:8px}.sa-confronto figure{margin:0}',
      '.sa-confronto img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:10px;background:#eee}',
      '.sa-confronto figcaption{font-size:12px;color:var(--color-ink-soft);margin-top:3px}',
      '#saNuovaFig img{outline:3px solid #2F6B4F}',
    ].join('\n');
    document.head.appendChild(s);
  },
};
window.SitoAdmin = SitoAdmin;
