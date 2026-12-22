# Asentia — Validación inteligente de facturas

App para asesorías y gestorías españolas: el cliente fotografía una factura, una IA (Claude) comprueba si cumple los requisitos fiscales del **RD 1619/2012**, la clasifica y se la envía al asesor por email. El asesor dispone de un panel de administración con todas las facturas de sus clientes.

> Proyecto en producción con un primer cliente real. El backend vive en [`asentia-worker`](../asentia-worker).

## Funcionalidades
- Captura de facturas desde móvil o web (PWA instalable en iPhone).
- Validación fiscal y extracción de datos (emisor, CIF, número, fecha, importe) con IA.
- Detección de duplicados.
- Login con roles (`admin` / `cliente`) y panel de administración para el asesor.
- Envío automático al asesor por email.

## Stack
| Capa | Tecnología |
|---|---|
| Frontend | React Native + Expo (web y móvil) |
| Backend / proxy | Cloudflare Workers |
| Base de datos, auth y storage | Supabase (región UE, RLS por gestoría) |
| Email | Resend |
| Hosting web | Cloudflare Pages |

## Puesta en marcha
```bash
npm install
npx expo start          # desarrollo
npx expo export --platform web   # build web
```
En `App.js`, `USE_PRODUCTION` decide si se usa el worker en la nube o uno local (`localhost:8787`).

## Estructura
- `App.js` — flujo principal (captura, validación, envío)
- `Login.js` — autenticación con Supabase
- `AdminPanel.js` — panel del asesor
- `supabase.js` — cliente de Supabase
- `sql/permisos_por_cliente.sql` — permisos ya aplicados en Supabase (cada cliente ve solo lo suyo)
