# Qué ver en Uruguay

Buscador de películas y series disponibles en Uruguay en Netflix, Disney+, Prime Video, HBO Max y Apple TV, ordenadas por puntaje de IMDb. Permite marcar lo ya visto y filtrar lo que falta ver.

## Cómo funciona

- `scripts/actualizar-catalogo.mjs` baja el catálogo de Uruguay desde JustWatch y genera `web/data/`.
- `web/` es la página: HTML, CSS y JavaScript, sin dependencias.
- `.github/workflows/publicar.yml` regenera el catálogo y publica en GitHub Pages todos los días. Con cada push a `main` vuelve a publicar, reusando el catálogo del día.

- `web/nube.js` conecta con Supabase para las cuentas, los amigos, los puntajes y las recomendaciones. La clave que contiene es pública; los datos los protegen las reglas de `supabase/esquema.sql`.

Sin cuenta, todo se guarda en el navegador (`localStorage`) y se puede exportar e importar desde el pie de la página.

## Probarlo en tu compu

Con Node 20 o más nuevo:

```
node scripts/actualizar-catalogo.mjs
npx serve web
```

## Límites

Apple TV llegó a Uruguay en diciembre de 2026 y JustWatch todavía no publica su catálogo local. Se muestran solo los títulos que están a la vez en Argentina, Chile y Estados Unidos.

La API de JustWatch que se usa no es oficial y puede cambiar sin aviso. Si la descarga falla o trae datos incompletos, no se publica nada y queda la última versión buena.

Datos de [JustWatch](https://www.justwatch.com/uy). Proyecto personal sin fines comerciales, sin relación con IMDb ni con las plataformas.
