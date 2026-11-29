# Changelog

## Unreleased

- 2026-11-29 — Pago presencial: el ítem comprado ya se quita del carrito al
  reservar. A diferencia de Mercado Pago/billetera, `PAGO_PRESENCIAL` nunca
  pasaba por el evento de aprobación de pago (no hay pasarela externa que lo
  dispare), así que el paso que vacía el carrito tras una compra aprobada
  (`clearCartForOrder`, extraído de `processPaymentEvent`) nunca se ejecutaba
  para este método — el producto/entrada seguía apareciendo en "Mi carrito"
  aunque la compra ya estuviera reservada. Ahora `checkout()` lo invoca
  también justo después de emitir el ticket/QR. Verificado con
  `test/integration/commerce/venue-payment.integration.spec.ts` (nuevo caso)
  y el resto de la suite de `commerce` (69/69 en verde).
- 2026-11-24 — Pago presencial (pago en el local): nuevo método de checkout
  `PAGO_PRESENCIAL`, habilitado por club vía `acceptsVenuePayment` (toggle
  análogo a `acceptsWalletPayments`, mismas rutas en
  `clubs/:clubId/payments/mercado-pago/venue-payment-acceptance`). A
  diferencia de Mercado Pago/billetera, el ticket/QR se emite al momento del
  checkout (orden queda `PENDING`) para que haya algo que escanear en la
  puerta; el canje sigue bloqueado hasta que el personal confirma el cobro
  presencial escaneando el código (`validateCode` con `confirmUse: true`
  ahora cobra Y canjea en una sola acción). Nuevo permiso de trabajador
  `CONFIRM_VENUE_PAYMENT`, separado de `VALIDATE_TICKETS`, para que un club
  pueda dar acceso de escaneo sin autoridad de cobro. Reutiliza el barrido de
  vencimiento ya existente (`CommerceService.expirePendingOrders`, corre
  cada 60s desde siempre) y le agrega revocar el ticket/QR emitido
  anticipadamente cuando la reserva de pago presencial vence sin cobrarse.
  Ventana configurable por `VENUE_PAYMENT_WINDOW_MINUTES` (default 120min).
  Solo backend — la app móvil (toggle, checkout, escáner, ventas, permisos)
  queda para una siguiente sesión tras regenerar el cliente OpenAPI. Sin
  cambios en la lógica de liquidación de Mercado Pago (sigue en su propia
  cuenta contable, nunca toca el saldo retirable de Beerry).

- 2026-10-01 — Promociones: bloquea ambas transiciones en vencidas; valida eventos
  al asociar promociones y el rango efectivo de fechas. La edición permite quitar
  inicio y fin explícitamente. API #18, coordinación Mobile #18.


- 2026-09-29 — Bandejas de notificaciones separadas por Cliente y Operaciones,
  con audiencia persistida por productor y migración histórica que conserva
  mensajes y estados de lectura. La API pagina y marca leído en el ámbito
  elegido, expone ambos contadores pendientes y transporta audience reservado
  en push. Omitir audience mantiene el comportamiento combinado anterior.
  El dashboard Trabajador elige una asignación activa y evita que un vínculo
  inactivo más antiguo impida recuperar el modo; sin asignación activa no ofrece
  contexto operativo y conserva los permisos existentes.
  API #17, coordinación Mobile #17.

- 2026-09-29 — Nueva venta: avisos de entradas, productos, promociones y compras
  mixtas enlazan el detalle de su orden y local. Los trabajadores activos con
  VIEW_SALES reciben el mismo destino y conservan los permisos de consulta.
  API #16, coordinación Mobile #16.

- 2026-09-29 — Auditoría de notificaciones completada: el centro ofrece páginas
  por cursor con orden estable y filtros por usuario; Firebase divide los envíos
  en lotes de 500 y persiste resultados por dispositivo para reintentar solamente
  pendientes. Conserva ownership, deshabilita tokens inválidos y protege claims
  concurrentes. Se añaden integraciones PostgreSQL para paginación, avisos de
  evento, outbox y recuperación de entregas. API #16, coordinación Mobile #16.

- 2026-09-29 — Notificaciones: los pagos rechazados o vencidos abren su compra;
  QR disponibles abre el inventario de esa orden; los avisos de eventos enlazan
  una orden propia, el evento del negocio o el historial de QR de sus titulares.
  La lectura masiva afecta solo al centro
  visible y los errores del despachador periódico quedan registrados. Firebase
  conserva los identificadores de navegación, omite lotes totalmente inválidos
  y reintenta fallos completos aunque incluyan un token inválido. API #16,
  coordinación Mobile #16.

