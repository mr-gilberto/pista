# Pista

Editor de series de carrera en Cloudflare Workers. El primer destino es Garmin Connect mediante un servicio Python compartido. También admite Intervals.icu y Garmin Training API con OAuth. Cada corredor elige un destino por envío y puede usar el editor sin conectar su reloj.

## Conexiones por corredor

En [Mi cuenta](https://pista.xylent.workers.dev/#conexiones), inicia sesión con Google. Puedes vincular Garmin Connect e Intervals.icu a la misma cuenta de Pista. El botón **Usar** elige el destino de los siguientes entrenos. El editor muestra el destino y la fecha antes de programar. Vincular una cuenta nunca envía un entrenamiento por sí solo.

- Para tu cuenta personal, pulsa **Conectar Garmin**. Escribe tu correo y contraseña de Garmin y, si lo solicita, el código de verificación. De vuelta al editor, revisa el día y pulsa **Programar en Garmin**. Abre el calendario desde el comprobante y sincroniza el reloj.
- Si Pista tiene un cliente registrado para el servicio, pulsa **Vincular** y acepta los permisos con tu propia cuenta deportiva.
- Si tienes tu propia aplicación, abre **Configurar** o **Usar mis propias claves**. La guía enlaza con el registro y el portal del proveedor. Usa **Copiar dirección de retorno** en el registro o **Ya tengo las claves** para ir directo al formulario. Introduce el ID y el secreto de cliente OAuth, pulsa **Guardar y vincular** y autoriza el acceso en el proveedor.
- Si prefieres pasar por Intervals.icu, abre los [ajustes de Intervals.icu](https://intervals.icu/settings) y activa **Upload planned workouts** para carrera en Garmin Connect. Vincula también Intervals.icu con Pista. La sincronización del reloj y la autorización de Pista son independientes.
- Los enlaces de ayuda se abren en otra pestaña. Después de programar, puedes consultar el calendario del destino desde el comprobante. Intervals.icu abre la semana del entreno.
- Las claves personales de Garmin no permiten programar entrenos. [Intervals.icu requiere OAuth para aplicaciones multiusuario](https://www.intervals.icu/api-terms/). Nunca introduzcas una contraseña de usuario ni una clave personal en estos campos.
- **Cerrar sesión** conserva las conexiones. Para quitar una, selecciónala y pulsa **Desvincular**. Si guardaste las claves sin completar la autorización, usa **Editar claves** y después **Eliminar claves guardadas**.

El Worker requiere D1 y un único secreto de ejecución `SESSION_SECRET` aleatorio de al menos 32 caracteres. Solo lo configura el operador. Cada cuenta tiene un registro en `connections` cifrado con AES-GCM y vinculado al identificador derivado de Google. Incluye las claves propias, las autorizaciones y el destino. El servidor devuelve solo los estados al navegador. Los cambios de cuenta, destino y claves invalidan las solicitudes de pestañas antiguas. Para que los corredores solo tengan que autorizar, configura las dos credenciales de aplicación compartidas de cada proveedor en el Worker. Cada corredor sigue teniendo su propia autorización.

Conserva el secreto entre despliegues. Cambiarlo sin migrar los registros deja las conexiones ilegibles. Conserva también la opción de compatibilidad [fetch_redirect_error](https://developers.cloudflare.com/workers/configuration/compatibility-flags/) mientras uses la fecha actual de Wrangler. Permite rechazar redirecciones al validar Firebase o llamar a las API deportivas.

## Google con Firebase Authentication

En producción se usa el proyecto web garmin-3eda1 con el SDK modular de Firebase Auth. La configuración web pública se encuentra en public/firebase-config.mjs. No se usa Analytics. No se necesita Firebase Hosting. En Authentication habilita Google, selecciona el correo de soporte y agrega pista.xylent.workers.dev a los dominios autorizados. La sesión requiere DB en D1. Si existe GOOGLE_CLIENT_ID se mantiene el flujo anterior de Google Identity Services en su lugar.

El SDK conserva el token en memoria para el intercambio inicial. El Worker comprueba la cuenta con Firebase y crea una sesión de Pista revocable por dispositivo. El usuario puede desmarcar Recordarme. No se guarda la contraseña. La sesión de Pista es independiente de la de Google. Para invalidar todas las sesiones de Pista de una cuenta deshabilitada elimina sus filas de google_sessions.

## Intervals.icu en equipo personal

Con Node 24 ejecuta `node personal.mjs` y abre http://localhost:8743/#conexiones. Pega tu propia API Key de Intervals.icu en el formulario local. La clave se valida con el atleta 0 y se conserva en una cookie de sesión cifrada con una clave efímera en memoria. Cierra sesión o detén el proceso para dejar de usarla. Para revocarla regenera la clave en Intervals.icu. Este modo no tiene favoritos de nube. No lo expongas por túnel ni lo compartas. La aplicación multiusuario usa [OAuth](https://intervals.icu/api-terms/) para los destinos deportivos.

## Acceso alternativo con Google Identity Services

1. En [Google Auth Platform](https://console.cloud.google.com/auth/clients) habilita un cliente web de Google Identity Services para el dominio estable de producción. Configura el origen JavaScript exacto, sin ruta, y el retorno HTTPS del mismo dominio con la ruta `/api/google/callback`. Si el proyecto está en pruebas, incluye a tus usuarios de prueba.
2. Configura `GOOGLE_CLIENT_ID` como texto en el Worker y vincula D1 como `DB`. No se requieren contraseñas ni un secreto de Google ni SESSION_SECRET para el acceso y los favoritos. El botón oficial aparece en Conexiones cuando el Worker detecta ambos requisitos. La vista previa estática no inicia sesión.
3. El Worker valida el token con las claves públicas de Google y usa un identificador derivado de sub. D1 conserva el hash del identificador de sesión, el usuario derivado, la referencia de pestaña y la caducidad. No guarda tokens de Google ni contraseñas.
4. Recordarme está activo por defecto durante 90 días. Al comprobar la sesión cuando quedan menos de 60 días, vuelve a extenderse a 90. Si se desmarca se emite una cookie de sesión con un máximo de 24 horas en el servidor. Cerrar sesión invalida la sesión actual en D1. En equipos compartidos cierra también la sesión de Google.
5. Google no concede acceso a Garmin. Conecta primero Google y después el destino. Si ya entraste mediante un proveedor deportivo y quieres acceder con Google, cierra sesión antes. Los favoritos anteriores de otra identidad no se migran. Vincular y desvincular el destino mantiene los favoritos asociados a Google. Para los destinos se siguen necesitando las credenciales de la aplicación y una clave aleatoria SESSION_SECRET. Nunca uses una contraseña personal para ello.

## Desplegar desde GitHub

1. Coloca los archivos en la raíz de la rama main, incluido wrangler.jsonc. No subas el ZIP como archivo único.
2. En Workers & Pages elige Connect GitHub y selecciona el repositorio. Usa el nombre de Worker `pista`, raíz del proyecto, rama main, comando de compilación vacío y comando de despliegue `npx wrangler@4 deploy`. Si eliges otro nombre, cambia también el campo name en wrangler.jsonc. Solo hay un Worker y la carpeta public se publica junto con él.
3. Abre la URL HTTPS asignada. Prueba el editor y descarga JSON. En modo de prueba ninguna sesión sale hacia Intervals.icu.
4. Para Intervals.icu, registra tu aplicación en https://intervals.icu/oauth/apply con la URL de redirección exacta `https://TU-WORKER.workers.dev/api/callback`. Usa la URL real que abriste, sin barra final. Configura cliente confidencial con PKCE S256 y solicita CALENDAR:WRITE. Espera la aprobación de Intervals.icu.
5. En las variables de ejecución del Worker define INTERVALS_CLIENT_ID, INTERVALS_CLIENT_SECRET y SESSION_SECRET como secretos. Los primeros vienen de la aplicación en Intervals.icu. Para el tercero genera un valor aleatorio independiente con `openssl rand -hex 32`. No guardes estos valores en GitHub ni en archivos públicos. Aplica los cambios y abre nuevamente la URL de producción.
6. En Intervals.icu conecta Garmin y activa Upload planned workouts para carrera. En Pista abre Conexiones y pulsa Vincular Intervals.icu y concede el permiso. Selecciona una fecha y pulsa Programar. Comprueba el día, las pausas y los ritmos en Intervals.icu, después en Garmin Connect y por último en el reloj sincronizado.

## Garmin Connect con cuenta personal

La conexión usa [python-garminconnect](https://github.com/cyberjunky/python-garminconnect), una biblioteca no oficial. Garmin puede cambiar el acceso, solicitar verificación adicional o bloquear conexiones desde un servidor. El usuario autoriza cada envío al pulsar Programar. Solo se confirma si coinciden el ID del entrenamiento y el día. Si el primer comprobante falta, Pista consulta el día y después el calendario mensual. Si la fecha sigue pendiente aparece **Comprobar en Garmin**. Esta acción consulta el ID guardado sin volver a crear ni programar el entrenamiento. Al abrir el editor se revisa cualquier envío pendiente que coincida exactamente con el entreno y la fecha cargados. El envío al calendario no acredita la sincronización física del reloj.

Tras la confirmación de Garmin personal, el botón del editor cambia a **Quitar del calendario**. Revisa la fecha y los bloques antes de confirmar. Pista solo quita una entrada identificada de forma inequívoca en el calendario de la cuenta vinculada. Conserva la plantilla y los favoritos. Al programar el mismo entreno de nuevo en la misma fecha, reutiliza esa plantilla. Para administrar otros entrenamientos, abre [el calendario de Garmin](https://connect.garmin.com/app/calendar).

El navegador envía las credenciales por HTTPS al Worker, que las transmite por HTTPS al contenedor de Pista en Render para abrir la sesión de Garmin. Pista no guarda la contraseña ni el código. Durante la verificación, el navegador mantiene en memoria un desafío cifrado ligado a la sesión de Pista durante cinco minutos. D1 limita los intentos de vinculación por cuenta y conserva cifrados el perfil y los tokens de Garmin. La autorización local caduca tras 90 días sin uso y Garmin puede vencerla antes. Desvincular elimina la sesión de Pista para ese destino sin cerrar sesiones de otros dispositivos en Garmin.

### Despliegue del servicio compartido

1. Conserva el secreto del Worker. Lee la clave **pública** de verificación en `/api/connector/key`. Para otra instalación cambia `PISTA_PUBLIC_KEY` en Render. No copies el secreto del Worker al contenedor.
2. Despliega el directorio `connector/` como servicio Docker con `/health` en Render. Usa un solo proceso Gunicorn para compartir la protección contra repeticiones. El archivo `render.yaml` permite reproducir el servicio. El [plan gratuito](https://render.com/docs/free) puede tardar un minuto en activarse tras un periodo sin uso.
3. Comprueba que el dominio pertenece a tu servicio antes de establecer `GARMIN_HOST` en `wrangler.jsonc`. Quita el valor si retiras el servicio. Render define `RENDER_EXTERNAL_HOSTNAME`. El servicio comprueba la firma Ed25519, el dominio y la hora de cada petición. No habilites trazas de cuerpos ni almacenamiento local de tokens.
4. Comprueba `/api/connector/health` en el Worker. La respuesta `ok` confirma una petición firmada al servicio sin iniciar sesión en Garmin. La prueba completa requiere una cuenta de Garmin y un entrenamiento de prueba.
5. Para las pruebas sin cuentas reales usa Python 3.13 en un entorno virtual, instala `connector/requirements.txt` y ejecuta `python -m unittest discover -s connector`. Ejecuta también `node --test` desde la raíz.

## Garmin Training API para organizaciones

1. Solicita acceso a [Garmin Connect Developer Program](https://developer.garmin.com/gc-developer-program/overview/) con Training API y permiso WORKOUT_IMPORT. Registra exactamente https://TU-DOMINIO/api/garmin/callback como retorno. El acceso personal de lectura no habilita este flujo.
2. Configura en producción GARMIN_CLIENT_ID, GARMIN_CLIENT_SECRET y SESSION_SECRET como secretos del Worker. Conserva el mismo SESSION_SECRET para ambas rutas. Vincula DB a D1. Intervals.icu no es necesario para Garmin directo.
3. En la aplicación desplegada abre Conexiones. Elige Vincular Garmin. Revisa la fecha del borrador tras la autorización y pulsa Enviar a Garmin. Puedes consultar el estado de las dos rutas en Conexiones. La aplicación estática solo muestra instrucciones.
4. El Worker comprueba el permiso, crea el entrenamiento y programa la fecha. Verifica el calendario por ID y día antes de confirmar. D1 conserva una referencia por usuario, contenido y fecha, estado e ID del entrenamiento. Si no se recibe confirmación, se bloquea la repetición automática. Revisa Garmin y reconcilia la fila pendiente antes de reintentar. Una sesión modificada se trata como un envío diferente.
5. Al enviar o desvincular, Pista renueva el acceso de Garmin si caducó y Garmin emitió un permiso de renovación vigente. Cuando ya no se puede renovar, vuelve a autorizar el acceso. Las claves de la aplicación se conservan hasta que las elimines o desvincules el destino.

Validación pendiente con permisos reales. Probar un bloque corto, una sesión mixta, el orden, el ritmo, LAP y las zonas en una cuenta de prueba antes de abrirlo a usuarios. Consultar el contrato habilitado en el portal de Garmin. Referencias consultadas para la integración:

- [OAuth PKCE y permisos de Garmin](https://developerportal.garmin.com/sites/default/files/OAuth2PKCE_1.pdf)
- [Transporte de referencia de Quantified Self](https://github.com/jimmykane/quantified-self/blob/main/functions/src/training-plans/delivery/garmin/transport.ts)
- [Ejemplo de estructura de carrera](https://github.com/jimmykane/quantified-self/blob/main/functions/src/training-plans/providers/fixtures/garmin-running-v1.json)

## Comportamiento y límites

En modo de prueba los favoritos se guardan en el navegador. Con OAuth se guardan en D1 por cuenta, hasta 100 por corredor. El borrador se conserva en la pestaña al vincular la cuenta. Con Google, la autorización deportiva se guarda cifrada en D1. Solo el flujo sin cuenta de Google conserva la autorización en una cookie cifrada HttpOnly durante un máximo de 30 días. Cerrar sesión en Pista borra las cookies del navegador. Para las conexiones OAuth, desvincular solicita también la revocación al proveedor. La tabla de favoritos contiene un identificador derivado del atleta, la referencia y el entrenamiento guardado. No habilites registro de cookies, códigos OAuth ni cuerpos de peticiones.

La fecha usa la zona del navegador. La operación upsert reutiliza una referencia por contenido y día. Cambiar una sesión ya enviada crea otra. Gestiona las anteriores desde el calendario de Intervals.icu. La duración estimada usa el centro del rango de ritmo. Los pasos LAP llevan una estimación de un minuto para el calendario y avance manual. El envío exitoso confirma la respuesta de Intervals.icu. El reloj depende de la integración Garmin y la sincronización. No se ha probado con credenciales reales.

## Desarrollo

Node.js 22 o posterior. Ejecuta `node --test` para las pruebas sin red y `npx wrangler@4 dev` para el editor. Prueba la autorización sobre el dominio HTTPS registrado. No uses credenciales reales en vistas previas de contribuciones externas.

- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://forum.intervals.icu/t/intervals-icu-oauth-support/2759
- https://forum.intervals.icu/t/uploading-planned-workouts-to-intervals-icu/63624
- https://forum.intervals.icu/t/specify-workouts-using-absolute-pace/115846

## Edición táctil y comprobaciones

Arrastra las barras horizontalmente para reordenar. En Ordenar segmentos, usa los tiradores verticales o las flechas de teclado. Los controles ↔ cambian todos los tramos del mismo tipo. Al cambiar el número de repeticiones se intenta conservar el orden de los segmentos existentes. La recuperación final es opcional. La gráfica representa la secuencia y no está a escala.

La prueba de 5 × 800 m en Z4 con 200 m de recuperación compara el bloque central con CreateRun800RepeatWorkout del SDK oficial. No cubre los objetivos de pulso de las pausas ni el calentamiento y enfriamiento por distancia del ejemplo. Se prueba el texto que recibe Intervals.icu, no la conversión de ese servicio a FIT ni la recepción física en un reloj.

https://github.com/garmin/fit-java-sdk/blob/main/src/main/java/com/garmin/fit/examples/EncodeWorkout.java

## Sesiones por bloques

Usa Añadir bloque para escoger unidad, repeticiones, recuperación, posición y pausa de transición. Selecciona una fila para cambiar solo ese bloque. El botón Después controla la transición y permite 0:00. Las pausas internas se calculan entre repeticiones. Aflojar agrega un único tramo al final. El gráfico y los gestos de los segmentos corresponden al bloque seleccionado. Se admiten hasta 12 bloques en el editor. La conversión a pasos y los límites del dispositivo pueden afectar a sesiones extensas.

Las plantillas son ejemplos adaptables. Las referencias de formatos incluyen https://www.halhigdon.com/training-programs/10k-training/advanced-10k/ y https://workouts.tredict.com/en/running/pyramid/ . La descendente inicial termina con dos repeticiones de 1.200 m.

## Acceso de los corredores

Comparte la dirección estable del Worker sin parámetros. El editor recuerda la sesión del navegador y solo abre la selección de cuenta al pedir una conexión. La ruta `/#conexiones` sirve para gestionar la cuenta. En Intervals.icu cada corredor debe habilitar la sincronización con Garmin una vez. No se genera una cuenta adicional de Pista. Los favoritos de Google se conservan al cambiar de destino. Los favoritos de sesiones independientes sin Google no se migran.

En un dispositivo compartido cierra sesión en Pista y en el proveedor. Al cambiar de sesión, el editor descarta borradores y el historial de cambios anterior. Cerrar sesión solo elimina la autorización almacenada en este navegador. Con OAuth, desvincular revoca también el permiso del proveedor. Cada perfil de navegador admite una sesión a la vez.

La ruta anterior /#configuracion abre Conexiones. Los corredores solo ven las opciones de acceso y vinculación disponibles.

## Puesta en marcha multiusuario

El archivo wrangler.jsonc declara DB para pista-favoritos. Usa Wrangler 4.45 o posterior con permiso de aprovisionar D1. Si tu integración de compilación exige un ID, crea pista-favoritos en D1 y añade database_id a la entrada DB en wrangler.jsonc. Mantén la misma base en cada despliegue de producción. La tabla se crea al consultar favoritos. Configura los secretos en el entorno de ejecución del Worker. El servidor toma el atleta de la sesión deportiva verificada y rechaza peticiones de una sesión previa. Los favoritos de prueba no se suben automáticamente. Cada atleta puede quitar sus favoritos con la estrella antes de desconectar.

Para probar en móvil arrastra la empuñadura para cambiar el orden, el título del bloque para ajustar repeticiones y la transición para ajustar el descanso. La fecha también admite arrastre horizontal. La confirmación del calendario de Intervals.icu no acredita recepción en el reloj.
