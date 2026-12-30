# Amigo secreto

Sorteo de amigo secreto en vivo. El anfitrión proyecta la sala; cada persona entra desde su celular con un PIN o un código QR, sin cuentas ni instalaciones.

## Usarlo

Requiere Node 22.13 o superior (usa el SQLite que trae incluido). No tiene dependencias.

```bash
npm start      # http://localhost:3000
npm test       # pruebas del motor y del servidor
```

Abre `http://localhost:3000` en la computadora del proyector y crea una sala. El QR lleva la IP de tu red local, así que los celulares deben estar en el mismo wifi. Si no cargan, revisa que el firewall permita el puerto 3000.

`/demo.html` muestra el juego con jugadores de ejemplo, sin usar el servidor.

## Cómo se juega

1. **Sala.** Cada quien elige personaje y escribe un dato curioso y hasta tres deseos, con enlace a la tienda si quiere. El anfitrión puede indicar quién no puede tocarle a quién.
   Mientras espera, cada persona puede jugar en su celular un ahorcado con globos.
2. **¿Quién lo escribió?** (opcional). Hasta 8 rondas de 20 segundos. Acertar rápido da hasta 1000 puntos; quien escribió el dato gana 150 por cada persona que falle.
3. **Sorteo.** Cuenta regresiva en la pantalla y un regalo por abrir en cada celular, con los deseos de la persona que tocó.
   Todos ven cuántos días faltan. Cada quien puede marcar «Ya tengo el regalo»; el anfitrión solo ve el total.
   También puede apostar quién le regala; la apuesta se ve en la revelación.
   Hasta la revelación, quien regala puede mandar pistas anónimas y quien recibe puede contestar o dejar de recibirlas.
4. **Gran revelación.** El día de la entrega, el anfitrión vuelve a su sala y muestra las parejas una por una, y quién adivinó.

El anfitrión puede cambiar el día, la hora, el lugar y el presupuesto en «Datos de la entrega», antes o después del sorteo.

Entre el sorteo y la entrega pueden pasar días. Cada persona vuelve desde el mismo navegador («Tus salas») o con su enlace personal, que puede guardar en WhatsApp. Si cambió de celular y no lo tiene, entra con el PIN, escribe el mismo nombre y pulsa «Ya estaba en esta sala»; el anfitrión compara el código y aprueba.

Si el anfitrión perdió el navegador donde creó la sala, quien administra el sitio puede abrirla desde `/panel.html` con `ADMIN_KEY` y el PIN.

Mientras la pantalla del anfitrión está abierta, los celulares pueden mandarle reacciones.

## Publicarlo en internet

Sirve cualquier hosting que ejecute Node o Docker, con **una sola instancia** (las salas viven en memoria) y un disco persistente.

| Variable | Para qué | Valor por defecto |
| --- | --- | --- |
| `PORT` | Puerto | `3000` |
| `DATA_FILE` | Dónde se guardan las salas: la base queda en la misma ruta, con extensión `.db` | `data/salas.json` |
| `PUBLIC_URL` | Dirección del QR si el anfitrión entra por `localhost` | IP de la red local |
| `TRUST_PROXY` | Ponla en `1` si hay un proxy delante (casi todos los hostings), o en el nombre de la cabecera que trae la IP del visitante (`x-real-ip` en Railway); sin ella, los límites cuentan a todos como una sola persona | desactivada |
| `ADMIN_KEY` | Activa el panel de uso en `/panel.html`. Mínimo 16 caracteres; trátala como una contraseña | desactivado |
| `MAX_ROOMS` | Tope de salas guardadas | `20000` |

```bash
docker build -t amigo-secreto .
docker run -p 3000:3000 -v amigo:/data -e PUBLIC_URL=http://192.168.1.50:3000 amigo-secreto
```

Cambia `192.168.1.50` por la IP de tu computadora, o por tu dominio. Sin `PUBLIC_URL`, el QR puede llevar la IP interna del contenedor y los celulares no cargarían.

Cada dirección IP puede crear 15 salas cada 5 horas, sumar 300 ingresos por hora, equivocarse de PIN 30 veces cada 10 minutos y tener 500 pantallas abiertas. En total caben 20 000 salas y 9 000 pantallas a la vez. No actives `TRUST_PROXY` sin un proxy delante: permitiría saltarse esos límites.

### Railway

1. Crea un servicio desde el repositorio de GitHub. Railway usa el `Dockerfile`.
2. Agrega un volumen con la ruta `/data`. Sin él, las salas se pierden en cada despliegue.
3. Copia el contenido de `.env.example` en las variables del servicio.
4. Genera un dominio público con el puerto `3000` y deja una sola réplica.

El anfitrión puede cerrar la entrada desde la sala de espera: nadie nuevo entra, aunque tenga el PIN.

## Copias de seguridad

El servidor guarda copias comprimidas en la carpeta `copias`, junto a la base de datos: una por hora de las últimas 24 horas y una por día de los últimos 7. Se actualizan cada 10 minutos si algo cambió. Si la base falta o está dañada al arrancar, se usa la copia más nueva que sirva; la base dañada queda aparte como `salas.db.danada`.

Las copias están en el mismo disco: no protegen si se pierde el volumen. Para volver a una copia a mano, detén la app, borra `salas.db`, `salas.db-wal` y `salas.db-shm`, descomprime la copia con `gunzip` y déjala como `salas.json`: se importa al arrancar.

Las versiones anteriores guardaban todo en `salas.json`. Se importa solo la primera vez y queda como `salas.json.antes` por 7 días.

## Privacidad

- El servidor envía cada pareja solo a la persona que le toca, y solo después de abrir su regalo. La pantalla del anfitrión no la recibe.
- `data/salas.db` guarda las parejas y las pistas sin cifrar: quien administra el servidor podría leerlo.
- Las salas se borran solas a los 90 días (o una semana después de la entrega, si es más tarde), o a los 3 días si no tienen jugadores. El anfitrión también puede borrarlas con «Borrar sala». En las copias de seguridad pueden quedar hasta 7 días más.
- Las pistas llegan sin nombre y el anfitrión no las ve. Se borran al anular el sorteo o al jugar otra vez.
- Al aprobar a alguien que cambió de celular, el anfitrión no recibe su enlace ni ve su pareja. Compara el código en persona: quien entre verá a quién le regala.

## Código

- `public/engine.js`: reglas, puntos y sorteo. No depende de la red ni de la pantalla.
- `server.js`: HTTP y estado en vivo (SSE).
- `store.js`: base de datos y copias de seguridad.
- `public/app.js`: pantallas del anfitrión y del celular.
- `public/espera.js`: juego de la sala de espera.
- `public/online.js`: inicio, sesiones y conexión con el servidor.
- `public/demo.js`: demo con jugadores de ejemplo.

Incluye [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) y las tipografías Lilita One y Figtree (SIL OFL 1.1).
