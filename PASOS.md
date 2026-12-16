# Cómo poner Luma Studio en línea: paso a paso

Tiempo estimado: 1 a 2 días de trabajo (sin contar las verificaciones de cuentas de pago, que pueden tardar). Los nombres de los menús de cada sitio cambian de vez en cuando; si algo no está donde digo, busca la palabra clave en negritas.

## Lo que necesitas tener a la mano
Correo del negocio, datos fiscales/bancarios para las pasarelas de pago, tarjeta para hosting y servicios, y tu dominio (por ejemplo `lumastudio.mx`).

---

## Paso 1. Sube el código a GitHub
1. Crea cuenta en **github.com** y un repositorio **privado** llamado `luma-studio`.
2. Descomprime el zip en tu computadora. Entra al repositorio → **Add file → Upload files** y arrastra todo el contenido de la carpeta `luma-app` (no la carpeta en sí).
3. Confirma que NO subiste ningún archivo `.env` (el zip no lo trae).

## Paso 2. Hosting en Railway
1. Entra a **railway.com**, crea cuenta con GitHub.
2. **New Project → Deploy from GitHub repo** → elige `luma-studio`. Detecta el `Dockerfile` solo. El primer despliegue fallará hasta que pongas las variables; es normal.
3. En el mismo proyecto: **New → Database → PostgreSQL**.
4. Abre el servicio de la app → **Variables** y agrega (una por una):

| Variable | Valor |
|---|---|
| `APP_URL` | `https://app.lumastudio.mx` (tu dominio final, con https) |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (referencia al Postgres del proyecto) |
| `ADMIN_EMAILS` | tu correo (y el de quien administre) |
| `NODE_ENV` | `production` |
| `TRUSTED_PROXY_HOPS` | `1` |

5. En **Settings → Networking → Custom Domain** agrega `app.lumastudio.mx`; Railway te muestra un registro CNAME que debes crear en tu DNS (Paso 4).
6. En **Settings → Deploy**, pon **Healthcheck Path** = `/healthz`.
7. Redespliega. Cuando abra `https://app.lumastudio.mx` verás la app. Las migraciones de la base de datos corren solas al arrancar.

