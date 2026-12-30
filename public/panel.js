/* Panel de uso: totales y acceso de anfitrión a una sala por su PIN. La clave no se guarda en el navegador. */
{
  const f = document.getElementById('f'), box = document.getElementById('s'), at = document.getElementById('t'), host = document.getElementById('h'), n = v => v.toLocaleString('es');
  let key = '', timer;
  const ago = ms => ms ? `hace ${Math.max(0, Math.round((Date.now() - ms) / 60000))} min` : 'ninguna';
  async function load() {
    clearTimeout(timer);
    let r;
    try { const q = await fetch('/api/stats', { method: 'POST', body: JSON.stringify({ key }) }); r = q.status === 404 ? { error: 'El panel está desactivado: falta ADMIN_KEY en el servidor (mínimo 16 caracteres).' } : { code: q.status, ...await q.json() }; } catch { r = { error: 'Sin conexión.', retry: true }; }
    f.querySelector('.msg').textContent = r.error || '';
    if (r.error) { if (r.retry && f.hidden) { at.textContent = 'Sin conexión. Reintentando…'; timer = setTimeout(load, 10000); } else { f.hidden = false; host.hidden = true; box.textContent = at.textContent = ''; } return; }
    f.hidden = true; host.hidden = false;
    const items = [['Personas conectadas', n(r.online)], ['Salas activas ahora', n(r.activeRooms)], ['Pantallas abiertas', n(r.screens), 'máximo ' + n(r.maxScreens) + ' desde el último reinicio'], ['Salas guardadas', n(r.rooms), 'tope ' + n(r.maxRooms)], ['Salas de hoy', n(r.today), 'últimas 24 horas'],
      ['Personas en total', n(r.people)], ['Salas ya sorteadas', n(r.drawn)], ['Intentos frenados', n(r.blocked), 'por los límites, desde el último reinicio'], ['Memoria', n(r.mb) + ' MB'], ['Última copia', ago(r.copy)], ['Encendida hace', r.up < 5400 ? Math.round(r.up / 60) + ' min' : Math.round(r.up / 3600) + ' h']];
    box.replaceChildren(...items.map(([k, v, note]) => { const d = document.createElement('div'), t = document.createElement('dt'), e = document.createElement('dd'); t.textContent = k; e.textContent = v; d.append(t, e); if (note) { const s = document.createElement('small'); s.textContent = note; d.append(s); } return d; }));
    at.textContent = 'Actualizado a las ' + new Date().toLocaleTimeString('es') + '. Se renueva cada 10 segundos.';
    timer = setTimeout(load, 10000);
  }
  host.addEventListener('submit', async e => {
    e.preventDefault();
    const pin = host.elements.pin.value.replace(/\D/g, '');
    let r;
    try { r = await (await fetch('/api/host', { method: 'POST', body: JSON.stringify({ key, pin }) })).json(); } catch { r = { error: 'Sin conexión.' }; }
    if (r.error) host.querySelector('.msg').textContent = r.error;
    else location.assign(`/#${pin}.${r.token}`);
  });
  f.addEventListener('submit', e => { e.preventDefault(); key = f.elements.key.value.trim(); load(); });
}
