# Popayán Pidgeon Simulator

Sé una paloma sobre el centro histórico de Popayán, Colombia: vuela, planea, pósate en la Torre del Reloj y bautiza los sitios de la ciudad. Corre en el navegador, en computador y en celular.

**[Jugar](https://www.julian-medina.dev/popayan-pidgeon-simulator)**

![Popayán desde el aire](public/popayan-pidgeon-simulator/portada.jpg)

*Fly as a pigeon over the historic centre of Popayán, Colombia. A browser game built with three.js and Next.js. The interface and the code comments are in Spanish.*

## Correrlo

Con Node 22 o más nuevo:

```bash
npm install
npm run dev
```

Abre <http://localhost:3000>. Usa `localhost`, no `127.0.0.1`. No hace falta configurar nada más.

En producción: `npm run build` y `npm start`. Las variables opcionales están en `.env.example`:

- `VUELOS_DATABASE_URL`: un Postgres donde guardar los rastros anónimos de los vuelos. Sin ella no se guarda nada.
- `SITE_URL`: la dirección pública, para las imágenes al compartir.

## Dónde está cada cosa

- `src/game/`: el motor, en three.js y sin React. `game.ts` es el ciclo principal, `bird.ts` la física del vuelo, `world.ts` la ciudad y sus sombreadores, `config.ts` los valores que cambian cómo se siente volar, y `landmarks.ts` los sitios por descubrir.
- `src/app/popayan-pidgeon-simulator/`: la interfaz (portada, mapa, álbum, ajustes).
- `src/app/api/vuelos/`: los rastros anónimos.
- `public/popayan-pidgeon-simulator/`: la ciudad, la paloma, la música y las imágenes.

La ciudad es un escaneo fotogramétrico con edificios remodelados en Blender. Los scripts de Blender no están en este repositorio. Si cambias `popayan.glb`, sube su `?v=` y pon su peso exacto en `src/game/world.ts`.

El sitio publicado también tiene un vuelo de cóndor. Su modelo sale de un paquete de otro autor y no viene aquí. El código queda en `src/game/condor.ts`, apagado con `CONDOR` en `config.ts`.

## Participar

Se reciben errores e ideas en *Issues*, y cambios en *Pull requests*. Si propones modelos o fotos, di de dónde salen y con qué licencia. No se aceptan imágenes de Google Maps ni de Street View.

## Licencia

El código es [MIT](LICENSE). Los modelos, las imágenes, la música y los datos tienen otras licencias: están en [CREDITOS.md](CREDITOS.md).
