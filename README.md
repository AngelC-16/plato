# Plato

PWA personal para controlar calorías y macros con una foto y Gemini. Sin backend: todo se guarda en el dispositivo (IndexedDB + localStorage).

## Ejecutar

```bash
npm install
npm run dev        # desarrollo (http://localhost:5173, accesible en la red local)
npm run build      # genera dist/
npm run preview    # sirve dist/ (http://localhost:4173)
```

Otros scripts: `npm run icons` regenera los PNG desde `public/icon.svg`; `npm run test:gemini` prueba la llamada a Gemini leyendo la clave de `.env` (nunca la imprime).

## Configurar la clave

Abre **Ajustes**, pega tu clave de API de Gemini y pulsa **Probar clave**. Se guarda solo en el `localStorage` del dispositivo. Modelo por defecto: `gemini-flash-latest` (editable).

## Desplegar

La carpeta `dist/` es estática (usa rutas relativas): súbela a Cloudflare Pages, Netlify, GitHub Pages, etc. **Debe servirse por HTTPS** para que el service worker y la instalación funcionen.

## Instalar en iPhone

1. Abre la URL desplegada en **Safari**.
2. Botón Compartir → **Añadir a pantalla de inicio** → Añadir.
3. Abre "Plato" desde el icono, ve a Ajustes y pega la clave.

Notas: los datos viven en el dispositivo (iOS puede borrarlos si no usas la app durante semanas; usa **Exportar datos** en Ajustes como copia de seguridad). La clave de API no se incluye en las copias.
