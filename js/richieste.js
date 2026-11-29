/**
 * richieste.js — "Richieste dal sito" (novembre 2026)
 *
 * Le richieste di prenotazione mandate dal modulo del sito stanno nella
 * tabella richieste_online (non in "prenotazioni": non occupano tavoli
 * finché qualcuno non le accetta). Riquadro nella Home:
 *  - "Accetta" apre il modulo della nuova prenotazione già compilato; al
 *    salvataggio la richiesta diventa accettata (con l'orario scelto) e il
 *    cliente riceve la notifica, se l'ha permessa;
 *  - "Rifiuta" chiede un messaggio per il cliente;
 *  - per le risposte date nelle ultime 24 ore c'è "Avvisa su WhatsApp", che
 *    apre WhatsApp con il messaggio già scritto (lo invia il personale).
 */
const Richieste = {
  URL: SUPABASE_URL + '/rest/v1/richieste_online',
  FN: SUPABASE_URL + '/functions/v1/richiesta-tavolo',
  _list: [],
  _lastFetch: 0,
  _loading: false,
  pending: null, // richiesta che si sta accettando (modulo prenotazione aperto)

  async load(force) {
    if (!DB.canEdit() || this._loading) return;
    if (!force && Date.now() - this._lastFetch < 20000) { this.render(); return; }
    this._loading = true;
    try {
      const ieri = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const sel = 'id,created_at,nome,telefono,email,giorno,servizio,persone,navetta,note,lingua,stato,ora,risposta,deciso_da,deciso_il,prenotazione_id,token';
      const res = await fetch(this.URL + '?select=' + sel + '&or=(stato.eq.nuova,deciso_il.gte.' + encodeURIComponent(ieri) + ')&order=created_at.asc');
      if (res.ok) { this._list = await res.json(); this._lastFetch = Date.now(); }
    } catch (e) { console.warn('Richieste.load:', e.message); }
    this._loading = false;
    this.render();
  },

  nuove() { return this._list.filter(r => r.stato === 'nuova'); },

  /* -------------------------------- Riquadro -------------------------------- */
  render() {
    const card = document.getElementById('dashWebRequestsCard');
    if (!card) return;
    const nuove = this.nuove();
    const decise = this._list.filter(r => r.stato !== 'nuova').sort((a, b) => (b.deciso_il || '').localeCompare(a.deciso_il || ''));
    if (!DB.canEdit() || (!nuove.length && !decise.length)) { card.classList.add('hidden'); return; }
    card.classList.remove('hidden');
    const esc = (s) => UI.escapeHTML(s == null ? '' : String(s));
    const quando = (r) => UI.dateLabel(r.giorno) + ' · ' + (r.servizio === 'lunch' ? 'Pranzo' : 'Cena');
    let html = '<h3>📩 Richieste dal sito' + (nuove.length ? ' <span class="wr-count">' + nuove.length + '</span>' : '') + '</h3>';
    nuove.forEach(r => {
      html += '<div class="wr-row" data-id="' + r.id + '">' +
        '<div class="wr-main"><strong>' + esc(r.nome) + '</strong> · ' + r.persone + ' pers.' +
          '<div class="wr-meta">' + esc(quando(r)) + (r.navetta ? ' · 🚐 navetta' : '') + '</div>' +
          '<div class="wr-meta"><a href="tel:' + esc(r.telefono.replace(/[^\d+]/g, '')) + '">' + esc(r.telefono) + '</a>' + (r.lingua !== 'it' ? ' · ' + r.lingua.toUpperCase() : '') + '</div>' +
          (r.note ? '<div class="wr-note">' + esc(r.note) + '</div>' : '') +
        '</div>' +
        '<div class="wr-actions">' +
          '<button type="button" class="wr-btn wr-ok" data-act="accetta">Accetta</button>' +
          '<button type="button" class="wr-btn wr-ko" data-act="rifiuta">Rifiuta</button>' +
        '</div>' +
      '</div>';
    });
    if (decise.length) {
      html += '<div class="wr-sub">Risposte date (ultime 24 ore)</div>';
      decise.forEach(r => {
        const ok = r.stato === 'accettata';
        html += '<div class="wr-row wr-done" data-id="' + r.id + '">' +
          '<div class="wr-main"><strong>' + (ok ? '✅ ' : '✖️ ') + esc(r.nome) + '</strong> · ' + r.persone + ' pers.' +
            '<div class="wr-meta">' + esc(quando(r)) + (ok && r.ora ? ' · ' + esc(r.ora) : '') + (r.deciso_da ? ' · ' + esc(r.deciso_da) : '') + '</div>' +
          '</div>' +
          '<div class="wr-actions"><a class="wr-btn wr-wa" target="_blank" rel="noopener" href="' + esc(this.whatsappLink(r)) + '">WhatsApp</a></div>' +
        '</div>';
      });
    }
    card.innerHTML = html;
    card.querySelectorAll('.wr-row [data-act]').forEach(btn => {
      btn.addEventListener('click', () => {
        const r = this._list.find(x => x.id === btn.closest('.wr-row').dataset.id);
        if (!r) return;
        if (btn.dataset.act === 'accetta') this.accept(r); else this.reject(r);
      });
    });
  },

  /* -------------------------------- Accetta -------------------------------- */
  accept(r) {
    const note = ['🌐 Richiesta dal sito', r.navetta ? '🚐 Navetta richiesta' : '', r.note].filter(Boolean).join(' · ');
    UI.openNewForm({
      name: r.nome, phone: r.telefono, people: r.persone, date: r.giorno, service: r.servizio,
      notes: note, webRequest: r, formTitle: 'Richiesta dal sito · ' + r.nome,
    });
  },

  // Chiamata da UI.saveForm dopo che la nuova prenotazione è stata creata
  async afterSaved(bookingId, data) {
    const r = this.pending;
    this.pending = null;
    if (!r) return;
    const ok = await this._decide(r, { stato: 'accettata', ora: data.time || '', prenotazione_id: bookingId, risposta: '' });
    if (ok) UI.toast('Richiesta dal sito accettata' + (ok.inviato ? ' · il cliente è stato avvisato ✓' : ' · avvisalo su WhatsApp dal riquadro'));
  },

  /* -------------------------------- Rifiuta -------------------------------- */
  async reject(r) {
    const msg = prompt('Rifiutare la richiesta di ' + r.nome + ' (' + UI.dateLabel(r.giorno) + ')?\n\nMessaggio per il cliente (puoi modificarlo):',
      'Siamo spiacenti, per quella data siamo al completo. Chiamaci allo 0165 74379 per trovare un altro giorno.');
    if (msg === null) return;
    const ok = await this._decide(r, { stato: 'rifiutata', risposta: msg.trim().slice(0, 400) });
    if (ok) UI.toast('Richiesta rifiutata' + (ok.inviato ? ' · il cliente è stato avvisato ✓' : ' · avvisalo su WhatsApp dal riquadro'));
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
      let esito = { inviato: false };
      try {
        const a = await fetch(this.FN, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ azione: 'avvisa', id: r.id }) });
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

  /* -------------------------------- WhatsApp -------------------------------- */
  whatsappLink(r) {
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
        ok: 'Buongiorno ' + nome + ', confermiamo il tavolo per ' + r.persone + ' persone ' + giorno + (r.ora ? ' alle ' + r.ora : '') + '.' +
          (r.navetta ? ' Per la navetta ci accordiamo sul punto di ritrovo: ci scriva da dove partite.' : '') + ' A presto! Lou Tchappé',
        ko: 'Buongiorno ' + nome + ', grazie per la richiesta. ' + (r.risposta || 'Purtroppo per quella data siamo al completo.') + ' Lou Tchappé',
      },
      en: {
        ok: 'Hello ' + nome + ', your table for ' + r.persone + ' is confirmed for ' + giorno + (r.ora ? ' at ' + r.ora : '') + '.' +
          (r.navetta ? ' For the shuttle, just let us know where to pick you up.' : '') + ' See you soon! Lou Tchappé',
        ko: 'Hello ' + nome + ', thank you for your request. Unfortunately we are fully booked on ' + giorno + '. Please call us on +39 0165 74379 for another day. Lou Tchappé',
      },
      fr: {
        ok: 'Bonjour ' + nome + ', votre table pour ' + r.persone + ' personnes est confirmée ' + giorno + (r.ora ? ' à ' + r.ora : '') + '.' +
          (r.navetta ? ' Pour la navette, dites-nous où venir vous chercher.' : '') + ' À bientôt ! Lou Tchappé',
        ko: 'Bonjour ' + nome + ', merci pour votre demande. Malheureusement nous sommes complets ' + giorno + '. Appelez-nous au +39 0165 74379 pour un autre jour. Lou Tchappé',
      },
    }[r.lingua] || null;
    const testi = T || { ok: '', ko: '' };
    return 'https://wa.me/' + n + '?text=' + encodeURIComponent(r.stato === 'accettata' ? testi.ok : testi.ko);
  },
};
window.Richieste = Richieste;