## Paso 3. Fotos (Cloudflare R2)
1. En **dash.cloudflare.com → R2 → Create bucket** (nombre `luma-photos`, déjalo privado).
2. **Manage R2 API Tokens → Create API token** con permiso *Object Read & Write* sobre ese bucket. Copia Access Key ID, Secret y el endpoint (`https://<id>.r2.cloudflarestorage.com`).
3. En Railway agrega: `S3_BUCKET=luma-photos`, `S3_ENDPOINT=<el endpoint>`, `S3_REGION=auto`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`.

## Paso 4. Dominio y firewall (Cloudflare)
1. Agrega tu dominio a Cloudflare (**Add a site**, plan gratis) y cambia los nameservers en tu registrador.
2. **DNS → Add record**: tipo CNAME, nombre `app`, destino el que dio Railway.
3. SSL/TLS → modo **Full (strict)**. Activa **Always Use HTTPS**.
4. Si dejas el registro con la nube naranja (proxy), cambia `TRUSTED_PROXY_HOPS` a `2` y verifica después de tu primer inicio de sesión que la IP guardada en la tabla `audit_log` es la tuya y no la de Cloudflare.
5. **Security → WAF → Rate limiting rules**: limita `/api/auth/*` a unas 20 peticiones por minuto por IP. No bloquees `/api/webhooks/*`.

## Paso 5. Correos (Resend)
1. **resend.com** → crea cuenta → **Domains → Add domain** y crea los registros DNS que pide (en Cloudflare).
2. **API Keys → Create** y en Railway: `RESEND_API_KEY=...` y `MAIL_FROM=Luma Studio <hola@lumastudio.mx>`.
3. Sin este paso nadie recibe el correo de confirmación y no podrá registrarse.

## Paso 6. Tu primer ingreso
1. Abre la app → pestaña **Plan** → *Sign in or create account* → regístrate con el correo que pusiste en `ADMIN_EMAILS`.
2. Confirma con el correo que te llega. Ya eres administradora.
3. Entra a `https://app.lumastudio.mx/#admin` y carga maestros, salas, tipos de clase, horarios, planes con precio y datos del estudio.

## Paso 7. Pagos (empieza en modo prueba)
Cada método aparece en la app solo cuando sus variables están puestas. Usa primero claves de **prueba**, haz una compra, y luego cambia a las reales.

**Stripe** (tarjetas, Apple Pay, Google Pay, OXXO, SPEI)
1. **stripe.com** → crea cuenta México y completa la verificación del negocio.
2. **Settings → Payment methods**: activa tarjetas, Apple Pay, Google Pay, OXXO y SPEI.
3. **Developers → API keys**: copia la *Secret key* → `STRIPE_SECRET_KEY`.
4. **Developers → Webhooks → Add endpoint**: URL `https://app.lumastudio.mx/api/webhooks/stripe`, eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. Copia el *Signing secret* → `STRIPE_WEBHOOK_SECRET`.

**Mercado Pago**
1. **mercadopago.com.mx/developers** → **Tus integraciones → Crear aplicación** (Checkout Pro).
2. Credenciales → copia el *Access Token* → `MP_ACCESS_TOKEN`.
3. **Webhooks → Configurar notificaciones**: URL `https://app.lumastudio.mx/api/webhooks/mercadopago`, evento **Pagos**. Copia la *clave secreta* → `MP_WEBHOOK_SECRET`.

**PayPal**
1. **developer.paypal.com → Apps & Credentials**, empieza en *Sandbox* y crea una app.
2. `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET`, `PAYPAL_ENV=sandbox` (luego `live`).
3. En la app → **Webhooks → Add**: URL `https://app.lumastudio.mx/api/webhooks/paypal`, eventos `PAYMENT.CAPTURE.COMPLETED` y `PAYMENT.CAPTURE.DENIED`. Copia el *Webhook ID* → `PAYPAL_WEBHOOK_ID`.
4. PayPal acepta pesos mexicanos solo para cuentas de México: pruébalo con tu cuenta antes de ofrecerlo.

**Prueba de cada método:** elige un plan → paga → regresa a la app. En unos segundos el plan debe aparecer activo. Si no, revisa en el panel del proveedor que el webhook llegó (marca 200).

## Paso 8. Asistente de IA
1. **console.anthropic.com** → crea cuenta → **API keys → Create key**.
2. En **Billing/Limits** carga saldo y **fija un límite de gasto mensual** (empieza con uno bajo).
3. En Railway: `ANTHROPIC_API_KEY=sk-ant-...`. Opcionales: `ASSISTANT_MODEL` (por defecto `claude-haiku-5-5`, rápido y barato) y `ASSISTANT_DAILY_LIMIT` (por defecto 1500 preguntas al día entre todos).
4. Redespliega. Aparece el botón **Ask Luma** en la app. Pruébalo: "¿qué clases hay mañana?", "¿qué plan me conviene?", "¿cuáles son mis reservas?".
5. El costo depende del uso y del modelo; consulta la página de precios de Anthropic y revisa el consumo la primera semana.

## Paso 9. Antes de invitar a clientes
- [ ] Aviso de privacidad y términos (menciona que las preguntas al asistente se procesan con un proveedor de IA). Un abogado o plantilla LFPDPPP.
- [ ] Respaldos automáticos del Postgres activados en Railway.
- [ ] Prueba completa desde tu celular: instalar la app (Compartir → Añadir a pantalla de inicio), registrarte, reservar, pagar, cancelar.
- [ ] Un pago pequeño real con cada método, y reembolso de prueba desde el panel del proveedor.
- [ ] Revisa `audit_log` y los logs de Railway tras la primera semana.

## Paso 10. App Store y Play Store (después de lanzar la web)
1. Cuentas: **Apple Developer** (99 USD/año) y **Google Play Console** (25 USD, una vez).
2. Empaqueta con Capacitor (comandos en `README.md`).
3. Antes de enviar hace falta: **borrar cuenta desde la app** (Apple y Google lo exigen; aún no existe, pídemelo), **Sign in with Apple** configurado, y algo más que una página envuelta (notificaciones push).
4. Prepara capturas, descripción, política de privacidad y la URL de soporte.

---

## Lo que no pude comprobar yo
- Ninguna pasarela con credenciales reales (probé la lógica con firmas simuladas); haz las compras de prueba del Paso 7.
- Google y Apple login contra sus servicios reales.
- El despliegue en Railway y Cloudflare (los pasos son los estándar, pero las pantallas cambian).
- La respuesta del asistente con Claude real (probé herramientas y límites con un Claude simulado; la pantalla con una respuesta simulada).
