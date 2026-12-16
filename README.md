# Pista

Editor de series de carrera para Cloudflare Workers con archivos estáticos. Usa la cuenta de Intervals.icu del corredor para programar una sesión. Garmin Connect se vincula desde Intervals.icu. No se solicitan contraseñas de Garmin. El editor funciona también sin configurar OAuth.

## Desplegar desde GitHub

1. Coloca los archivos en la raíz de la rama main, incluido wrangler.jsonc. No subas el ZIP como archivo único.
2. En Workers & Pages elige Connect GitHub y selecciona el repositorio. Usa el nombre de Worker `pista`, raíz del proyecto, rama main, comando de compilación vacío y comando de despliegue `npx wrangler@4 deploy`. Si eliges otro nombre, cambia también el campo name en wrangler.jsonc. Solo hay un Worker y la carpeta public se publica junto con él.
3. Abre la URL HTTPS asignada. Prueba el editor y descarga JSON. En modo de prueba ninguna sesión sale hacia Intervals.icu.
4. Registra tu aplicación en https://intervals.icu/oauth/apply con la URL de redirección exacta `https://TU-WORKER.workers.dev/api/callback`. Usa la URL real que abriste, sin barra final. Configura cliente confidencial con PKCE S256 y solicita CALENDAR:WRITE. Espera la aprobación de Intervals.icu.
5. En Settings → Variables and Secrets del Worker define INTERVALS_CLIENT_ID, INTERVALS_CLIENT_SECRET y SESSION_SECRET como secretos. Los primeros vienen de la aplicación en Intervals.icu. Para el tercero genera un valor aleatorio independiente con `openssl rand -hex 32`. No guardes estos valores en GitHub ni en archivos públicos. Aplica los cambios y abre nuevamente la URL de producción.
6. En Intervals.icu conecta Garmin y activa Upload planned workouts para carrera. En Pista pulsa Conectar y concede el permiso. Selecciona una fecha y pulsa Programar. Comprueba el día, las pausas y los ritmos en Intervals.icu, después en Garmin Connect y por último en el reloj sincronizado.

## Comportamiento y límites

Los favoritos quedan en ese navegador. El borrador se conserva en la pestaña al vincular la cuenta. Una cookie cifrada HttpOnly contiene la autorización durante siete días. Desconectar borra la cookie. Para revocar el acceso elimina la autorización en Intervals.icu. Sin D1, Firebase ni servidor propio. No habilites registro de cookies, códigos OAuth ni cuerpos de peticiones.

La fecha usa la zona del navegador. La operación upsert reutiliza una referencia por contenido y día. Cambiar una sesión ya enviada crea otra. Gestiona las anteriores desde el calendario de Intervals.icu. La duración estimada usa el centro del rango de ritmo. Los pasos LAP llevan una estimación de un minuto para el calendario y avance manual. El envío exitoso confirma la respuesta de Intervals.icu. El reloj depende de la integración Garmin y la sincronización. No se ha probado con credenciales reales.

## Desarrollo

Node.js 22 o posterior. Ejecuta `node --test` para las pruebas sin red y `npx wrangler@4 dev` para el editor. Prueba la autorización sobre el dominio HTTPS registrado. No uses credenciales reales en vistas previas de contribuciones externas.

- https://developers.cloudflare.com/workers/ci-cd/builds/
- https://forum.intervals.icu/t/intervals-icu-oauth-support/2759
- https://forum.intervals.icu/t/uploading-planned-workouts-to-intervals-icu/63624
- https://forum.intervals.icu/t/specify-workouts-using-absolute-pace/115846

## Edición táctil y comprobaciones

Arrastra las barras horizontalmente para reordenar. En Ordenar segmentos, usa los tiradores verticales o las flechas de teclado. Los controles ↔ cambian todos los tramos del mismo tipo. Al cambiar la cantidad de segmentos se recupera el orden estándar. La recuperación final es opcional. La gráfica representa la secuencia y no está a escala.

La prueba de 5 × 800 m en Z4 con 200 m de recuperación compara el bloque central con CreateRun800RepeatWorkout del SDK oficial. No cubre los objetivos de pulso de las pausas ni el calentamiento y enfriamiento por distancia del ejemplo. Se prueba el texto que recibe Intervals.icu, no la conversión de ese servicio a FIT ni la recepción física en un reloj.

https://github.com/garmin/fit-java-sdk/blob/main/src/main/java/com/garmin/fit/examples/EncodeWorkout.java

## Sesiones por bloques

Selecciona una fila para cambiar solo ese bloque. El botón Después controla la transición y permite 0:00. Las pausas internas se calculan entre repeticiones. Aflojar agrega un único tramo al final. El gráfico y los gestos de los segmentos corresponden al bloque seleccionado. Se admiten hasta 12 bloques en el editor. La conversión a pasos y los límites del dispositivo pueden afectar a sesiones extensas.

Las plantillas son ejemplos adaptables. Las referencias de formatos incluyen https://www.halhigdon.com/training-programs/10k-training/advanced-10k/ y https://workouts.tredict.com/en/running/pyramid/ . La descendente inicial termina con dos repeticiones de 1.200 m.