- 2026-09-27 — Explorar acepta una consulta sin `q` para el catálogo nacional y
  expone páginas acotadas de 30 Locales, Eventos, Promociones y Productos por
  categoría con `nextPage`. Conserva la búsqueda de al menos dos caracteres y
  no aplica la ubicación del cliente. El DTO y el servicio compilan; la prueba
  focalizada del contrato pasó. API #15, coordinación Mobile #15.

- 2026-09-27 — Inicio: catálogos cercanos paginados de Eventos, Locales y
  Promociones con ámbito administrativo, orden autoritativo y cursor estable;
  Eventos pospuestos visibles en el catálogo. Las Promociones exponen tipo,
  nombre y cantidad de cada componente sin inferir ahorro ni referencia. Inicio
  retira Entradas, Productos y copy transitorios. API #14, especificación Mobile #8.

- 2026-09-26 — Inicio: Destacados tipados y autocontenidos con elegibilidad de Local
  y Evento, deduplicación por destino y selección nacional o administrativa. La
  API ordena Eventos, Locales y Promociones con horario de Lima, entrega vistas
  previas de 3/3/6 y totales completos, y agrega disponibilidad de Entradas por
  Evento. API #13, especificación Mobile #8. El SDK Mobile debe regenerarse.

- 2026-09-26 — Inicio: contrato base de contenido cercano con coincidencia administrativa,
  Locales activos visibles aunque no puedan vender, disponibilidad comercial,
  cantidades y causas vacías estructuradas. Se mantienen temporalmente los campos
  antiguos de Mobile; el SDK debe regenerarse desde OpenAPI en el trabajo Mobile.
  API #12, especificación Mobile #8. Validación: TypeScript, 263 pruebas de 40
  suites con PostgreSQL temporal, build y generación OpenAPI.

- Recargas abandonadas con vencimiento efectivo de 30 minutos: revisión al iniciar
  API y cada minuto, recuperación de registros antiguos sin fecha y cierre de
  intento y recarga en una transacción. Las consultas de detalle reconcilian
  Mercado Pago por ID de pago o referencia del intento y no devuelven enlaces
  vencidos. Las nuevas preferencias llevan el mismo plazo; una aprobación tardía
  verificada acredita saldo y ledger una sola vez, incluso con callbacks
  concurrentes. No requiere migración ni cambios del SDK. API #11, Mobile #10.

- Enums compartidos `BusinessType` y `OfferScope` en requests y respuestas HTTP.
  El alcance de promociones Customer cambia de `CLUB`/`EVENT` a `club`/`event`,
  igual que promociones y entradas operativas. Requiere regenerar el SDK.

- Títulos descriptivos y alcance de acceso explícito en todos los endpoints
  publicados en Swagger, con los roles CUSTOMER, WORKER, ADMIN y SUPER_ADMIN,
  o PUBLIC cuando no se requiere sesión. Se aclaran permisos de trabajadores,
  acceso a recursos propios y requisitos de autenticación.
- Limpieza del tipado de pagos, OAuth, QR, auditoría y notificaciones: JSON
  comprobado en los límites, metadatos serializables y eliminación de conversiones
  forzadas. Firebase devuelve únicamente tokens inválidos presentes en el lote.
- Swagger conserva la documentación declarada en los controladores y DTOs; se
  eliminan ejemplos, permisos y textos inferidos por nombres. Las operaciones
  de validación de códigos comparten su DTO de respuesta.
- Contratos HTTP explícitos por módulo, comprobados por TypeScript y publicados
  mediante Swagger de Nest. Se elimina el generador propio de respuestas.
- Perfiles de club e instantáneas de eventos con estructuras concretas para el
  SDK; enums compartidos, distinción entre céntimos enteros e importes decimales,
  y nulabilidad corregida.
- Respuestas de compras, recargas, consumibles y devoluciones con estructuras
  concretas; se eliminan las mezclas de variantes con campos opcionales. Cambios
  de consumo documentados en `docs/openapi-contract.md`.
- Comprobación estricta de accesos por índice y enums de Prisma para los estados
  de cancelaciones y devoluciones ya restringidos por PostgreSQL. Requiere la
  migración `20260926000100_type_event_resolution_states` y regenerar el SDK.
