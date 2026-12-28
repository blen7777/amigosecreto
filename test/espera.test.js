const test = require('node:test'), assert = require('node:assert');
const { Balloons, LIVES, WORDS, KEYS } = require('../public/espera.js');
test('todas las palabras se pueden ganar con el teclado del juego', () => {
  const g = new Balloons();
  for (let i = 0; i < WORDS.length; i++) {
    KEYS.filter(l => g.has(l)).forEach(l => g.guess(l));
    assert(g.won, g.word); assert.equal(g.left, LIVES); assert.equal(g.streak, i + 1);
    g.next();
  }
});
test('se pierde al sexto error; repetir una letra no cuenta', () => {
  const g = new Balloons(), bad = KEYS.filter(l => !g.has(l));
  assert(g.guess(bad[0])); assert.equal(g.guess(bad[0]), false); assert.equal(g.left, LIVES - 1);
  bad.slice(1, LIVES).forEach(l => g.guess(l));
  assert(g.over && !g.won); assert.equal(g.letters().join(''), g.word); assert.equal(g.guess(bad[7]), false);
});
