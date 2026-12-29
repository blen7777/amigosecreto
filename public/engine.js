/* Motor del juego. No sabe nada de red ni de pantalla: lo usan el servidor (Node) y la demo (navegador). */
(function (out) {
  const QUESTION_MS = 20000, DRAW_MS = 6500, MAX_ROUNDS = 8, MAX_PLAYERS = 60, AVATARS = 12, CLAIM_MS = 30 * 60000, MAX_NOTES = 20;
  const REACTIONS = ['🎉', '😂', '😱', '👏', '❤️']; // mismo orden que en app.js
  const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

  const DAY = 864e5, MAX_LINK = 1500;
  const dateOf = v => { const t = /^\d{4}-\d\d-\d\d$/.test(v) ? Date.parse(v) : NaN; return t && new Date(t).toISOString().slice(0, 10) === v ? v : ''; };
  const details = o => ({ budget: clean(o.budget, 30), date: dateOf(o.date), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(o.time) ? o.time : '', place: clean(o.place, 60) });
  /* La sala dura 90 días, o hasta una semana después de la entrega si es más tarde (máximo 400 días). */
  const expires = d => d.createdAt + Math.max(90 * DAY, Math.min(400 * DAY, (Date.parse(d.date) || 0) + 7 * DAY - d.createdAt));

  /* Saca una dirección web segura de lo que alguien pegó. Las tiendas suelen copiar «Mira esto https://…». Solo http y https. */
  function linkOf(v) {
    const s = String(v ?? '').trim(), found = s.match(/https?:\/\/\S+/i);
    if (!s || s.length > MAX_LINK || (!found && /\s/.test(s))) return '';
    try {
      const u = new URL(found ? found[0] : 'https://' + s);
      return /^https?:$/.test(u.protocol) && /[^.]\.[^.]/.test(u.hostname) && !u.username && !u.password && u.href.length <= 2 * MAX_LINK ? u.href : '';
    } catch { return ''; }
  }

  function shuffle(list, rand) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = rand(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* Devuelve {quienRegala: quienRecibe} o null si las restricciones lo hacen imposible.
     1) Baraja y descarta: todos los sorteos válidos tienen la misma probabilidad.
     2) Si hay tantas restricciones que casi nada sirve, usa emparejamiento bipartito (Kuhn),
        que encuentra una solución siempre que exista. */
  function pair(ids, excl, rand) {
    const banned = new Set(excl.flatMap(([a, b]) => [a + '|' + b, b + '|' + a]));
    const ok = (a, b) => a !== b && !banned.has(a + '|' + b);
    for (let t = 0; t < 2000; t++) {
      const to = shuffle(ids, rand);
      if (ids.every((id, i) => ok(id, to[i]))) return Object.fromEntries(ids.map((id, i) => [id, to[i]]));
    }
    const giverOf = {};
    const assign = (g, seen) => {
      for (const r of shuffle(ids, rand)) {
        if (!ok(g, r) || seen.has(r)) continue;
        seen.add(r);
        if (!giverOf[r] || assign(giverOf[r], seen)) { giverOf[r] = g; return true; }
      }
      return false;
    };
    for (const g of shuffle(ids, rand)) if (!assign(g, new Set())) return null;
    return Object.fromEntries(Object.entries(giverOf).map(([r, g]) => [g, r]));
  }

  class Room {
    /* hooks: rand(n) entero 0..n-1 · id() texto único · changed(guardar = true) avisa que hay que reenviar el estado
       · react({e, name}) opcional: una reacción para la pantalla del anfitrión */
    constructor(data, hooks) {
      this.h = hooks;
      this.d = data;
      this.online = new Set();
      this.stage = false; // ¿está abierta la pantalla del anfitrión?
      this.reacted = new Map();
      this.claims = []; // solicitudes para volver a entrar; solo en memoria
      // Tras reiniciar el servidor no quedan temporizadores: se cierra lo que estaba corriendo.
      if (data.phase === 'question') this.closeQuestion();
      if (data.phase === 'drawing') data.phase = 'drawn';
    }

    static create(o, pin, hooks) {
      return new Room({
        pin, hostToken: hooks.id(), createdAt: Date.now(), phase: 'lobby',
        name: clean(o.name, 40) || 'Amigo secreto', ...details(o),
        players: [], excl: [], quiz: null, order: [], step: 0,
      }, hooks);
    }

    player(id) { return this.d.players.find(p => p.id === id); }
    byToken(t) { return this.d.players.find(p => p.token === t); }
    has(t) { return t === this.d.hostToken || !!this.byToken(t); }
    later(fn, ms) { clearTimeout(this.timer); this.timer = setTimeout(() => { fn(); this.h.changed(); }, ms); }

    join(o) {
      const d = this.d, name = clean(o.name, 18);
      const known = !!this.named(name);
      if (['drawing', 'drawn', 'finale'].includes(d.phase)) return { known, error: known ? 'Ese nombre ya está en la sala.' : 'El sorteo ya se hizo. Pide al anfitrión que reabra la sala.' };
      if (!name) return { error: 'Escribe tu nombre.' };
      if (d.closed) return { known, error: known ? 'Ese nombre ya está en la sala.' : 'El anfitrión cerró la entrada. Pídele que la abra.' };
      if (d.players.length >= MAX_PLAYERS) return { error: `La sala está llena (${MAX_PLAYERS} personas).` };
      if (known) return { known, error: 'Ese nombre ya está en la sala. Si no eres tú, agrega tu apellido.' };
      const p = { id: this.h.id().slice(0, 8), token: this.h.id(), name, avatar: Math.abs(o.avatar | 0) % AVATARS, fact: '', wishes: [], score: 0, opened: false, to: null };
      d.players.push(p);
      this.h.changed();
      return { token: p.token };
    }

    named(name) { return this.d.players.find(p => p.name.toLowerCase() === name.toLowerCase()); }

    /* Volver a entrar desde otro celular. La clave nueva solo la conoce quien la pide; el anfitrión aprueba sin verla.
       El código corto se compara en persona para no aprobar a otro. */
    recover(o) {
      const p = this.named(clean(o.name, 18));
      if (!p) return { error: 'No hay nadie con ese nombre en la sala. Escríbelo igual que la primera vez.' };
      this.claims = this.liveClaims();
      if (this.claims.length >= 10 || this.claims.filter(c => c.player === p.id).length >= 3) return { error: 'Ya hay solicitudes pendientes. Pide al anfitrión que las revise.' };
      let code; do code = 10 + this.h.rand(90); while (this.claims.some(c => c.code === code));
      const c = { id: this.h.id().slice(0, 8), token: this.h.id(), player: p.id, code, at: Date.now() };
      this.claims.push(c);
      this.h.changed();
      return { token: c.token, code };
    }
    liveClaims() { return this.claims.filter(c => Date.now() - c.at < CLAIM_MS && this.player(c.player)); }
    claimState(token) { return this.byToken(token) ? 'ok' : this.liveClaims().some(c => c.token === token) ? 'wait' : 'no'; }

    act(token, type, x = {}) {
      const isHost = token === this.d.hostToken, me = this.byToken(token);
      const fn = isHost ? this.hostActs[type] : me && this.playerActs[type];
      if (!fn) return { error: 'Acción no permitida.' };
      const r = fn.call(this, x, me); // un texto es un error; un objeto, datos para quien pidió la acción
      if (typeof r === 'string') return { error: r };
      if (type !== 'react') this.h.changed(); // las reacciones no cambian el estado ni se guardan
      return { ok: true, ...r };
    }

    get playerActs() {
      return {
        profile(x, me) {
          me.fact = clean(x.fact, 120);
          const list = v => (Array.isArray(v) ? v : []).slice(0, 3), links = list(x.links), bad = [];
          const all = [0, 1, 2].map(i => {
            const url = linkOf(links[i]);
            if (!url && clean(links[i], 1)) bad.push(i + 1);
            return { url, text: clean(list(x.wishes)[i], 60) || (url && new URL(url).hostname.replace(/^www\./, '').slice(0, 60)) };
          }).filter(w => w.text);
          me.wishes = all.map(w => w.text); me.links = all.map(w => w.url); // misma posición en las dos listas
          return { bad };
        },
        answer(x, me) {
          const q = this.d.quiz;
          if (this.d.phase !== 'question') return 'Se acabó el tiempo.';
          const r = q.rounds[q.i];
          if (r.author === me.id || q.answers[me.id] || !r.options.includes(x.id)) return 'Respuesta no válida.';
          q.answers[me.id] = { id: x.id, left: Math.max(0, q.endsAt - Date.now()) };
          this.maybeClose();
        },
        open(x, me) {
          if (!['drawn', 'finale'].includes(this.d.phase)) return 'Todavía no hay sorteo.';
          me.opened = true;
        },
        got(x, me) {
          if (this.d.phase !== 'drawn' || !me.opened) return 'Primero abre tu regalo.';
          me.got = !!x.on;
        },
        /* Apuesta: ¿quién me regala? No se responde si es correcta hasta la revelación. */
        guess(x, me) {
          if (this.d.phase !== 'drawn') return 'Las apuestas se cierran al empezar la revelación.';
          if (!me.opened) return 'Primero abre tu regalo.';
          if (x.id === me.id || !this.player(x.id)) return 'Elige a otra persona de la sala.';
          me.guess = x.id;
        },
        react(x, me) {
          if (!Number.isInteger(x.e) || !REACTIONS[x.e]) return 'Reacción no válida.';
          const now = Date.now();
          if (now - (this.reacted.get(me.id) || 0) < 300) return;
          this.reacted.set(me.id, now);
          if (this.h.react) this.h.react({ e: x.e, name: me.name });
        },
        /* Mensajes entre quien regala (anónimo) y quien recibe. Se guardan en quien regala: thread = [{ g: ¿lo escribió quien regala?, text }] */
        note(x, me) {
          if (this.d.phase !== 'drawn') return 'Los mensajes solo funcionan entre el sorteo y la revelación.';
          if (!me.opened) return 'Primero abre tu regalo.';
          const g = x.side !== 'in', giver = g ? me : this.giverOf(me), text = clean(x.text, 200);
          if (!text) return 'Escribe algo primero.';
          if (g && this.player(me.to).muted) return 'Esa persona prefiere no recibir más pistas.';
          giver.thread = giver.thread || [];
          if (!g && !giver.thread.length) return 'Espera a que te escriban primero.';
          if (giver.thread.filter(m => m.g === g).length >= MAX_NOTES) return `Llegaste al máximo de ${MAX_NOTES} mensajes.`;
          giver.thread.push({ g, text });
        },
        seen(x, me) {
          if (this.d.phase !== 'drawn' || !me.opened) return;
          if (x.side === 'in') me.seenIn = this.notes(me, 'in').filter(m => !m.mine).length;
          else me.seenOut = this.notes(me, 'out').filter(m => !m.mine).length;
        },
        mute(x, me) { me.muted = !me.muted; },
      };
    }

    giverOf(me) { return this.d.players.find(p => p.to === me.id); }
    notes(me, side) { const g = side !== 'in'; return ((g ? me : this.giverOf(me)).thread || []).map(m => ({ mine: m.g === g, text: m.text })); }

    get hostActs() {
      const lobby = d => d.phase !== 'lobby' && 'Eso solo se puede en la sala de espera.';
      return {
        kick(x) {
          const d = this.d; if (lobby(d)) return lobby(d);
          d.players = d.players.filter(p => p.id !== x.id);
          d.excl = d.excl.filter(e => !e.includes(x.id));
        },
        lock(x) { this.d.closed = !!x.on; }, // con la entrada cerrada nadie nuevo entra, aunque adivine el PIN
        exclude(x) {
          const d = this.d; if (lobby(d)) return lobby(d);
          if (x.a === x.b || !this.player(x.a) || !this.player(x.b)) return 'Elige dos personas distintas.';
          if (d.excl.some(e => e.includes(x.a) && e.includes(x.b))) return 'Esa restricción ya existe.';
          d.excl.push([x.a, x.b]);
        },
        include(x) {
          const d = this.d; if (lobby(d)) return lobby(d);
          d.excl = d.excl.filter(e => !(e.includes(x.a) && e.includes(x.b)));
        },
        quiz() {
          const d = this.d; if (lobby(d)) return lobby(d);
          const authors = d.players.filter(p => p.fact);
          if (d.players.length < 3 || !authors.length) return 'Hacen falta 3 personas y al menos un dato curioso.';
          d.players.forEach(p => { p.score = 0; });
          const rounds = shuffle(authors, this.h.rand).slice(0, MAX_ROUNDS).map(p => {
            const others = shuffle(d.players.filter(o => o !== p), this.h.rand).slice(0, 3);
            return { author: p.id, text: p.fact, options: shuffle([p, ...others], this.h.rand).map(o => o.id) };
          });
          d.quiz = { rounds, i: -1, answers: {} };
          this.nextRound();
        },
        grant(x) {
          const c = this.liveClaims().find(o => o.id === x.id);
          if (!c) return 'Esa solicitud ya venció. Que la pida de nuevo.';
          this.player(c.player).token = c.token; // el celular anterior queda fuera
          this.claims = this.claims.filter(o => o.player !== c.player);
        },
        info(x) {
          const o = details(x);
          if (x.date && !o.date) return 'Esa fecha no es válida.';
          if (o.date && Date.parse(o.date) > Date.now() + 366 * DAY) return 'La entrega debe ser dentro de un año.';
          Object.assign(this.d, o);
        },
        deny(x) { this.claims = this.claims.filter(o => o.id !== x.id); },
        /* from: pantalla que veía el anfitrión al pulsar. Si ya cambió (reloj vencido, doble clic), no se avanza otra vez. */
        next(x) {
          const d = this.d;
          if (x.from && d.quiz && x.from !== d.phase + (d.quiz.i + 1)) return;
          if (d.phase === 'question') this.closeQuestion();
          else if (d.phase === 'answer') this.nextRound();
          else return 'No hay ronda en curso.';
        },
        draw() {
          const d = this.d;
          if (!['lobby', 'podium'].includes(d.phase)) return 'El sorteo ya se hizo.';
          if (d.players.length < 3) return 'Hacen falta al menos 3 personas.';
          const to = pair(d.players.map(p => p.id), d.excl, this.h.rand);
          if (!to) return 'Con esas restricciones no hay sorteo posible. Quita alguna.';
          d.players.forEach(p => { p.to = to[p.id]; p.opened = false; this.clearNotes(p); });
          d.phase = 'drawing';
          this.later(() => { d.phase = 'drawn'; }, DRAW_MS);
        },
        finale() {
          const d = this.d;
          if (d.phase !== 'drawn') return 'Primero haz el sorteo.';
          d.order = []; d.step = 0;
          for (const s of shuffle(d.players, this.h.rand)) // sigue la cadena: quien recibe es el siguiente en regalar
            for (let p = s; !d.order.includes(p.id); p = this.player(p.to)) d.order.push(p.id);
          d.phase = 'finale';
        },
        reveal(x) {
          const d = this.d;
          if (x.from && d.phase === 'finale' && x.from !== 'paso' + d.step) return;
          if (d.phase !== 'finale' || d.step >= d.order.length * 2) return 'Ya se revelaron todos.';
          d.step++; // impar: se muestra quién recibe; par: pasa a la siguiente persona
        },
        reopen() {
          const d = this.d;
          if (!['podium', 'drawn', 'finale'].includes(d.phase)) return 'Ahora no se puede.';
          d.players.forEach(p => { p.to = null; p.opened = false; this.clearNotes(p); });
          Object.assign(d, { phase: 'lobby', quiz: null, order: [], step: 0 });
        },
      };
    }

    nextRound() {
      const d = this.d, q = d.quiz;
      q.i++; q.answers = {};
      if (q.i >= q.rounds.length) { d.phase = 'podium'; return; }
      d.phase = 'question';
      q.endsAt = Date.now() + QUESTION_MS;
      this.later(() => this.closeQuestion(), QUESTION_MS);
    }

    voters() { const q = this.d.quiz; return this.d.players.filter(p => p.id !== q.rounds[q.i].author && this.online.has(p.id)); }
    maybeClose() {
      if (this.d.phase !== 'question') return;
      const v = this.voters();
      if (v.length && v.every(p => this.d.quiz.answers[p.id])) this.closeQuestion();
    }

    closeQuestion() {
      clearTimeout(this.timer);
      const d = this.d, q = d.quiz, author = q.rounds[q.i].author;
      let fooled = 0;
      for (const [id, a] of Object.entries(q.answers)) {
        const p = this.player(id);
        a.pts = a.id === author ? 500 + Math.round(500 * Math.min(1, a.left / QUESTION_MS)) : 0;
        if (!a.pts) fooled++;
        if (p) p.score += a.pts;
      }
      q.fooledPts = fooled * 150; // quien escribió el dato gana por despistar
      if (this.player(author)) this.player(author).score += q.fooledPts;
      d.phase = 'answer';
    }

    clearNotes(p) { p.thread = []; p.seenIn = p.seenOut = 0; p.muted = p.got = false; p.guess = null; }
    setStage(on) { this.stage = on; this.h.changed(false); }
    setOnline(id, on) {
      const was = this.d.phase;
      on ? this.online.add(id) : this.online.delete(id);
      if (!on) this.maybeClose();
      this.h.changed(this.d.phase !== was); // quién está conectado no se guarda
    }

    /* Lo que puede ver cada quien. La pareja de alguien solo viaja a esa persona, y solo después de abrir su regalo.
       El anfitrión nunca la recibe. */
    view(token) {
      const d = this.d, host = token === d.hostToken, me = this.byToken(token);
      if (!host && !me) return null;
      const face = id => { const p = this.player(id); return p && { id: p.id, name: p.name, avatar: p.avatar }; };
      const bet = p => (p.guess && face(p.guess)) || null;
      const ranked = [...d.players].sort((a, b) => b.score - a.score);
      const v = { role: host ? 'host' : 'player', phase: d.phase, pin: d.pin, name: d.name, budget: d.budget, date: d.date, time: d.time || '', place: d.place || '', count: d.players.length };

      if (d.phase === 'question' || d.phase === 'answer') {
        const q = d.quiz, r = q.rounds[q.i], done = d.phase === 'answer', mine = me && q.answers[me.id];
        v.quiz = { n: q.i + 1, total: q.rounds.length, text: r.text, options: r.options.map(face).filter(Boolean), left: Math.max(0, q.endsAt - Date.now()), answered: Object.keys(q.answers).length, voters: this.voters().length };
        if (me) Object.assign(v.quiz, { mine: r.author === me.id, picked: mine ? mine.id : null });
        if (done) {
          v.quiz.author = r.author;
          v.quiz.counts = r.options.map(id => Object.values(q.answers).filter(a => a.id === id).length);
          if (me) v.quiz.pts = r.author === me.id ? q.fooledPts : mine ? mine.pts : 0;
        }
      }
      if (d.phase === 'answer' || d.phase === 'podium') v.top = ranked.slice(0, 5).map(p => ({ ...face(p.id), score: p.score }));
      if (d.phase === 'finale') {
        const shown = Math.ceil(d.step / 2);
        v.finale = { step: d.step, total: d.order.length, pairs: d.order.slice(0, shown).map(id => { const r = this.player(this.player(id).to); return [face(id), face(r.id), bet(r)]; }) }; // [quien regala, quien recibe, a quién apostó quien recibe]
        if (d.step % 2 === 0 && shown < d.order.length) v.finale.now = face(d.order[shown]);
      }
      if (host) {
        v.closed = !!d.closed;
        v.players = d.players.map(p => ({ ...face(p.id), ready: !!p.fact, opened: p.opened, online: this.online.has(p.id) }));
        if (d.phase === 'drawn') { v.got = d.players.filter(p => p.got).length; v.bets = d.players.filter(p => p.guess).length; } // solo totales: nunca quién
        v.claims = this.liveClaims().map(c => ({ ...face(c.player), id: c.id, code: c.code }));
        v.excl = d.excl.map(e => e.map(face));
        if (d.phase === 'lobby') v.possible = d.players.length < 3 || !!pair(d.players.map(p => p.id), d.excl, this.h.rand);
      } else {
        v.stage = this.stage;
        v.me = { id: me.id, name: me.name, avatar: me.avatar, fact: me.fact, wishes: me.wishes, links: me.links || [], got: !!me.got, guess: bet(me), score: me.score, rank: ranked.indexOf(me) + 1, opened: me.opened };
        if (me.opened && me.to) { const f = this.player(me.to); v.friend = { ...face(f.id), wishes: f.wishes, links: f.links || [] }; }
        if (d.phase === 'drawn' && me.opened) {
          v.others = d.players.filter(p => p !== me).map(p => face(p.id));
          const chat = (side, seen) => { const list = this.notes(me, side); return { list, unread: list.filter(m => !m.mine).length - (seen || 0) }; };
          v.notesOut = { ...chat('out', me.seenOut), closed: !!this.player(me.to).muted };
          v.notesIn = { ...chat('in', me.seenIn), closed: !!me.muted }; // nunca dice quién escribe
        }
      }
      return v;
    }
  }

  Object.assign(out, { Room, pair, expires, linkOf, AVATARS, REACTIONS });
})(typeof module !== 'undefined' ? module.exports : (window.AmigoSecreto = {}));
