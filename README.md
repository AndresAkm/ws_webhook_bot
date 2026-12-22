# Mindora WhatsApp Webhook Service

Servicio backend (Node.js + Express, ES Modules) para integrar la **WhatsApp Business Cloud API (Meta)** en **Mindora** (salud mental — operación administrativa, **NO clínica**).

## Requisitos

- Node.js 20+

## Instalación

```bash
npm install
cp .env.example .env   # en PowerShell: Copy-Item .env.example .env
```

Completa `.env`:

| Variable | Descripción |
| --- | --- |
| `NODE_ENV` | `development` o `production` |
| `PORT` | Puerto local del servidor (por defecto `3000`) |
| `WHATSAPP_TOKEN` | Token de acceso (usuario de sistema) con `whatsapp_business_messaging` |
| `PHONE_NUMBER_ID` | **Phone number ID** de WhatsApp > API Setup (no el número) |
| `VERIFY_TOKEN` | Cadena que tú inventas y pegas también en Meta Developers |
| `APP_SECRET` | App Secret (App settings > Basic). **Obligatorio en producción** |
| `META_API_VERSION` | Versión de Graph API. Actual: `v27.0` (formato `vX.Y`) |

> En `development` sin `APP_SECRET` la verificación de firma se omite (solo para pruebas locales).

## Ejecución

```bash
npm run dev     # node --watch
npm start
```

Exponer en local con ngrok:

```bash
ngrok http 3000
```

Usa la URL `https://<subdominio>.ngrok-free.app/webhook` en Meta Developers.

## Endpoints

| Método | Ruta | Firma | Descripción |
| --- | --- | --- | --- |
| `GET` | `/webhook` | No | Verificación de Meta (`hub.mode`, `hub.verify_token`, `hub.challenge`) |
| `POST` | `/webhook` | Sí (`X-Hub-Signature-256`) | Recepción de mensajes y estados |
| `GET` | `/solicitud` | No | Front "Datos Personales" con botón de inicio por WhatsApp (`wa.me`) |
| `GET` | `/` | No | Health check |

El front de inicio está en `http://localhost:3000/solicitud` (o `https://<tu-dominio>/solicitud`). El botón abre WhatsApp con el mensaje de solicitud precargado ("Hola, vengo desde la web de Mindora…") para iniciar el flujo guiado.

`POST /webhook` responde `200` inmediatamente y procesa el payload en segundo plano (`setImmediate` + `try/catch`) para evitar reintentos de Meta.

## Estructura

```
public/
└── solicitud.html               # Front minimalista "Solicitud de servicio" (botón a wa.me)
src/
├── index.js                     # Express, rawBody, montaje de rutas
├── config/env.js                # Carga y validación de variables de entorno
├── routes/webhook.js            # GET (sin firma) y POST (con firma)
├── middlewares/verifySignature.js  # HMAC-SHA256 con timingSafeEqual
├── services/whatsapp.js         # Envío de texto, botones, listas, media, read
├── handlers/messageHandler.js   # Orquestador, guardrail de crisis y flujo "Datos Personales"
├── store/sessionStore.js        # Sesiones en memoria (Map) + data/submissions.json
└── utils/
    ├── businessHours.js         # Horario Mindora (America/Bogota)
    ├── validators.js            # Validaciones estrictas del formulario
    ├── idempotency.js           # Dedupe de message.id
    ├── messageStatus.js         # Orden de estados sent/delivered/read/failed
    └── redact.js                # Redacción de secretos en logs
```

## Configurar el webhook en Meta Developers

1. Ve a **WhatsApp > Configuration > Webhook**.
2. Callback URL: `https://<tu-dominio>/webhook`
3. Verify token: el valor de `VERIFY_TOKEN`.
4. Suscribe el campo **messages** (dentro de `whatsapp_business_account`).
5. Verifica que `GET /webhook` devuelva el challenge sin pedir firma.

## Servicios disponibles

- `sendTextMessage(to, text)`
- `sendInteractiveButtons(to, bodyText, buttons, options)` — máx. 3 botones, título ≤ 20 caracteres (`{ id, title }`).
- `sendInteractiveList({ to, bodyText, buttonText, sections, header?, footer? })` — máx. 10 secciones, 10 filas en total, título de fila ≤ 24 y descripción ≤ 72 caracteres, etiqueta del botón ≤ 20. También acepta la firma posicional anterior `(to, bodyText, sections, options)`.
- `downloadMedia(mediaId)` — descarga en dos pasos (metadata + URL lookaside) y devuelve `{ buffer, mimeType, fileSize, sha256 }`.
- `markAsRead(messageId)`

