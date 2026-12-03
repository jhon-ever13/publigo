# Preparación de integraciones

Las credenciales se obtienen cuando el equipo responsable autorice y configure los servicios. Los archivos de ejemplo contienen valores vacíos.

## Google

1. Crear un cliente OAuth de aplicación web en Google Cloud y registrar el origen local `http://localhost:5173` y el dominio público correspondiente.
2. Copiar `apps/web/.env.example` a `apps/web/.env.local` y completar `VITE_GOOGLE_CLIENT_ID`. El identificador es público.
3. Copiar `apps/api/.dev.vars.example` a `apps/api/.dev.vars` y completar los valores necesarios en el servidor. Para el flujo de ID token de Google Identity Services, el secreto de cliente no es necesario.
4. Implementar el botón oficial de Google y enviar el ID token a la API. La API debe verificar firma, emisor, audiencia y vencimiento, usar el identificador `sub` y crear o vincular la cuenta mediante un flujo seguro. El rol y distrito de nuevas cuentas deben solicitarse en PubliGo. El servidor emitirá la sesión propia.

El inicio de sesión con Google todavía requiere implementar la interfaz, la API y la vinculación de cuentas. En entornos desplegados, configurar los secretos con Cloudflare Workers Secrets, sin escribirlos en `wrangler.toml`.

## Propuesta de pagos

Evaluar Culqi para pagos en Perú utilizando sus credenciales y entorno de pruebas. Confirmar con el proveedor los medios de pago disponibles, los costos y el procedimiento de notificaciones antes de integrarlo.

1. Guardar la clave pública de pruebas en `apps/web/.env.local` y la clave secreta de pruebas en `apps/api/.dev.vars`.
2. Crear una orden de campaña pendiente y asociarla a una transacción del proveedor desde el servidor.
3. Procesar el pago en el checkout del proveedor y verificar la transacción en el servidor. Vincular importe, moneda, referencia y estado con la orden.
4. Verificar la autenticidad de las notificaciones según la documentación vigente del proveedor, procesarlas de forma idempotente y activar la campaña únicamente tras confirmar el pago. Comprobar vencimiento y pagos repetidos.

La pantalla actual crea órdenes pendientes, pero no integra un checkout de Culqi ni procesa pagos reales. El webhook actual de campañas es propio de PubliGo y requiere un adaptador verificado del proveedor.

Git ignora `.env.local`, `.dev.vars` y variantes `.dev.vars.*`. Si alguna credencial se subió previamente, debe revocarse y reemplazarse. Los archivos ignorados no protegen secretos que se incluyan explícitamente en el código o mediante `git add -f`.
