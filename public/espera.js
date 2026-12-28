/* Juego para la sala de espera: un ahorcado con globos. Vive solo en el celular; el servidor no se entera. */
(function (out) {
  const LIVES = 6;
  const WORDS = [['PUPUSA', 'Redonda, rellena y nunca te comes solo una'], ['AGUINALDO', 'Llega en diciembre y se va el mismo día'], ['CALCETINES', 'El regalo de quien se acordó anoche'],
    ['PIÑATA', 'Le pegan en su propia fiesta'], ['TAMALES', 'Vienen envueltos y no son regalo'], ['VILLANCICO', 'Lo cantas en diciembre y en marzo sigue en tu cabeza'],
    ['PONCHE', 'La culpa de los bailes de la oficina'], ['RENO', 'Trabaja una noche al año y es famoso'], ['KARAOKE', 'Donde todos descubren que no cantas'],
    ['VELA AROMÁTICA', 'Huele a que no sabían qué regalarte'], ['RECALENTADO', 'Sabe mejor al día siguiente'], ['CHIMENEA', 'Puerta de entrada para señores de rojo'],
    ['TRINEO', 'Transporte sin placas ni semáforos'], ['MOÑO', 'Hace que cualquier caja parezca cara'], ['GALLETAS', 'Eran para Santa, pero desaparecieron antes'],
    ['ENVOLTORIO', 'Dura una hora en hacerse y tres segundos en romperse'], ['PRESUPUESTO', 'Eso que todos juran que respetaron'], ['ABRAZO', 'Regalo gratis y sin ticket de cambio'],
    ['COHETES', 'El terror de los perros en Navidad'], ['TAZA', 'Ya tienes nueve y te van a dar otra'], ['SIESTA', 'Lo que sigue después de la cena'], ['ÁRBOL', 'Vive en la sala un mes y lo visten de luces']];
  const HIT = ['¡Eso!', '¡Vas bien!', 'Se nota que estudiaste', '¡Qué nivel!', 'Santa aprueba'];
  const MISS = ['¡Pum! Un globo menos', 'Esa no era…', 'Tu personaje está sudando', '¿Seguro que sabes leer la pista?', 'Los renos se están riendo'];

  const plain = c => ({ Á: 'A', É: 'E', Í: 'I', Ó: 'O', Ú: 'U', Ü: 'U' })[c] || c;
  const any = list => list[Math.floor(Math.random() * list.length)];

  class Balloons {
    constructor() { this.order = []; this.round = 0; this.streak = 0; this.next(); }
    next() {
      if (!this.order.length) this.order = WORDS.map((_, i) => i).sort(() => Math.random() - .5);
      [this.word, this.hint] = WORDS[this.order.pop()];
      this.used = []; this.round++; this.msg = 'Adivina antes de quedarte sin globos.';
    }
    has(l) { return [...this.word].some(c => plain(c) === l); }
    get left() { return LIVES - this.used.filter(l => !this.has(l)).length; }
    get won() { return [...this.word].every(c => c === ' ' || this.used.includes(plain(c))); }
    get over() { return this.won || this.left <= 0; }
    guess(l) {
      if (this.over || this.used.includes(l)) return false;
      this.used.push(l);
      if (this.won) { this.streak++; this.msg = this.streak > 1 ? `¡Salvado! Llevas ${this.streak} seguidas.` : '¡Salvado! Aterrizaje perfecto.'; }
      else if (this.left <= 0) { this.streak = 0; this.msg = '¡Se cayó! Tranquilo, rebotó.'; }
      else this.msg = any(this.has(l) ? HIT : MISS);
      return true;
    }
    letters() { return [...this.word].map(c => c === ' ' ? ' ' : this.over || this.used.includes(plain(c)) ? c : ''); }
  }
  Object.assign(out, { Balloons, LIVES, WORDS, KEYS: [...'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'] });
})(typeof module !== 'undefined' ? module.exports : (window.AmigoSecreto = window.AmigoSecreto || {}));
