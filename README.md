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
| `ADMIN_TOKEN` | Opcional en desarrollo; **obligatorio en producción** para el panel `/admin/estados`. Se envía como `X-Admin-Token` o `?token=` |
| `SESSION_INACTIVITY_REMINDER_MS` | Opcional. Tiempo sin respuesta para recordar "¿Sigues ahí?". Por defecto `300000` (5 minutos) |
| `SESSION_INACTIVITY_CLOSE_MS` | Opcional. Tiempo total sin respuesta para cerrar la sesión. Por defecto `420000` (7 minutos) |
| `WHATSAPP_BOT_NUMBER` | Opcional. Número del bot en formato internacional sin `+`, usado en los botones `wa.me`. Por defecto `15551999297` |
| `WHATSAPP_TEMPLATE_B2B_INIT` | Opcional. Plantilla Utility para el primer contacto B2B. Por defecto `mindora_b2b_inicio` |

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
| `GET` | `/formulario?token=...` | Token de un solo uso | Página privada del formulario: datos personales + 11 preguntas de match |
| `GET` | `/demo` | No | Landing multipágina: inicio con navbar hacia empresas, particulares y pruebas |
| `GET` | `/demo/empresas` | No | Registro B2B por convenio y listado de pacientes de empresa |
| `GET` | `/demo/particulares` | No | Acceso particular con botón de WhatsApp y mensaje precargado |
| `GET` | `/demo/pruebas` | No | Números de prueba, enlaces y ejemplos `curl` |
| `GET` | `/demo/api/config` | No | Número del bot y plantilla B2B usados por la landing |
| `GET` | `/demo/api/test-numbers` | No | Números de prueba del seed incluyendo cupo agotado y caso de crisis |
| `GET` | `/api/forms/context?token=...` | Token de un solo uso | Valida el token y devuelve contexto seguro (proceso, terapia, empresa) |
| `POST` | `/api/forms/submit` | Token de un solo uso | Valida datos personales + match, guarda en store privado y avisa al bot |
| `GET` | `/demo/api/b2b` | Token admin | Lista pacientes de convenio registrados (semilla + formulario) |
| `POST` | `/demo/api/b2b-register` | Token admin | Registra paciente de convenio (datos básicos) y envía el mensaje inicial por WhatsApp |
| `GET` | `/admin/estados` | No (API sí) | Panel web para cambiar el estado de las solicitudes y probar el bot |
| `GET` | `/admin/api/estados` | Token admin | Lista usuarios con solicitud, estados disponibles y descripciones |
| `PATCH` | `/admin/api/estados/:waId` | Token admin | Actualiza `request.status` del usuario (`{ "status": "APPROVED" }`) |
| `GET` | `/` | No | Health check |

El front de inicio está en `http://localhost:3000/solicitud` (o `https://<tu-dominio>/solicitud`). El botón abre WhatsApp con el mensaje de solicitud precargado ("Hola, vengo desde la web de Mindora…") para iniciar el flujo guiado.

`POST /webhook` responde `200` inmediatamente y procesa el payload en segundo plano (`setImmediate` + `try/catch`) para evitar reintentos de Meta.

## Landing de pruebas (`/demo`)

La landing está dividida en cuatro páginas con navbar compartida (assets en `public/demo-assets/`):

1. **`/demo` (inicio):** explica el flujo y enlaza a las demás páginas, `/formulario`, `/admin/estados` y `/solicitud`.
2. **`/demo/empresas`:** formulario de registro de pacientes por empresa (empresa, nombre completo, teléfono WhatsApp y correo opcional). Al enviarlo se guarda el paciente como `b2b_waitlist` con `b2b.registrationSource = "company_form"` en `data/db.json` y se envía la plantilla inicial (`WHATSAPP_TEMPLATE_B2B_INIT`) al número registrado. Si la plantilla no está aprobada o falla el envío, el registro queda guardado y la respuesta es `202` con fallback en logs. Incluye la tabla de pacientes de convenio registrados. Al escribirle al WhatsApp del bot, `routeStart` reconoce al paciente de convenio (incluso después de reiniciar el servidor) y comienza el flujo de autorización, nombre, terapia, confirmación y formulario.
3. **`/demo/particulares`:** botón de WhatsApp con mensaje precargado que indica que la persona viene por cuenta propia. `routeStart` detecta la intención particular y comienza el flujo B2C sin pasar por la pregunta de empresa o cuenta propia.
4. **`/demo/pruebas`:** números de prueba del seed (incluido colaborador con cupo agotado y mensaje de crisis), enlaces directos y `curl` de ejemplo para `/demo/api/b2b-register` y el formulario privado.

