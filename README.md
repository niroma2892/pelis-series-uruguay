# Qué ver en Uruguay

Buscador de películas y series disponibles en Uruguay en Netflix, Disney+, Prime Video y HBO Max, ordenadas por puntaje de IMDb. Permite marcar lo ya visto y filtrar lo que falta ver.

## Cómo funciona

- `scripts/actualizar-catalogo.mjs` baja el catálogo de Uruguay desde JustWatch y genera `web/data/`.
- `web/` es la página: HTML, CSS y JavaScript, sin dependencias.
- `.github/workflows/publicar.yml` regenera el catálogo y publica en GitHub Pages todos los días. Con cada push a `main` vuelve a publicar, reusando el catálogo del día.

Lo marcado como visto se guarda en el navegador (`localStorage`). Se puede exportar e importar desde el pie de la página.

## Probarlo en tu compu

Con Node 20 o más nuevo:

```
node scripts/actualizar-catalogo.mjs
npx serve web
```

## Límites

La API de JustWatch que se usa no es oficial y puede cambiar sin aviso. Si la descarga falla o trae datos incompletos, no se publica nada y queda la última versión buena.

Datos de [JustWatch](https://www.justwatch.com/uy). Proyecto personal sin fines comerciales, sin relación con IMDb ni con las plataformas.
