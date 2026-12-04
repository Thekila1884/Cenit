# Cenit · Gestión de tickets

Base de la aplicación multiusuario de Cenit. La maqueta anterior se conserva en `Cenit · Gestión de tickets.html`; la aplicación nueva se inicia desde `index.html`.

## Arquitectura

- Vite + TypeScript para la aplicación web.
- Firebase Authentication para inicio de sesión con correo y contraseña.
- Cloud Firestore para perfiles, tickets y comentarios.
- Supabase Storage para adjuntos privados al crear tickets y en conversaciones (hasta 5 por envío y 20 MB cada uno), incluidas imágenes y videos; las rutas de Vercel validan el usuario y el acceso al ticket antes de emitir enlaces temporales.
- Rutas serverless de Vercel con Firebase Admin SDK para invitaciones y reportes; Resend envía correos de soporte y ventas.
- Un claim `platformAdmin` independiente del rol del tenant protege la gestión global de empresas.
- Los ID nuevos de empresa tienen 4 dígitos (incluyendo ceros iniciales); se conservan y aceptan los ID antiguos de 10 dígitos. Los custom claims y reglas de Firestore aíslan cada empresa.
- Las reglas de Firestore son la autoridad de acceso; ocultar acciones en la interfaz no constituye autorización.

Los roles son `user` (solicitante), `agent` y `admin`. No hay registro público. La empresa se asigna al perfil y a los custom claims; el ID escrito en el login debe coincidir con esa asignación.

La navegación usa rutas con enlaces directos: `#/tickets/mine`, `#/tickets/all`, `#/admin/users`, `#/admin/reports`, `#/admin/error-reports`, `#/platform/companies`, `#/admin/settings` y `#/inventory`. Las notificaciones incluyen **Ver** para abrir la solicitud o el reporte relacionado. Al reportar un error, la aplicación puede adjuntar los errores recientes de consola después de mostrarlos y permitir revisarlos; credenciales y tokens detectados se ocultan. El menú muestra una sola sección **Información**, con pestañas para el resumen de operación, los registros de errores y el formulario para reportar errores; **Ajustes**, **Usuarios** y **Empresas** están agrupados bajo **Configuración**. La ruta de empresas solo se muestra a una cuenta administradora con el claim de plataforma perteneciente a la empresa `2391046346`; el servidor valida el mismo ID antes de permitir operaciones.

## Configuración de tickets

Los administradores pueden configurar desde **Configuración** las categorías, tipos y fallas disponibles en el formulario de tickets. Cada falla tiene su propio campo y permite asignar una persona responsable. En **Flujo de tickets** pueden asociarse uno o más equipos a cada falla; si no se asigna una persona, el equipo configurado recibe el ticket. Las secciones **Clasificación de tickets** y **Flujo de tickets** se pueden expandir y contraer. Las reglas asignan automáticamente los tickets nuevos; el personal de soporte puede ajustar después varios responsables desde el detalle del ticket. También puede vincular el ticket a un activo del inventario buscando por etiqueta, nombre o serie, o escaneando su QR. El vínculo queda guardado en el ticket y aparece en el expediente del equipo. Los nuevos tickets reciben un consecutivo independiente por empresa, con sus iniciales y seis dígitos (por ejemplo, `VSA-000001`); los registros anteriores conservan su identificador existente. Las opciones se guardan por empresa en `companySettings/{companyId}`; por ejemplo, `Periféricos → Mouse → Dañado / Sin batería / No funciona`. Los demás usuarios de la misma empresa pueden seleccionar esas opciones al crear tickets. El campo visible **Asunto** conserva el nombre interno `title` para no afectar los tickets existentes.

## Inventario de TI

El inventario se actualiza en tiempo real por empresa. Administradores y agentes pueden registrar equipos, clasificarlos, ubicarlos, asignar responsables, actualizar su estado y guardar mantenimientos o revisiones. Al registrar o editar un equipo, se puede marcar **Generar y mostrar el QR al guardar**; el botón **Escanear QR** permite localizarlo con la cámara. El expediente del activo muestra los tickets vinculados; los solicitantes solo consultan los tickets propios y el personal de soporte los de su empresa. Las categorías pueden definir hasta 20 especificaciones individuales de tipo texto, número, fecha o casilla, y cada equipo puede guardar hasta 30 valores personalizados. La ficha conserva una bitácora inmutable de cambios y actividades; las categorías mantienen su propia bitácora de creación y edición. Los usuarios solicitantes solo ven los equipos asignados a su cuenta. Los activos retirados o extraviados se conservan para mantener el historial.