En desarrollo la API de la landing funciona sin token. En producción requiere `ADMIN_TOKEN` (campo "Token de administración" o header `X-Admin-Token`).

## Formulario privado de match (`/formulario`)

El flujo del bot envía un enlace personal de un solo uso (`token`) al número de WhatsApp. La página `/formulario` valida el token y muestra dos bloques:

1. **Datos personales:** nombre completo, tipo y número de documento, fecha de nacimiento, género, celular, correo y país. Si la terapia es para niños y adolescentes, se piden los datos del acompañante o pariente mayor de edad.
2. **Cuestionario de match:** las 11 preguntas definidas en `src/forms/matchFormSchema.js`.

Al enviar, `POST /api/forms/submit` valida ambos bloques, guarda las respuestas en `data/private-forms.json` (mock privado, fuera de sesiones y logs de WhatsApp), consume el token y avisa al bot. La sesión de WhatsApp pasa a `WAITING_DAVID_MATCH` y el bot envía la confirmación. La página muestra el agradecimiento con un botón de regreso a WhatsApp (`wa.me`). Las respuestas clínicas nunca se imprimen en logs ni se guardan en `data/db.json`.

Ejemplos con `curl`:

```bash
# Números de prueba (incluye cupo agotado y caso de crisis)
curl http://localhost:3000/demo/api/test-numbers

# Contexto seguro del formulario a partir del token
curl "http://localhost:3000/api/forms/context?token=TOKEN"

# Registro B2B de prueba (en producción agregar -H "X-Admin-Token: $ADMIN_TOKEN")
curl -X POST http://localhost:3000/demo/api/b2b-register \
  -H "Content-Type: application/json" \
  -d '{"empresa":"Empresa Demo S.A.S.","nombre_completo":"Ana Pérez","telefono":"573001112233","correo":"ana@example.com"}'
```

## Panel de estados de solicitud

Abre `http://localhost:3000/admin/estados` (o `https://<tu-dominio>/admin/estados`) para probar con tu clienta. El panel lista únicamente usuarios con solicitud registrada y permite cambiar `request.status` al instante sin editar el JSON a mano:

| Estado | Qué muestra el bot |
| --- | --- |
| `PENDING_REVIEW` | **En revisión**: solicitud radicada, pendiente de revisión por Mindora |
| `CONTEXT_RECEIVED` | **Contexto recibido**: Mindora ya recibió el contexto; sigue pendiente de aprobación/agendamiento |
| `APPROVED` | **Aprobada**: solicitud aprobada; se mantienen las opciones de solicitud, cita/pagos y actualizar datos |
| `REJECTED` | **Rechazada**: solicitud rechazada; el usuario aún puede consultar o actualizar sus datos |

El cambio actualiza el estado visible de la solicitud (y `sessions[waId].data.requestStatus` si coincide el radicado); no crea citas ni cambia el tipo de usuario. Después de guardar un cambio, el servidor envía automáticamente un mensaje de WhatsApp al usuario con el nuevo estado (salvo que el estado elegido sea el mismo que ya tenía). El panel muestra si el mensaje se envió o si falló; si falla, el estado igual queda guardado. El menú y el resumen del bot leen `users[].request.status` en el siguiente mensaje, por lo que no hace falta reiniciar el servidor.

En local (`NODE_ENV=development`) el panel funciona sin token. En producción (`NODE_ENV=production`) debes definir `ADMIN_TOKEN` y escribir ese token en el campo del panel (o abrir `/admin/estados?token=...`); la API también acepta el header `X-Admin-Token`.

