# Luma Studio

App de reservas para Luma Studio (Hot Pilates, Barre, Mat y funcional): horario, reservas, lista de espera, planes y créditos, Luma Club y panel del estudio (`#admin`). Funciona como web app instalable (PWA) y queda lista para empaquetarse en App Store y Play Store.

**Stack:** React + Vite (cliente), Koa + tRPC (servidor), Postgres, fotos en cualquier almacenamiento compatible con S3 (Cloudflare R2 recomendado). Un solo contenedor Docker.

## Arranque local

```bash
pnpm install
cp .env.example .env            # y ajusta los valores
createdb luma && export DATABASE_URL=postgres://localhost/luma
pnpm migrate
pnpm dev                        # web en http://localhost:5173, API en :3000
pnpm test                       # 29 pruebas de seguridad y pagos (necesita DATABASE_URL migrada)
```

Sin `RESEND_API_KEY` los correos (confirmación, recuperación) se imprimen en la consola del servidor. Sin `S3_BUCKET` las fotos se guardan en `./.uploads`.

## Despliegue (Railway, Render o Fly.io)

1. Crea un Postgres administrado y un bucket (R2/S3).
2. Despliega este repositorio con el `Dockerfile` (aplica las migraciones al arrancar y expone `/healthz`).
3. Define las variables de `.env.example` en el panel del host (nunca en el repositorio). Obligatorias en producción: `APP_URL` (https), `DATABASE_URL`, `ADMIN_EMAILS`.
4. Apunta tu dominio al servicio. **HTTPS es obligatorio** (cookies seguras y HSTS).
5. Entra con un correo de `ADMIN_EMAILS` y agrega al resto del equipo en Staff.

Una sola instancia es suficiente para empezar. Para varias instancias, mueve el limitador de `src/server/rateLimit.ts` a Redis (misma firma).

## Cobros

Todos los pagos usan la página alojada del proveedor: **ningún dato de tarjeta toca tu servidor** (cumplimiento PCI más simple) y no corre ningún script de terceros en tu dominio. Un método aparece en la app solo si sus variables están configuradas. El monto siempre se calcula en el servidor; el plan se activa solo cuando llega el webhook firmado (o el retorno de PayPal capturado por el servidor), con el monto verificado.

| Método | Qué cubre | Configuración |
|---|---|---|
| **Stripe** | Tarjetas, **Apple Pay**, **Google Pay**, OXXO, SPEI | Activa los métodos en Dashboard → Métodos de pago. Webhook a `APP_URL/api/webhooks/stripe` con eventos `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`. |
| **Mercado Pago** | Tarjetas, saldo MP, meses sin intereses, efectivo | Credenciales de producción. Webhook a `APP_URL/api/webhooks/mercadopago` (tema *Pagos*) y clave secreta de firma. |
| **PayPal** | Cuenta PayPal | App REST. Webhook a `APP_URL/api/webhooks/paypal` con `PAYMENT.CAPTURE.COMPLETED` y `PAYMENT.CAPTURE.DENIED`. PayPal acepta MXN solo para cuentas mexicanas: pruébalo en sandbox con tu cuenta antes de lanzar. |

Apple Pay y Google Pay son **métodos de pago dentro de Stripe**, no compras in-app de Apple/Google. Las clases son un servicio presencial, así que las reglas de las tiendas permiten cobrar con pasarelas externas (sin la comisión de 30%); confírmalo con las guías vigentes de Apple (3.1.3(e)) y Google antes de publicar.

Transferencia y efectivo siguen funcionando: reception confirma el pago en el panel.

## Asistente de IA

Botón flotante **Ask Luma** en la app de los miembros, impulsado por Claude (API de Anthropic). Contesta dudas de horarios, maestros, planes, precios y reglas, y consulta las reservas y el plan **del propio usuario**. Se activa solo si defines `ANTHROPIC_API_KEY`.

- Es de **solo lectura**: no reserva, cancela ni cobra. Explica cómo hacerlo en la app y da el contacto de recepción.
- Las herramientas usan la misma API de la app con la sesión del usuario; el modelo nunca elige de quién son los datos.
- Límites: 8 preguntas/hora por visitante sin cuenta, 40 por miembro, y un tope diario global (`ASSISTANT_DAILY_LIMIT`) para acotar el gasto.
- No guarda las conversaciones (solo registra que hubo una pregunta). Los mensajes sí se envían a Anthropic para generar la respuesta: menciónalo en tu aviso de privacidad.
- Para cambiarle el tono o las reglas, edita `systemPrompt()` en `src/server/assistant.ts`.

## Seguridad incluida

- Contraseñas con scrypt, bloqueo por intentos (cuenta e IP), mensajes que no revelan si un correo existe, confirmación de correo obligatoria.
- Sesiones en Postgres (solo se guarda el hash), cookie `__Host-` HttpOnly + Secure + SameSite, expiración por inactividad y absoluta; cambiar o recuperar la contraseña cierra las demás sesiones.
- Google y Apple con PKCE/state/nonce y validación de firma del token. Una cuenta prellenada por un atacante pierde su contraseña cuando el dueño real entra con Google/Apple.
- CSRF: toda petición que cambia datos debe venir de tu propio origen.
- CSP estricta, HSTS, `frame-ancestors 'none'`, `nosniff`, respuestas de API sin caché.
- Webhooks con firma verificada, idempotentes, montos y moneda contra el precio del servidor, aviso de doble cobro.
- Fotos: solo administradores, tipo real verificado por contenido, máximo 8 MB, sin rutas arbitrarias.
- Bitácora `audit_log` de inicios de sesión, cambios de contraseña, pagos y subidas.
- Errores 5xx sin detalles internos (solo una referencia).

## Pendiente antes de abrir al público

- Reembolsos: se hacen en el panel del proveedor (la app marca y avisa los dobles cobros, pero no reembolsa sola).
- Aviso de privacidad y términos (México, LFPDPPP) enlazados en el registro.
- Copias de seguridad automáticas de Postgres y monitoreo de errores.
- Botones oficiales de "Continuar con Google/Apple" (hoy son botones de texto) y rotar la clave de Apple cuando corresponda.
- Los miembros creados en el prototipo con el login anterior no se enlazan solos: el primer inicio de sesión crea un perfil nuevo.

## App Store y Play Store

La PWA ya es instalable. Para las tiendas, empaqueta la misma web con [Capacitor](https://capacitorjs.com):

```bash
pnpm add @capacitor/core @capacitor/cli && npx cap init Luma mx.lumastudio.app --web-dir dist
pnpm add @capacitor/ios @capacitor/android && npx cap add ios && npx cap add android
```

Apunta `server.url` de Capacitor a tu `APP_URL` para que la app use el mismo servidor y cookies. Apple exige **Sign in with Apple** si ofreces Google, y que la app aporte más que un sitio envuelto (notificaciones push, Wallet, check-in). Necesitas cuenta de Apple Developer (99 USD/año) y de Google Play (25 USD, una vez).
