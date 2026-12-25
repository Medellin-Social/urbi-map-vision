# Correo transaccional (reset de contraseña, link de ingreso, avisos)

Sin un transporte configurado **ningún correo sale**: ni «Olvidé mi contraseña», ni el link de ingreso
(`/login` → «Recibir un link de ingreso por correo»), ni los avisos a agentes y al equipo. En producción
eso deja un `ERROR … EMAIL NO ENVIADO` en el log (ya no se imprime el link). En DEV/local el correo se
imprime en el log como «[EMAIL STUB]» para poder probar flujos sin bandeja.

`api/utils/email.py` elige el transporte en este orden:

| # | Transporte | Variables en Social-api (Railway) | Notas |
|---|---|---|---|
| 1 | GHL | `EMAIL_TRANSPORT=ghl`, `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID`, `GHL_EMAIL_FROM` | Requiere dominio autenticado en GHL. Si GHL rechaza, cae al 2 y 3. |
| 2 | API de Gmail (HTTPS) | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `GMAIL_SENDER` | **El código ya está.** Funciona en cualquier plan de Railway. Sale desde esa cuenta de Gmail. |
| 3 | SMTP | `SMTP_USER`, `SMTP_PASS` (clave de aplicación), opc. `SMTP_HOST`, `SMTP_PORT`, `EMAIL_FROM` | Railway **bloquea SMTP en el plan Hobby** (solo Pro). |

## Activar la API de Gmail (opción 2)

`GOOGLE_CLIENT_ID` ya está puesto (es el mismo cliente del botón «Continuar con Google»). Faltan tres
variables que hoy existen **vacías**: `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN` y `GMAIL_SENDER`.

1. Google Cloud Console (mismo proyecto): activar **Gmail API**.
2. Credenciales → el cliente OAuth «Aplicación web» → agregar el URI de redirección `http://localhost:8765/`.
3. Pantalla de consentimiento → estado **«En producción»**. En «Prueba» el refresh token vence a los 7 días
   y los correos dejan de salir otra vez sin avisar.
4. En tu computador (PowerShell), con el ID y el secreto del cliente en variables de esa ventana:
   `python scripts/gmail_refresh_token.py --login-hint <correo remitente> --railway-env production`
   (instrucciones al inicio del archivo). Abre el navegador para que autorices y **guarda
   `GMAIL_SENDER`, `GOOGLE_REFRESH_TOKEN` y `GOOGLE_CLIENT_SECRET` directo en Social-api** con la CLI de
   Railway, con un solo redeploy y sin imprimir el token. Sin `--railway-env` imprime los valores para
   pegarlos a mano en Railway → Social-api → Variables.
5. Repetir con `--railway-env "Medellin social DEV"` si quieres correo real también en DEV (hoy allí los
   correos solo se imprimen en el log).
6. Probar: `/login` → «Recibir un link de ingreso por correo» con tu correo. Debe llegar en segundos.

Los valores van **solo** en Railway. Nunca en un archivo del repo.

## Primer acceso del admin

La cuenta admin (`ADMIN_EMAIL`) no puede registrarse con contraseña ni entrar con Google: solo entra por el
link al correo. Con el correo funcionando: `/login` → «Recibir un link de ingreso por correo» → abrir el
link → ya dentro, «¿Olvidaste tu contraseña?» para crear la contraseña que piden aprobar/suspender agentes.
