/**
 * richieste.js — "Richieste dal sito" (novembre 2026)
 *
 * Le richieste di prenotazione del modulo del sito stanno nella tabella
 * richieste_online (non in "prenotazioni": non occupano tavoli finché
 * qualcuno non le accetta, ma tengono l'orario scelto sul sito).
 * Sezione "Richieste" nella barra in basso, con il numero di quelle a cui
 * rispondere; nella Home un avviso se ce ne sono.
 *  - "Chiama": per accordarsi con il cliente (es. un altro orario);
 *  - "Accetta": apre la nuova prenotazione già compilata con l'orario
 *    chiesto; al salvataggio la richiesta diventa accettata e il cliente
 *    riceve la notifica, se l'ha permessa;
 *  - "Rifiuta": chiede un messaggio per il cliente;
 *  - dopo "Salva" (accetta, con il tavolo assegnato) o "Rifiuta" si apre
 *    da solo WhatsApp con il messaggio già scritto per il cliente;
 *  - "WhatsApp" (nelle risposte date): per rimandare il messaggio.
 */
const Richieste = {
  URL: SUPABASE_URL + '/rest/v1/richieste_online',
  FN: SUPABASE_URL + '/functions/v1/richiesta-tavolo',
  GIORNI_STORICO: 7,
  _list: [],
  _lastFetch: 0,
  _loading: null,
  pending: null, // richiesta che si sta accettando (modulo prenotazione aperto)

  load(force) {
    if (!DB.canEdit()) { this._list = []; this.render(); return Promise.resolve(); }
    if (this._loading) return this._loading;
    if (!force && Date.now() - this._lastFetch < 20000) { this.render(); return Promise.resolve(); }
    const da = new Date(Date.now() - this.GIORNI_STORICO * 24 * 3600 * 1000).toISOString();
    const sel = 'id,created_at,nome,telefono,email,giorno,servizio,persone,seggioloni,allergie,consenso_allergie,navetta,note,lingua,stato,ora,risposta,deciso_da,deciso_il,prenotazione_id';
    this._loading = fetch(this.URL + '?select=' + sel + '&or=(stato.eq.nuova,deciso_il.gte.' + encodeURIComponent(da) + ')&order=created_at.asc')
      .then(res => res.ok ? res.json() : null)
      .then(rows => { if (rows) { this._list = rows; this._lastFetch = Date.now(); } })
      .catch(e => console.warn('Richieste.load:', e.message))
      .then(() => { this._loading = null; this.render(); });
    return this._loading;
  },

  nuove() { return this._list.filter(r => r.stato === 'nuova'); },

  /* ------------------------- Numero, avviso, sezione ------------------------- */
  render() {
    const n = this.nuove().length;
    const badge = document.getElementById('navRichiesteBadge');
    if (badge) { badge.textContent = n > 9 ? '9+' : String(n); badge.classList.toggle('hidden', !n); }

    // Home: solo un avviso, la lista sta nella sezione
    const card = document.getElementById('dashWebRequestsCard');
    if (card) {
      if (!n || !DB.canEdit()) card.classList.add('hidden');
      else {
        card.classList.remove('hidden');
        card.innerHTML = '<button type="button" class="wr-alert" id="wrAlertBtn"><span>📩 <strong>' + n + '</strong> ' +
          (n === 1 ? 'richiesta dal sito da rispondere' : 'richieste dal sito da rispondere') + '</span><span aria-hidden="true">›</span></button>';
        document.getElementById('wrAlertBtn').addEventListener('click', () => UI.showScreen('richieste'));
      }
    }
    if (UI.state && UI.state.currentScreen === 'richieste') this.renderScreen();
  },

  renderScreen() {
    const box = document.getElementById('richiesteList');
    if (!box) return;
    const esc = (s) => UI.escapeHTML(s == null ? '' : String(s));
    const nuove = this.nuove().slice().sort((a, b) => (a.giorno + (a.ora || '')).localeCompare(b.giorno + (b.ora || '')));
    const decise = this._list.filter(r => r.stato !== 'nuova').sort((a, b) => (b.deciso_il || '').localeCompare(a.deciso_il || ''));
    const quando = (r) => {
      const d = UI.dateLabel(r.giorno);
      return d.charAt(0).toUpperCase() + d.slice(1) + ' · ' + (r.servizio === 'lunch' ? 'Pranzo' : 'Cena') + (r.ora ? ' · ' + r.ora : '');
    };
    const tel = (r) => String(r.telefono || '').replace(/[^\d+]/g, '');
    const arrivata = (r) => {
      const min = Math.round((Date.now() - new Date(r.created_at).getTime()) / 60000);
      if (min < 1) return 'adesso';
      if (min < 60) return min + ' min fa';
      if (min < 24 * 60) return Math.round(min / 60) + ' h fa';
      return new Date(r.created_at).toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
    };

    let html = '';
    if (!nuove.length) {
      html += '<div class="wr-empty"><strong>Nessuna richiesta da rispondere</strong><span>Quando un cliente prenota dal sito, la richiesta compare qui e ricevi una notifica.</span></div>';
    } else {
      html += '<h2 class="wr-section">Da rispondere · ' + nuove.length + '</h2>';
      nuove.forEach(r => {
        html += '<article class="wr-card wr-new" data-id="' + r.id + '">' +
          '<div class="wr-head"><strong class="wr-name">' + esc(r.nome) + '</strong><span class="wr-when">arrivata ' + esc(arrivata(r)) + '</span></div>' +
          '<div class="wr-what">' + esc(quando(r)) + ' · <strong>' + r.persone + ' pers.' + (r.seggioloni ? ' + ' + r.seggioloni + ' seggiol' + (r.seggioloni === 1 ? 'one' : 'oni') : '') + '</strong></div>' +
          '<div class="wr-tags">' + (r.navetta ? '<span class="wr-tag">🚐 Navetta</span>' : '') + (r.lingua !== 'it' ? '<span class="wr-tag">' + esc(r.lingua.toUpperCase()) + '</span>' : '') + '</div>' +
          (r.allergie ? '<div class="wr-allergy">⚠️ Allergie: ' + esc(r.allergie) + '</div>' : '') +
          (r.note ? '<div class="wr-note">' + esc(r.note) + '</div>' : '') +
          '<a class="wr-call" href="tel:' + esc(tel(r)) + '">📞 Chiama ' + esc(r.telefono) + '</a>' +
          '<div class="wr-actions">' +
            '<button type="button" class="wr-btn wr-ok" data-act="accetta">Accetta</button>' +
            '<button type="button" class="wr-btn wr-ko" data-act="rifiuta">Rifiuta</button>' +
          '</div>' +
          '<button type="button" class="wr-del" data-act="elimina">🗑 Elimina richiesta</button>' +
        '</article>';
      });
    }
    if (decise.length) {
      html += '<h2 class="wr-section">Risposte date · ultimi ' + this.GIORNI_STORICO + ' giorni</h2>';
      decise.forEach(r => {
        const ok = r.stato === 'accettata';
        html += '<article class="wr-card wr-done" data-id="' + r.id + '">' +
          '<div class="wr-head"><strong class="wr-name">' + (ok ? '✅ ' : '✖️ ') + esc(r.nome) + '</strong>' +
            '<span class="wr-when">' + (ok ? 'Accettata' : 'Rifiutata') + (r.deciso_da ? ' da ' + esc(r.deciso_da) : '') + '</span></div>' +
          '<div class="wr-what">' + esc(quando(r)) + ' · ' + r.persone + ' pers.</div>' +
          (!ok && r.risposta ? '<div class="wr-note">' + esc(r.risposta) + '</div>' : '') +
          '<div class="wr-actions">' +
            '<a class="wr-btn wr-tel" href="tel:' + esc(tel(r)) + '">📞 Chiama</a>' +
            '<a class="wr-btn wr-wa" target="_blank" rel="noopener" href="' + esc(this.whatsappLink(r)) + '">WhatsApp</a>' +
          '</div>' +
          '<button type="button" class="wr-del" data-act="elimina">🗑 Elimina dalla lista</button>' +
        '</article>';
      });
    }
    box.innerHTML = html;
    box.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = this._list.find(x => x.id === btn.closest('.wr-card').dataset.id);
        if (!r) return;
        if (btn.dataset.act === 'accetta') this.accept(r);
        else if (btn.dataset.act === 'rifiuta') this.reject(r);
        else this.remove(r);
      });
    });
  },

  /* -------------------------------- Accetta -------------------------------- */
  accept(r) {
    const note = ['🌐 Richiesta dal sito', r.navetta ? '🚐 Navetta richiesta' : '', r.note].filter(Boolean).join(' · ');
    UI.openNewForm({
      name: r.nome, phone: r.telefono, people: r.persone, date: r.giorno, service: r.servizio, time: r.ora || undefined,
      intolerances: r.allergie || '', highchairs: r.seggioloni || 0,
      // consenso dato dal cliente sul sito: il pop-up non si ripete
      allergyConsent: r.allergie && r.consenso_allergie ? { at: r.consenso_allergie, by: 'Cliente dal sito' } : null,
      notes: note, webRequest: r, formTitle: 'Richiesta dal sito · ' + r.nome,
    });
  },

  // Chiamata da UI.saveForm dopo che la nuova prenotazione è stata creata
  async afterSaved(bookingId, data) {
    const r = this.pending;
    this.pending = null;
    if (!r) return;
    r.zona = this.zonaDi(data.tablesAssigned); // per dire nel messaggio dove sta il tavolo
    const ok = await this._decide(r, { stato: 'accettata', ora: data.time || r.ora || '', prenotazione_id: bookingId, risposta: '' });
    if (ok) UI.toast('Richiesta dal sito accettata · invia il messaggio su WhatsApp');
  },

  /* -------------------------------- Rifiuta -------------------------------- */
  async reject(r) {
    const msg = prompt('Rifiutare la richiesta di ' + r.nome + ' (' + UI.dateLabel(r.giorno) + (r.ora ? ' ' + r.ora : '') + ')?\n\nMessaggio per il cliente (puoi modificarlo):',
      'Siamo spiacenti, per quella data siamo al completo. Chiamaci allo 0165 74379 per trovare un altro giorno.');
    if (msg === null) return;
    const ok = await this._decide(r, { stato: 'rifiutata', risposta: msg.trim().slice(0, 400) });
    if (ok) UI.toast('Richiesta rifiutata · invia il messaggio su WhatsApp');
  },

  async _decide(r, patch) {
    UI.showSyncIndicator && UI.showSyncIndicator(true);
    try {
      const body = Object.assign({ deciso_da: DB.getOperator ? (DB.getOperator() || '') : '', deciso_il: new Date().toISOString() }, patch);
      const res = await fetch(this.URL + '?id=eq.' + r.id + '&stato=eq.nuova', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(body),
      });
      const rows = res.ok ? await res.json() : null;
      if (!rows || !rows.length) {
        UI.toast('Questa richiesta era già stata gestita da qualcun altro', 'warning');
        await this.load(true);
        return null;
      }
      // Decisione salvata: si apre subito WhatsApp con il messaggio già
      // scritto (prima delle altre attese, finché il telefono considera
      // ancora valido il tocco su "Salva" / "Rifiuta")
      this.openWhatsApp(Object.assign({}, r, body, rows[0]));
      let esito = { inviato: false };
      try {
        const a = await fetch(this.FN, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ azione: 'avvisa', id: r.id }) });
        if (a.ok) esito = await a.json();
      } catch (e) { /* la notifica è un di più: la decisione è salvata */ }
      await this.load(true);
      return esito;
    } catch (e) {
      UI.toast('Non salvato: controlla la connessione e riprova', 'warning');
      return null;
    } finally {
      UI.showSyncIndicator && UI.showSyncIndicator(false);
    }
  },

  /* -------------------------------- Elimina -------------------------------- */
  // Toglie la richiesta dalla lista (e dal database). Una prenotazione già
  // creata con "Accetta" resta: si elimina solo la richiesta.
  async remove(r) {
    const domanda = r.stato === 'nuova'
      ? 'Eliminare la richiesta di ' + r.nome + ' senza rispondere?\n\nIl cliente non riceverà nessuna risposta: se serve, chiamalo o scrivigli prima.'
      : 'Togliere dalla lista la richiesta di ' + r.nome + '?' + (r.stato === 'accettata' ? '\n\nLa prenotazione creata resta com\'è.' : '');
    if (!confirm(domanda)) return;
    UI.showSyncIndicator && UI.showSyncIndicator(true);
    try {
      const res = await fetch(this.URL + '?id=eq.' + r.id, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      this._list = this._list.filter(x => x.id !== r.id);
      this.render();
      UI.toast('Richiesta eliminata');
    } catch (e) {
      UI.toast('Non eliminata: controlla la connessione e riprova', 'warning');
    } finally {
      UI.showSyncIndicator && UI.showSyncIndicator(false);
    }
  },

  /* -------------------------------- WhatsApp -------------------------------- */
  // Apre WhatsApp con il messaggio per il cliente. Se il browser blocca la
  // nuova finestra: sul telefono si va direttamente a WhatsApp, sul computer
  // un avviso ricorda il tasto "WhatsApp" nella lista delle richieste.
  openWhatsApp(r) {
    const link = this.whatsappLink(r);
    let w = null;
    try { w = window.open(link, '_blank'); } catch (e) { w = null; }
    if (w) { try { w.opener = null; } catch (e) { /* va bene lo stesso */ } return; }
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) { window.location.href = link; return; }
    setTimeout(() => UI.toast('Il browser ha bloccato WhatsApp: usa il tasto "WhatsApp" in Richieste', 'warning'), 1200);
  },

  // Sala del tavolo assegnato: 'interno', 'giardino' o 'gazebo' (dal nome
  // della sala in piantina; se il nome non dice nulla, conta l'ordine:
  // prima sala interno, seconda giardino, terza gazebo). '' se non si sa.
  zonaDi(tavoli) {
    const primo = String(tavoli || '').split(',')[0].trim();
    if (!primo || typeof SharedTables === 'undefined') return '';
    const zone = SharedTables.getZones();
    const zona = zone.find(z => (SharedTables.getTablesForZone(z) || []).map(String).includes(primo));
    if (!zona) return '';
    const n = zona.toLowerCase();
    if (n.includes('gazebo')) return 'gazebo';
    if (n.includes('giardino') || n.includes('ester') || n.includes('dehor')) return 'giardino';
    if (n.includes('intern') || n.includes('sala')) return 'interno';
    return ['interno', 'giardino', 'gazebo'][zone.indexOf(zona)] || '';
  },

  whatsappLink(r) {
    // per il tasto "WhatsApp" delle risposte date: la sala si ricava dalla prenotazione creata
    if (r.zona === undefined && r.prenotazione_id && typeof Bookings !== 'undefined' && Bookings.getById) {
      const b = Bookings.getById(r.prenotazione_id);
      r = Object.assign({}, r, { zona: b ? this.zonaDi(b.tablesAssigned) : '' });
    }
    const DOVE = {
      it: { interno: ' Il tavolo è all\'interno.', giardino: ' Il tavolo è all\'esterno, in giardino.', gazebo: ' Il tavolo è all\'esterno, nel gazebo riparato.' },
      en: { interno: ' Your table is indoors.', giardino: ' Your table is outdoors, in the garden.', gazebo: ' Your table is outdoors, in our sheltered gazebo.' },
      fr: { interno: ' Votre table est à l\'intérieur.', giardino: ' Votre table est à l\'extérieur, dans le jardin.', gazebo: ' Votre table est à l\'extérieur, sous notre gazebo abrité.' },
    };
    const dove = ((DOVE[r.lingua] || DOVE.it)[r.zona]) || '';
    // come arrivare e dove lasciare l'auto (solo nel messaggio di conferma)
    const MAPPA = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Ristorante Lou Tchappé, Lillaz, Cogne');
    const ARRIVO = {
      it: '\n\n📍 Ci trovate in Frazione Lillaz 126, Cogne: ' + MAPPA +
        '\n🅿️ Il parcheggio riservato ai clienti ha pochi posti: se è al completo, poco distante c\'è un parcheggio pubblico.\n\n',
      en: '\n\n📍 You will find us at Frazione Lillaz 126, Cogne: ' + MAPPA +
        '\n🅿️ Our guest car park has only a few spaces: if it is full, there is a public car park a short distance away.\n\n',
      fr: '\n\n📍 Vous nous trouverez à Frazione Lillaz 126, Cogne : ' + MAPPA +
        '\n🅿️ Notre parking clients a peu de places : s\'il est complet, un parking public se trouve à peu de distance.\n\n',
    };
    let n = String(r.telefono || '').replace(/[^\d+]/g, '');
    if (n.startsWith('+')) n = n.slice(1);
    else if (n.startsWith('00')) n = n.slice(2);
    else if (/^3\d{8,9}$/.test(n)) n = '39' + n; // cellulare italiano senza prefisso
    const d = new Date(r.giorno + 'T12:00:00');
    const L = { it: 'it-IT', en: 'en-GB', fr: 'fr-FR' }[r.lingua] || 'it-IT';
    const giorno = d.toLocaleDateString(L, { weekday: 'long', day: 'numeric', month: 'long' });
    const nome = (r.nome || '').split(' ')[0];
    const T = {
      it: {
        ok: 'Buongiorno ' + nome + ', confermiamo il tavolo per ' + r.persone + ' persone ' + giorno + (r.ora ? ' alle ' + r.ora : '') + '.' + dove +
          (r.navetta ? ' Per la navetta ci accordiamo sul punto di ritrovo: ci scriva da dove partite.' : '') + ARRIVO.it + 'A presto! Lou Tchappé',
        ko: 'Buongiorno ' + nome + ', grazie per la richiesta. ' + (r.risposta || 'Purtroppo per quella data siamo al completo.') + ' Lou Tchappé',
      },
      en: {
        ok: 'Hello ' + nome + ', your table for ' + r.persone + ' is confirmed for ' + giorno + (r.ora ? ' at ' + r.ora : '') + '.' + dove +
          (r.navetta ? ' For the shuttle, just let us know where to pick you up.' : '') + ARRIVO.en + 'See you soon! Lou Tchappé',
        ko: 'Hello ' + nome + ', thank you for your request. Unfortunately we are fully booked on ' + giorno + '. Please call us on +39 0165 74379 for another day. Lou Tchappé',
      },
      fr: {
        ok: 'Bonjour ' + nome + ', votre table pour ' + r.persone + ' personnes est confirmée ' + giorno + (r.ora ? ' à ' + r.ora : '') + '.' + dove +
          (r.navetta ? ' Pour la navette, dites-nous où venir vous chercher.' : '') + ARRIVO.fr + 'À bientôt ! Lou Tchappé',
        ko: 'Bonjour ' + nome + ', merci pour votre demande. Malheureusement nous sommes complets ' + giorno + '. Appelez-nous au +39 0165 74379 pour un autre jour. Lou Tchappé',
      },
    }[r.lingua] || { ok: '', ko: '' };
    return 'https://wa.me/' + n + '?text=' + encodeURIComponent(r.stato === 'accettata' ? T.ok : T.ko);
  },
};
window.Richieste = Richieste;

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('richiesteRefreshBtn')?.addEventListener('click', () => Richieste.load(true));
});