## Desarrollo local

Requiere Node.js 24 para la aplicación y las herramientas de desarrollo. Cloud Functions usa Node.js 22.

1. Crea un proyecto Firebase y habilita Authentication con proveedor de correo/contraseña y Firestore. Crea también un proyecto Supabase y un bucket privado llamado `ticket-attachments`, con límite de 20 MB y los tipos MIME admitidos por la interfaz.
2. Copia `.env.example` a `.env` y completa Firebase y Supabase: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPABASE_STORAGE_BUCKET` y `SUPABASE_SERVICE_ROLE_KEY`. La clave `SUPABASE_SERVICE_ROLE_KEY` solo se usa en servidor y nunca debe tener prefijo `VITE_`. Configura localmente `GOOGLE_APPLICATION_CREDENTIALS` para que apunte al archivo de cuenta de servicio ignorado por Git.
3. Instala dependencias e inicia Vercel localmente para disponer de los endpoints `/api` que verifican la sesión y el estado de la empresa:

   ```sh
   npm install
   vercel dev
   ```

   `npm run dev` inicia solo Vite; no sirve los endpoints necesarios para iniciar sesión.

4. Descarga una cuenta de servicio desde Firebase y guárdala localmente en `secrets/firebase-admin-service-account.json`; no la compartas ni la subas al repositorio.
5. Inicializa o migra la empresa existente:

   ```sh
   npm run bootstrap-company -- "Vendors, S.A."
   ```

   El script asigna un ID único de 4 dígitos si la empresa todavía no tiene uno; respeta los ID de 10 dígitos existentes, agrega `companyId` a los perfiles/tickets/reportes actuales y actualiza los custom claims. El ID se muestra en **Usuarios** para que se lo compartas al equipo.

6. Despliega las reglas e índices de Firestore:

   ```sh
   npm run deploy:rules
   ```

   Los adjuntos se cargan a Supabase con enlaces temporales emitidos después de verificar en el servidor que la cuenta esté activa y tenga acceso al ticket.

7. Ejecuta las pruebas de aislamiento y autorización de Firestore con el emulador:

   ```sh
   npm run test:rules
   ```

Las cabeceras HTTP de seguridad se definen en `vercel.json`. El MFA TOTP de administradores se verifica en las API administrativas, incluida la gestión global de empresas y las Cloud Functions callable de invitación; las rutas administrativas también comprueban que la sesión no haya sido revocada. Los secretos TOTP se almacenan cifrados y no se requiere Identity Platform. Configura `MFA_ENCRYPTION_KEY` en los entornos de Vercel como una clave aleatoria de 32 bytes codificada en Base64 (se puede generar localmente con `openssl rand -base64 32`). No guardes esa clave en el repositorio; consérvala estable y con una copia de respaldo segura. Si se pierde, soporte debe restablecer los factores para permitir un nuevo enrolamiento. Antes de desplegar las reglas que exigen MFA, publica primero el cliente y la API; el enrolamiento requiere correo verificado y reautenticación con contraseña. Las pruebas criptográficas y del control de plataforma se ejecutan con `node --test tests/admin-mfa.test.mjs tests/platform-auth.test.mjs`.

Para registrar otra empresa y su primer administrador, usa el script local con cuenta de servicio. Genera un ID único de 4 dígitos, crea la empresa y guarda el enlace de configuración de contraseña en `secrets/`:

```sh
npm run create-company-admin -- "Nombre de empresa" admin@empresa.com "Nombre del administrador"
```

Los administradores creados desde **Usuarios** solo pueden invitar personas a su propia empresa.

## Gestión de empresas

Un administrador de plataforma puede asignarse desde una cuenta de Firebase existente, activa y administradora de la empresa `Vendors, S.A.`:

```sh
npm run set-platform-admin -- admin@vendedores.site
```

El script asigna el custom claim `platformAdmin` y marca la empresa Vendors como propietaria de la plataforma, para impedir que se pause o elimine accidentalmente. La persona debe cerrar sesión e ingresar nuevamente. Guarda la cuenta de servicio y sus credenciales solo localmente.

Desde **Empresas**, esa cuenta puede crear una empresa y enviar una invitación al correo del administrador inicial, pausar/reactivar la suscripción o marcar una empresa como eliminada. El módulo **Prueba de notificaciones** envía ejemplos de los cinco eventos únicamente al correo de la cuenta de plataforma, sin avisar a usuarios ni guardar los archivos adjuntos; acepta hasta 5 archivos y 2 MiB en total. Cada empresa nueva recibe un ID único de 4 dígitos, conservando ceros iniciales (por ejemplo, `0427`). Pausar o eliminar bloquea el acceso de todos sus usuarios; eliminar es lógico y conserva tickets, perfiles y reportes. Las empresas eliminadas no se pueden reactivar. Cada inicio de sesión sincroniza los custom claims con el perfil vigente y rechaza empresas pausadas/eliminadas. El endpoint de sincronización y la gestión global requieren desplegar Vercel junto con la aplicación.

## Invitaciones

Desde **Configuración → Usuarios**, un administrador puede filtrar el directorio por nombre, correo, estado, rol o departamento; reactivar cuentas inactivas y descargar el histórico de la empresa en CSV, incluida la última conexión registrada por Firebase Authentication. También puede invitar personas únicamente a su propia empresa. Las rutas de Vercel validan el token de Firebase, rol y `companyId`; la invitación crea la cuenta y envía el correo mediante Resend. El archivo de histórico incluye estado, fechas de creación, última desactivación, reactivación y conexión.

En **Configuración → Departamentos**, los administradores definen el catálogo de su empresa con un campo independiente para cada departamento. Ese catálogo se usa al invitar usuarios y al editar el departamento de usuarios activos. Las asignaciones actuales se conservan aunque se retire un nombre del catálogo; un valor anterior se puede mantener o cambiar, pero solo los departamentos configurados se pueden asignar de nuevo.

Los administradores también pueden eliminar el acceso de usuarios de su empresa. La baja es lógica: no elimina la cuenta de Firebase ni los datos asociados, y no permite eliminar la propia cuenta ni al último administrador activo. Si la persona vuelve a iniciar sesión, Cenit le informa de la baja y le permite reportarla desde **Reportar error**.

## Reportar errores

El botón **Reportar error** está disponible en el inicio de sesión y en el encabezado del sistema. El formulario permite adjuntar hasta cinco imágenes JPG, PNG, GIF o WEBP (20 MB por imagen); se guardan en Supabase Storage y quedan disponibles en el registro del reporte. Una ruta de Vercel valida la empresa y, si hay sesión, el token; guarda el reporte con su `companyId` y envía el correo con Resend a `soporte@vendedores.site`. Si la empresa configuró destinatarios, también envía sus avisos de error por los canales seleccionados. Los administradores solo pueden revisar reportes de su propia empresa. No se envían contraseñas.

En cada plan, **Contactar con ventas** abre un formulario con el plan seleccionado. Nombre y correo son obligatorios; empresa, teléfono y mensaje son opcionales. La solicitud se envía a `soporte@vendedores.site` desde una ruta de Vercel mediante Resend y no realiza cobros ni crea una compra automáticamente.

Configura estas variables en **Vercel → Project Settings → Environment Variables** y vuelve a desplegar el proyecto:

- `VITE_SUPABASE_URL`: URL del proyecto Supabase.
- `VITE_SUPABASE_ANON_KEY`: clave pública/anon de Supabase.
- `VITE_SUPABASE_STORAGE_BUCKET`: nombre del bucket privado de adjuntos, por defecto `ticket-attachments`.
- `SUPABASE_SERVICE_ROLE_KEY`: clave de servidor para emitir enlaces temporales y limpiar cargas fallidas. Es un secreto; nunca debe publicarse en el navegador.
- `RESEND_API_KEY`: clave privada de Resend.
- `RESEND_FROM_EMAIL` (opcional): remitente verificado; por defecto es `Cenit <soporte@vendedores.site>`.
- `FIREBASE_SERVICE_ACCOUNT_JSON`: contenido JSON de una cuenta de servicio de Firebase con acceso a Authentication y Firestore. Es un secreto de servidor: no uses prefijo `VITE_`, no lo pongas en archivos versionados y no lo compartas en chats.

Verifica el dominio del remitente en Resend antes de enviar correos. Ninguna de estas credenciales se expone al navegador. Para probar las rutas localmente, usa Vercel CLI (`vercel dev`); `npm run dev` inicia solo Vite y no ejecuta `/api`.

Las rutas de Vercel tienen límites básicos por instancia serverless; no son límites distribuidos. Las acciones administrativas validan sesión, rol y empresa en el servidor. Nunca se aceptan roles o empresas enviados por el cliente como fuente de autoridad.

## Despliegue

Instala Firebase CLI e inicia sesión. Para desplegar las reglas del proyecto Cenit:

```sh
firebase login
npm run build
firebase deploy --only firestore:rules --project cenit-27ae2
```

En Vercel, configura las variables de Resend y Firebase Admin indicadas arriba y despliega la aplicación. Configura los dominios autorizados de Authentication antes de habilitar usuarios. Las notificaciones de solicitudes, comentarios, asignaciones, cambios de estado y reportes de error se procesan desde las rutas de Vercel; los correos se envían mediante Resend usando `RESEND_API_KEY` y `RESEND_FROM_EMAIL`. No se necesita configurar secretos de Resend ni desplegar disparadores de notificación en Firebase Functions. Las Cloud Functions callable preexistentes para invitaciones y reportes se mantienen sin cambios.

Firebase Authentication sigue gestionando el inicio de sesión. Los correos relacionados con invitaciones y notificaciones se envían desde el servidor a Resend; `RESEND_API_KEY` nunca se expone al navegador. Todas las URLs `/api/...` se conservan y se reescriben a una única función de Vercel (`api/index.js`), que despacha a handlers reutilizables en `server/routes/` y lógica compartida en `server/`. Así se mantiene el límite de funciones del plan Hobby sin convertir la lógica documental en endpoints duplicados.

`RESEND_FROM_EMAIL` es opcional; si no se configura, se usa `Cenit <soporte@vendedores.site>`, que debe estar verificado en Resend. Cada administrador de empresa configura eventos y canales de forma independiente para administradores, agentes y usuarios, además de destinatarios individuales opcionales, en **Configuración → Notificaciones**. Los usuarios reciben actualizaciones solo de sus propias solicitudes. Los correos de notificación incluyen detalles y un botón para abrir la sección correspondiente de Cenit; los adjuntos de comentarios se anexan al correo hasta un total de 10 MiB. Si exceden ese límite, el mensaje indica que pueden consultarse en el sistema. Los avisos dentro de Cenit se consultan en **Notificaciones**.

## Datos

- `companies/{companyId}`: empresa; lectura limitada a usuarios activos de ese tenant.
- `users/{uid}`: perfil de usuario con `companyId`. La escritura desde el cliente está bloqueada.
- `tickets/{ticketId}`: solicitud y estado operativo, siempre asociada a un `companyId`.
- `companySettings/{companyId}`: categorías, equipos, reglas de asignación y usuarios de soporte de la empresa; lectura para miembros activos y escritura exclusiva de administradores del mismo tenant.
- `companyNotificationSettings/{companyId}`: preferencias de eventos y canales por rol, con destinatarios individuales adicionales configurados por el administrador de la empresa.
- `users/{uid}/notifications/{notificationId}`: avisos privados creados por la API de Vercel; el usuario solo puede marcarlos como leídos.
- `tickets/{ticketId}`: `assignedToIds` conserva las asignaciones directas múltiples y `assignedTeamIds` los equipos asignados; `assignedTo` mantiene compatibilidad con el responsable principal.
- `tickets/{ticketId}.linkedAssetId`: referencia al activo del mismo tenant que aparece en el expediente de ese equipo.
- `companies/{companyId}/inventoryAssets/{assetId}`: activos por empresa y bitácora inmutable en `history`; lectura de todo el inventario para soporte y solo de los activos asignados para usuarios.
- `companies/{companyId}/inventoryCategories/{categoryId}` y `inventoryLocations/{locationId}`: clasificaciones y ubicaciones del inventario. Los cambios de categorías quedan registrados en su subcolección `history`.
- `tickets/{ticketId}/comments/{commentId}`: actividad escrita como comentarios inmutables.
- `ticket-attachments/{companyId}/{ticketId}/{uid}/{fileId}`: objetos privados en Supabase Storage vinculados a mensajes; la API de Vercel comprueba el tenant, el ticket y el mensaje antes de emitir enlaces temporales.
- `errorReports/{reportId}`: reportes enviados al soporte, con lectura y revisión limitadas a administradores de la empresa asociada.

Las reglas dan acceso a los solicitantes solo a tickets propios y a los roles de soporte acceso operativo dentro de su empresa. La maqueta HTML independiente usa `localStorage` y sus datos no se importan automáticamente a Firestore.
