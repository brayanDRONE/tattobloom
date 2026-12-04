# tattoo bloom · ficha de antecedentes

Automatización de formulario de consentimiento informado.

Aplicación web independiente para recopilar antecedentes antes de un tatuaje, obtener dos aceptaciones y enviar a la profesional un PDF mediante Resend. La bienvenida y el formulario usan los recursos proporcionados en la carpeta `images`.

## Requisitos

- Node.js 20 o posterior.
- Upstash Redis para almacenar temporalmente los enlaces en Vercel.
- Una cuenta de Resend con una API key, un dominio remitente verificado y una dirección profesional receptora.
- Un proveedor de despliegue que permita variables de entorno y HTTPS.

## Instalación y configuración local

```powershell
npm install
Copy-Item .env.example .env
```

Edita `.env` localmente. No subas ese archivo ni compartas sus secretos. Genera un secreto aleatorio con:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Configura estas variables:

| Variable | Uso |
| --- | --- |
| `ADMIN_PASSWORD` | Contraseña exclusiva del panel; mínimo 12 caracteres. |
| `APP_SECRET` | Secreto aleatorio de al menos 32 caracteres para firmar la sesión del panel. |
| `PUBLIC_BASE_URL` | URL base exacta de la aplicación; en producción debe usar HTTPS. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Credenciales REST de Upstash Redis, necesarias en producción para conservar enlaces y limitar intentos entre ejecuciones. |
| `BRAND_NAME` | Nombre público. Actualmente: `tattoo bloom`. |
| `LINK_TTL_DAYS` | Duración de enlaces en días, de 1 a 30; por defecto 7. |
| `LEGAL_TEXT_APPROVED` | `true` para habilitar los textos de consentimiento y tratamiento de datos proporcionados y aprobados por la profesional. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` | Conexión a Resend: host `smtp.resend.com`, puerto `465`, `true`, usuario `resend` y API key como contraseña, respectivamente. |
| `EMAIL_FROM`, `EMAIL_TO` | Dirección remitente autorizada y correo profesional receptor. |
| `PORT`, `NODE_ENV` | Puerto (por defecto 3000) y entorno; usa `NODE_ENV=production` al desplegar. |

En Resend, coloca la API key solo en `SMTP_PASS`; usa `SMTP_USER=resend`, `SMTP_HOST=smtp.resend.com`, `SMTP_PORT=465` y `SMTP_SECURE=true`. Configura `EMAIL_FROM` y `EMAIL_TO` por separado. El remitente `onboarding@resend.dev` sirve para pruebas limitadas a la dirección autorizada por Resend; para uso real verifica un dominio y usa un remitente de ese dominio. Consulta la [documentación SMTP de Resend](https://resend.com/docs/send-with-smtp). El puerto 465 con `SMTP_SECURE=true` utiliza TLS implícito. Si se configura STARTTLS, en producción la conexión exige TLS.

El servicio disponible es `tatto`. La profesional ingresa el nombre en el panel para personalizar el enlace. El identificador de ficha se genera aleatoriamente por enlace: no es un identificador permanente de la persona ni permite vincular visitas diferentes sin guardar datos.

En el panel, Catalina también puede ingresar el RUT y teléfono de la clienta de forma opcional. Para WhatsApp, acepta celulares chilenos de nueve dígitos o números internacionales con `+` y código de país. Tras crear el enlace puede copiarlo o abrir WhatsApp; si no indicó teléfono, puede elegir el contacto allí. El RUT y el teléfono se incluyen en el PDF cuando se proporcionan.

Los textos proporcionados por la profesional están en `intake.js`; ella confirmó su aprobación. Antes del uso real, revísalos junto con las prácticas de privacidad aplicables y establece `LEGAL_TEXT_APPROVED=true`. Cambiar el texto genera automáticamente otra versión del consentimiento. La aplicación no garantiza cumplimiento legal. El panel y el servidor bloquean los enlaces y envíos reales mientras falte la configuración.

Si actualizas una instalación anterior, `SERVICES`, `CONSENT_TEXT` y `PRIVACY_NOTICE` ya no controlan este formulario. Configura los valores nuevos indicados arriba y reinicia el servidor. Los enlaces anteriores dejan de funcionar al reiniciar.

El PDF incluye las respuestas y observaciones, ambas aceptaciones, los textos aceptados, la fecha y hora UTC de recepción/aceptación, la versión y el identificador de ficha. Es el comprobante enviado por correo; la aplicación no tiene una ficha persistente ni un sistema de seguimiento de clientas.

## Ejecutar y probar

```powershell
npm run dev
```

Abre `http://localhost:3000/admin` para el panel. La página `/demo` permite probar el recorrido con datos ficticios; no crea enlaces, guarda respuestas ni manda correos. Para verificaciones automatizadas:

```powershell
npm test
```

La bienvenida muestra `public\fondo-bienvenida-ida-vuelta.mp4`, generado a partir de los primeros seis segundos de `images\fondo_bienvenida.mp4` con el recorrido inverso a la misma velocidad. El formulario usa `images\fondo_formulario.mp4`. Los archivos `public\fondo-bienvenida.jpg` y `public\fondo-formulario.jpg` son imágenes alternativas extraídas de los respectivos videos para cuando no se reproducen. Los videos son decorativos y sin sonido. Si el dispositivo solicita movimiento reducido, no se reproducen automáticamente. Incluye estos archivos al desplegar.

En pantallas móviles, el video de bienvenida cubre toda la pantalla sin bordes difuminados. Según la proporción del dispositivo, se recortan sus bordes.

## Despliegue en Vercel

1. Importa este repositorio en Vercel y selecciona el preset **Express**. La aplicación se despliega como una función de Vercel y no requiere comando de build.
2. Desde el Marketplace de Vercel, agrega **Upstash for Redis** al proyecto y crea o conecta una base Redis. La integración configura `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`.
3. En **Settings → Environment Variables**, configura las variables requeridas de la tabla anterior. Para Resend usa su API key únicamente en `SMTP_PASS`; no la pegues en el código ni en GitHub. Establece `PUBLIC_BASE_URL` en el dominio HTTPS de producción.
4. Genera un valor único y aleatorio para `APP_SECRET` y establece una contraseña fuerte para `ADMIN_PASSWORD`. Marca `LEGAL_TEXT_APPROVED=true` solo después de confirmar los textos.
5. Redepliega tras agregar o cambiar variables de entorno. Prueba el panel, la creación/expiración de enlaces y la recepción de PDF con datos ficticios antes del uso profesional.
6. Excluye las rutas `/form/*` de analítica y evita que cualquier proveedor de logs conserve los tokens de esas URL. Nunca registres cuerpos de solicitudes, cookies ni respuestas.

## Datos, enlaces y límites operativos

- En producción, Upstash Redis conserva temporalmente el nombre, RUT y teléfono opcionales, el servicio y el identificador aleatorio asociados a cada enlace; no guarda las respuestas del formulario. Esos metadatos se eliminan un día después del vencimiento. Los enlaces caducan y se consumen al enviar correctamente. En desarrollo local se usa memoria y los enlaces se pierden al reiniciar.
- Las respuestas se validan en servidor, se convierten en PDF y se transmiten al correo configurado. No se escriben en disco ni se registran por la aplicación. El proveedor SMTP y el buzón receptor pueden conservar el mensaje y el adjunto; protégelos según corresponda.
- La clienta mantiene sus respuestas en la página si falla el envío para poder reintentar. No se retienen en el servidor ante el fallo.
- El token es un secreto de acceso mientras el enlace esté activo. Compártelo solo con la clienta correspondiente y configura los registros del proxy para no retenerlo.
- Las respuestas incluyen información sensible. Despliega solo sobre HTTPS, limita el acceso a la cuenta profesional y revisa las prácticas de retención del correo y del proveedor.
- La demostración no es un consentimiento, no representa una evaluación clínica y no conserva ni transmite los datos ficticios.