Los mensajes de texto libre solo se pueden enviar dentro de la ventana de 24 h desde el último mensaje del usuario; fuera de ella se requiere un template aprobado (error `131047`).

## Lógica del handler

1. Ignora `statuses` (solo los registra en consola) y eventos que no sean `messages`.
2. Deduplica por `message.id` (en memoria; reemplazar por base de datos).
3. **Guardrail de crisis (placeholder):** se evalúa antes que cualquier otro paso; responde distinto dentro/fuera del horario de atención (L–V 7:00–18:00, Sáb 8:00–13:00, `America/Bogota`).
4. Marca el mensaje como leído.
5. **Comandos globales:** `reiniciar` o `cancelar` limpian la sesión y vuelven al saludo inicial.
6. **Flujo conversacional "Datos Personales"** (sesión en memoria por número `from`, `src/store/sessionStore.js`):
   - `"Solicito servicio"` (u otro saludo) → saludo con botón **Iniciar solicitud** (`start_service`).
   - `AWAITING_POLICY` → autorización de tratamiento de datos (Mindora / VELANJO S.A.S., Ley 1581 de 2012): `Acepto` / `No acepto`.
   - `ASK_CONVENIO` (botones) → `ASK_TERAPIA` (lista) → `ASK_NOMBRE` → `ASK_TIPO_DOC` (lista: Cédula, Cédula de Extranjería, Pasaporte) → `ASK_NUM_DOC` → `ASK_FECHA_NAC` → `ASK_GENERO` (botones) → `ASK_CELULAR` (botones; "Otro número" pasa a `ASK_CELULAR_OTRO`) → `ASK_CORREO` → `ASK_PAIS` (lista o texto libre) → `CONFIRM_DATA`.
   - **Terapia para Niños y Adolescentes:** desde `ASK_NOMBRE` en adelante el formulario pide los datos del **acompañante o pariente** (se refleja en preguntas, resumen y en `datosDe` de la solicitud guardada).
   - `CONFIRM_DATA`: resumen con `Confirmar datos` (`confirm_data`) y `Corregir` (`restart_form`). Al confirmar se guarda una copia en `data/submissions.json` (ignorado por git) y se limpia la sesión.
   - **Corrección de un solo campo:** `restart_form` abre `SELECT_EDIT_FIELD`, una lista con los 10 campos y su valor actual; al elegir uno se pregunta solo ese dato y se vuelve al resumen conservando el resto. Escribiendo `volver` se regresa al resumen sin cambios. El campo en edición se guarda en `session.editField` (no se persiste en `data`).
   - Si el usuario envía texto libre en un paso de botones/lista (o interactivo en un paso de texto), el estado no avanza y se reenvía la pregunta correspondiente.
7. `image`/`document` fuera de una sesión → confirma comprobante de pago (flujo existente).

> El guardrail de crisis es un placeholder por palabras clave. **No** es triaje clínico y debe reemplazarse por revisión profesional supervisada.

## Solución de problemas

- **`401` / `code: 190` / `OAuthException` ("Authentication Error")**: el token de `WHATSAPP_TOKEN` es inválido o expiró. En los logs aparece `hint`; el subcódigo `463` significa sesión expirada.
  - Los tokens generados en **WhatsApp > API Setup** son temporales (24 h). Para producción usa un **token de usuario de sistema** (Business Manager > Usuarios del sistema) con permiso `whatsapp_business_messaging` y sin fecha de expiración.
  - Tras editar `.env`, **reinicia el servidor**: `node --watch` no recarga `.env`.
  - Al arrancar, el servicio consulta la Graph API y registra `[whatsapp] Credentials OK` o `Startup credential check failed` con el motivo.
- **`401` / `Invalid signature` en POST**: revisa `APP_SECRET` (32 hex de App settings > Basic) y que no haya expirado/rotado sin actualizar `.env`.
- Si el token expira con el servicio corriendo, los mensajes entrantes recibidos durante ese periodo se pierden (el webhook ya respondió `200` y Meta no reintenta). Renueva el token y reinicia.

## Próximos pasos (`TODO:` en el código)

- [ ] Base de datos (Supabase / PostgreSQL): estado de conversación, dedupe, cola de espera humana. Mientras tanto las sesiones viven en memoria y las solicitudes confirmadas en `data/submissions.json` (solo pruebas).
- [ ] LLM con respuestas aprobadas de la base de conocimiento + detección de crisis supervisada.
- [ ] Google Calendar (agendamiento) y Wompi / validador de comprobantes.
