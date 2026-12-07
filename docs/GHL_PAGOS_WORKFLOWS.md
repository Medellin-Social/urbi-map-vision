# Pagos por GHL: links de checkout y workflows

Todos los productos de pago usan el mismo flujo:

1. La app manda al cliente a un **link de pago de GHL** (order form o payment link) con
   `email` y los datos del producto en el query string.
2. El cliente paga en GHL (Stripe por debajo).
3. Un **workflow de GHL** ("Pago aprobado") hace `POST /api/v1/webhook/ghl` con el
   header `X-Webhook-Secret: <GHL_WEBHOOK_SECRET>` y un JSON con el `object_type` del
   producto.
4. La API activa el producto. **Nunca** se activa desde la página de "gracias" del front.

Reglas comunes del JSON del webhook:

- `pago_ref` es **obligatorio**: el id de la orden o factura de GHL. Si GHL reenvía el
  mismo pago, no se aplica dos veces.
- Para identificar al cliente basta `email` (o `agent_email`). Si GHL tiene el id, puede
  mandar `agent_id` / `usuario_id` / `tienda_id` en su lugar.
- `meses` es opcional (por defecto 1, máximo 12).
- Respuestas: `200` aplicado (o duplicado), `400` payload incompleto, `404` no existe el
  agente o negocio (el admin recibe un email), `409` sin cupo (cobrado sin activar:
  reembolsar o reasignar).

## Productos

| Producto | Link (env var) | `object_type` | Campos extra del webhook |
|---|---|---|---|
| Realtor Preferido | `GHL_SLOT_CHECKOUT_URL` (API) | `realtor_slot` | `zona_nivel`, `zona_codigo` |
| Inmueble destacado | `GHL_FEATURED_CHECKOUT_URL` (API) | `listing_featured` | `listing_id`, `nivel` |
| Zona patrocinada | `GHL_ZONA_CHECKOUT_URL` (API) | `sponsorship` | `zona_nivel`, `zona_codigo` |
| Certificación de agentes ($99) | `GHL_LINK_CERT_CUOTA` (API) | `agent_program` | `producto: "cert_cuota"` |
| Listing Member | `VITE_GHL_LISTING_MEMBER_URL` (WEB) | `plan` | `producto: "listing_member"` |
| Hot Spot | `VITE_GHL_HOT_SPOT_URL` (WEB) | `plan` | `producto: "hot_spot"` |
| Deal | `VITE_GHL_DEAL_URL` (WEB) | `plan` | `producto: "deal"` |
| Business Pro | `VITE_GHL_BUSINESS_PRO_URL` (WEB) | `plan` | `producto: "business_pro"` |
| Suscripción MLS Agente | `GHL_SUB_CHECKOUT_URL_AGENTE` (API) | `suscripcion` | ver abajo |

Los links que maneja la API reciben como query params los mismos campos que el
workflow tiene que devolver (`email`, `zona_codigo`, `listing_id`…). El workflow los
toma del formulario o de la URL y los reenvía tal cual.

Las variables `VITE_*` se leen **al compilar** el front: después de cambiarlas en el
servicio WEB hay que redesplegarlo.

### Qué activa cada plan de /planes (`object_type: "plan"`)

- `listing_member`: el agente (buscado por email) queda con `agent.listing_member_hasta`
  extendido 30 días por cada mes pagado.
- `hot_spot`: se crea o extiende una suscripción `hotspot` del negocio y `tiendas.plan`
  pasa a `hotspot`.
- `business_pro`: se crea o extiende una suscripción `featured`, `tiendas.plan` pasa a
  `featured` y se activa el badge.
- `deal`: cada pago crea un cupo (una suscripción `deal`). El admin recibe un email para
  publicar el deal ligado a esa suscripción.

El negocio se busca por el email del usuario que lo registró (`tiendas.subido_por`). Si
tiene varios, conviene mandar `tienda_id`. El cron diario vence las suscripciones de
negocio y devuelve la tienda a `free`.

### Suscripción de usuario (`object_type: "suscripcion"`)

```json
{"object_type": "suscripcion", "evento": "pago", "email": "...", "plan": "agente",
 "ghl_subscription_id": "sub_...", "pago_ref": "ord_...", "moneda": "COP"}
```

- `evento`: `pago` (alta), `renovacion` (cobro mensual), `cancelada` o `fallido` (pasa a
  vencida y el usuario vuelve a `free`; no requiere `pago_ref`).
- Cuando el usuario cancela desde la app, la API agrega el tag `cancelar-suscripcion` al
  contacto en GHL. **Hace falta un workflow** con el trigger "tag agregado" que cancele
  el cobro recurrente y luego mande `evento: "cancelada"`.

## Checklist por entorno (primero DEV, después prod)

- [ ] `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID`, `GHL_WEBHOOK_SECRET` en `Social-api`
- [ ] Links de la tabla en `Social-api` (los de API) y en `WEB` (los `VITE_*`)
- [ ] Un workflow "Pago aprobado" por producto, apuntando al webhook del entorno
- [ ] Workflow para el tag `cancelar-suscripcion`
- [ ] Probar un pago real de cada producto en DEV y comprobar el efecto en la DB
- [ ] `ENABLE_SIMULATED_PAYMENTS` **solo** en DEV