## Estructura

```
public/
├── solicitud.html               # Front minimalista "Solicitud de servicio" (botón a wa.me)
├── formulario.html              # Datos personales + 11 preguntas de match con token de un solo uso
├── demo/                        # Landing multipágina (index, empresas, particulares, pruebas)
├── demo-assets/                 # CSS y JS compartidos por la landing
└── admin-estados.html           # Panel simple para cambiar estados de solicitud
src/
├── index.js                     # Express, rawBody, montaje de rutas
├── config/env.js                # Carga y validación de variables de entorno
├── config/requestStatuses.js    # Estados de solicitud, etiquetas y descripciones
├── routes/webhook.js            # GET (sin firma) y POST (con firma)
├── routes/admin.js              # Panel /admin/estados y API de estados
├── routes/internal.js           # Endpoints internos (b2b-trigger, form-completed)
├── routes/demo.js               # Landing /demo, configuración y API de registro B2B
├── routes/forms.js              # GET /context y POST /submit del formulario privado
├── middlewares/verifySignature.js  # HMAC-SHA256 con timingSafeEqual
├── forms/
│   ├── matchFormSchema.js       # 11 preguntas de match, validación y scoring
│   └── personalDataSchema.js    # Opciones y validación de datos personales
├── services/
│   ├── whatsapp.js              # Envío de texto, botones, listas, media, read
│   ├── b2bRegistration.js       # Registro B2B + envío de plantilla inicial
│   ├── formCompletion.js        # Consume el token y confirma el formulario por WhatsApp
│   └── sessionInactivity.js     # Recordatorio a 1 min y cierre automático a 3 min
├── handlers/
│   ├── messageHandler.js        # Webhook, crisis, comandos globales, dedupe y despacho
│   ├── flowConfig.js            # Estados, opciones y textos de los flujos
│   ├── mainPrompts.js           # Menú principal dinámico (pseudo dashboard) y ayuda
│   ├── backNavigation.js        # Navegación "volver/atrás" con historial de sesión
│   ├── routingPrompts.js        # Saludos, pagos, agenda y acciones de Flujo 1 / Flujo 2
│   ├── routingFlow.js           # Máquina de estados del menú principal y enrutamiento
│   ├── requestPrompts.js        # Resumen de solicitud, cita/pagos y actualización
│   ├── formPrompts.js           # Preguntas, resumen y menú de corrección del formulario
│   ├── formFlow.js              # Máquina de estados del formulario "Datos Personales"
│   └── inputGuards.js           # Validación estricta de botones/listas y texto
├── store/
│   ├── jsonDb.js                # Lectura/escritura de data/db.json (mock de base de datos)
│   ├── db.seed.json             # Datos base para simular usuarios y estados
│   ├── sessionStore.js          # Sesiones, aceptaciones de política y solicitudes en JSON
│   ├── formTokenStore.js        # Tokens de un solo uso con expiración
│   ├── privateFormStore.js      # Respuestas privadas en data/private-forms.json
│   └── mockHub.js               # Consulta/actualización de usuarios sobre JSON DB
└── utils/
    ├── businessHours.js         # Horario Mindora (America/Bogota)
    ├── validators.js            # Validaciones estrictas del formulario
    ├── crisisDetector.js        # Detección de crisis + mensaje de contención (123 / 106)
    ├── messageText.js           # Normalización y extracción de texto/respuestas
    ├── idempotency.js           # Dedupe de message.id
    ├── messageStatus.js         # Orden de estados sent/delivered/read/failed
    └── redact.js                # Redacción de secretos en logs
scripts/
└── resetDb.js                   # npm run db:reset: reinicia data/db.json desde el seed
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
3. **Guardrail de crisis:** `isCrisisMessage(text)` se evalúa antes que cualquier otro paso (sin importar el estado); registra `[alert] CRISIS DETECTED - notify Mindora team`, pausa la sesión en `CRISIS_ESCALATED` y responde con el mensaje de contención y las líneas **123 / 106** (distinto dentro/fuera del horario L–V 7:00–18:00, Sáb 8:00–13:00, `America/Bogota`).
4. Marca el mensaje como leído.
5. **Comandos globales:** `reiniciar` o `cancelar` limpian la sesión y vuelven al menú principal. `menu`, `inicio` o `menu principal` también limpian la sesión y muestran el menú principal. `volver`, `atras` o `regresar` (o el botón/opción `Volver`) retroceden un paso usando el historial de la sesión.
6. **Menú principal dinámico (`MAIN_MENU`)** al entrar o reiniciar: consulta el usuario en `data/db.json` y muestra un resumen tipo dashboard (cita, pago, solicitud, convenio o estado de empresa) con opciones adaptadas al perfil:
   - **Usuario nuevo:** `Solicitar servicio` (pregunta `Empresa (convenio)` o `Por cuenta propia`) y `Cómo funciona`.
   - **Paciente activo (Flujo 1):** `Pagar mi cita` (Convenio B2B / Transferencia / Wompi / Enviar comprobante) y `Agendar o reprogramar` (regla de 12 h + horarios del terapeuta). Si tiene solicitud guardada, también `Ver mi solicitud`, `Cita y pagos` y `Actualizar datos`.
   - **Empleado B2B en lista de espera (Flujo 2):** `Continuar mi proceso` (autorización Ley 1581 si no existe + recolección de contexto).
   - **Solicitud enviada (`request_submitted`):** `Ver mi solicitud` (datos y estado), `Cita y pagos` (cita asignada, terapeuta y estado de pago) y `Actualizar datos` (edición real de la solicitud guardada).
   - **Lead B2B (`b2b_lead`):** `Ver estado` (handoff a operación) y `Cómo funciona`.
   - Al elegir `Empresa (convenio)` sin lista de espera activa, el usuario se registra como `b2b_lead` y pasa a `OPERATION_HANDOFF`; `Por cuenta propia` inicia el flujo B2C.
7. **Flujo conversacional "Datos Personales"** (sesión persistida por número `from` en `data/db.json`):
   - `AWAITING_POLICY` → autorización de tratamiento de datos (Mindora / VELANJO S.A.S., Ley 1581 de 2012): `Acepto` / `No acepto`. La aceptación se guarda por `waId` en `data/db.json`, así que no se vuelve a pedir en interacciones posteriores (incluido `CANCELAR`/`REINICIAR`). Si se retrocede hasta ese paso después de aceptar, se omite porque la autorización sigue vigente.
   - `ASK_CONVENIO` (lista) → `ASK_TERAPIA` (lista) → `ASK_NOMBRE` → `ASK_TIPO_DOC` (lista: Cédula, Cédula de Extranjería, Pasaporte) → `ASK_NUM_DOC` (Cédula/CE: 6-10 dígitos; Pasaporte: 5-15 alfanuméricos) → `ASK_FECHA_NAC` → `ASK_GENERO` (lista) → `ASK_CELULAR` (botones; "Otro número" pasa a `ASK_CELULAR_OTRO`) → `ASK_CORREO` → `ASK_PAIS` (lista de 10 países) → `CONFIRM_DATA`.
   - **Terapia para Niños y Adolescentes:** desde `ASK_NOMBRE` en adelante el formulario pide los datos del **acompañante o pariente** (se refleja en preguntas, resumen y en `datosDe` de la solicitud guardada). La fecha de nacimiento del acompañante o pariente debe corresponder a una persona mayor de edad (18+).
   - **Flujo de formulario web:** tras elegir la terapia, `CONFIRM_FORM_DATA` muestra un resumen con `Confirmar datos` / `Cambiar terapia` (también funciona `volver`). Al confirmar se genera el token de un solo uso y se envía el enlace de `/formulario`; la sesión queda en `WEB_FORM_PENDING`. La confirmación final del formulario la procesa `completeFormAndNotify`, que pasa la sesión a `WAITING_DAVID_MATCH` y envía el mensaje de recibido por WhatsApp.
   - `CONFIRM_DATA`: resumen con `Confirmar datos` (`confirm_data`), `Corregir` (`restart_form`) y `Volver`. Al confirmar se guarda la solicitud en `data/db.json` y el usuario pasa a `request_submitted` con `request.status = PENDING_REVIEW`; luego se limpia la sesión y se muestra el menú principal. Si la edición vino de `Actualizar datos`, se actualiza la solicitud existente sin duplicarla y se conserva el tipo de usuario (`active_patient`, etc.).
   - **Corrección de un solo campo:** `restart_form` abre `SELECT_EDIT_FIELD`, una lista con los 10 campos y su valor actual; al elegir uno se pregunta solo ese dato y se vuelve al resumen conservando el resto. El campo en edición se guarda en `session.editField` (no se persiste en `data`).
   - **Retroceder (`volver`, `atras`, `regresar` o `Volver`):** el historial guarda una instantánea del estado y los datos previos en `sessions[waId].history` (máx. 30 pasos). Al retroceder se restaura el paso anterior con sus datos ya ingresados, sin afectar solicitudes confirmadas ni autorizaciones de datos ya aceptadas. En el menú principal y en los submenús se ofrece `Volver` cuando el límite de WhatsApp lo permite; en pasos con 10 opciones (País y corrección de campo) o de texto libre se indica escribir `volver`. Estando en el menú principal, retroceder simplemente lo vuelve a mostrar.
   - Si el usuario envía texto libre en un paso de botones/lista (o interactivo en un paso de texto), el estado no avanza y se reenvía la pregunta correspondiente.
8. `image`/`document` fuera de sesión o en estados de pago del paciente → confirma comprobante de pago y vuelve al menú principal.
9. **Inactividad de sesión:** cada mensaje del usuario reinicia los temporizadores. Si no responde en **5 minutos**, el bot envía `¿Sigues ahí?` y reenvía el prompt/opciones actuales para que elija una opción o responda la última pregunta. Si no responde en **7 minutos** desde su último mensaje, envía un aviso de cierre, borra la sesión y vuelve al inicio del flujo (menú principal); no reprograma otro cierre hasta que el usuario vuelva a escribir. Los tiempos son configurables con `SESSION_INACTIVITY_REMINDER_MS` y `SESSION_INACTIVITY_CLOSE_MS`. Las sesiones en `CRISIS_ESCALATED` no se cierran ni reciben recordatorios automáticos por seguridad. El estado se guarda en `sessions[waId]` (`lastActivityAt`, `reminderSentAt`) y al reiniciar el servidor se reprograman las sesiones pendientes.

> El guardrail de crisis es un placeholder por palabras clave. **No** es triaje clínico y debe reemplazarse por revisión profesional supervisada.

## Base de datos JSON local

Todo el estado del bot vive en `data/db.json`, creado automáticamente desde `src/store/db.seed.json`:

- `users`: usuarios y su estado (`active_patient`, `b2b_waitlist`, `b2b_lead`, `request_submitted`) con terapeuta, cita y convenio.
- `sessions`: conversación en curso por `waId` (`state`, `data`, `editField`, `history` para navegación "volver", `lastActivityAt` y `reminderSentAt` para inactividad).
- `policyAcceptances`: fecha de aceptación de Ley 1581 por `waId`.
- `formTokens`: tokens de un solo uso del formulario privado, con `empresa`, `terapia`, `terapiaId`, expiración y uso.
- `submissions`: solicitudes confirmadas.

Las respuestas del formulario privado (datos personales y cuestionario de match) se guardan aparte en `data/private-forms.json`, fuera de `data/db.json`, las sesiones de WhatsApp y los logs.

El bot lee `data/db.json` en cada mensaje, así que puedes editarlo con el servidor encendido y el siguiente mensaje usará el nuevo estado. Para volver a los datos base:

```bash
npm run db:reset
```

### Probar desde un solo WhatsApp

1. Escribe `hola` desde tu WhatsApp al número del bot. Tu número quedará en los logs y en `sessions` dentro de `data/db.json`.
2. Para simular que ya eres paciente activo, edita `users` en `data/db.json` y crea/reemplaza tu registro con tu `waId`, por ejemplo:

```json
{
  "waId": "TU_NUMERO",
  "userType": "active_patient",
  "name": "Tu Nombre",
  "therapist": { "name": "Dra. Paula Rincón", "schedule": "Lunes a viernes 8:00 a.m. a 12:00 m." },
  "nextAppointment": {
    "id": "cita_demo",
    "date": "2026-12-28",
    "time": "09:00",
    "amountCOP": 150000,
    "status": "PENDING_PAYMENT"
  },
  "b2b": { "status": "NONE", "waitlist": false, "company": null }
}
```

3. Escribe `REINICIAR`, `CANCELAR` o `MENU` y verás el menú principal con `Pagar mi cita`, `Agendar o reprogramar` y el resumen de tu cita.
4. Para probar B2B cambia tu registro a `"userType": "b2b_waitlist"` con `"b2b": { "status": "ACTIVE", "waitlist": true, "company": "Empresa Demo S.A.S." }` y verás `Continuar mi proceso`.
5. Para volver a usuario nuevo elimina tu registro de `users` (o ejecuta `npm run db:reset`); verás `Solicitar servicio` y `Cómo funciona`.
6. En cualquier paso puedes escribir `volver` (o usar `Volver` cuando aparezca) para regresar al paso anterior sin perder los datos ya ingresados; `MENU` te lleva directo al menú principal.
7. Si dejas de responder, a los 90 segundos recibirás un recordatorio con las opciones actuales y a los 3 minutos la sesión se cerrará y volverás al inicio.

## Números de prueba (seed)

| Número (`waId`) | Escenario |
| --- | --- |
| `573001112233` | Paciente activo (Flujo 1): cita pendiente de pago y terapeuta asignado |
| `573002223344` | Paciente activo (Flujo 1): cita confirmada, sin pago pendiente |
| `573004445566` | Empleado B2B en lista de espera (Flujo 2): convenio empresarial activo |
| `573005556677` | Solicitud enviada (`request_submitted`): en revisión |
| `573006667788` | Lead B2B (`b2b_lead`): pendiente de validación por operación |
| Cualquier otro número | Usuario nuevo (Flujo 3 / validación de convenio B2B) |
| Cualquier número + mensaje de crisis (p. ej. "quiero morir") | Protocolo de crisis (`123` / `106`) |

## Solución de problemas

- **`401` / `code: 190` / `OAuthException` ("Authentication Error")**: el token de `WHATSAPP_TOKEN` es inválido o expiró. En los logs aparece `hint`; el subcódigo `463` significa sesión expirada.
  - Los tokens generados en **WhatsApp > API Setup** son temporales (24 h). Para producción usa un **token de usuario de sistema** (Business Manager > Usuarios del sistema) con permiso `whatsapp_business_messaging` y sin fecha de expiración.
  - Tras editar `.env`, **reinicia el servidor**: `node --watch` no recarga `.env`.
  - Al arrancar, el servicio consulta la Graph API y registra `[whatsapp] Credentials OK` o `Startup credential check failed` con el motivo.
- **`401` / `Invalid signature` en POST**: revisa `APP_SECRET` (32 hex de App settings > Basic) y que no haya expirado/rotado sin actualizar `.env`.
- Si el token expira con el servicio corriendo, los mensajes entrantes recibidos durante ese periodo se pierden (el webhook ya respondió `200` y Meta no reintenta). Renueva el token y reinicia.

## Próximos pasos (`TODO:` en el código)

- [ ] Base de datos real (Supabase / PostgreSQL): reemplazar el mock JSON local (`data/db.json`) para estado de conversación, dedupe y cola de espera humana multi-instancia.
- [ ] LLM con respuestas aprobadas de la base de conocimiento + detección de crisis supervisada.
- [ ] Google Calendar (agendamiento) y Wompi / validador de comprobantes.
