# Retención de datos

| Categoría | Política técnica actual |
|---|---|
| Ciclos y errores del motor PRO | 7 días |
| Backups PostgreSQL | copia diaria única: hoy y anterior válida; sin duplicados por cambio |
| Backups Redis | dentro del mismo conjunto diario: hoy y anterior válida |
| Métricas Prometheus | 30 días |
| Logs web/PRO/Caddy | rotación local configurada, objetivo 14 días |
| Sesiones expiradas | eliminables; no son historial comercial |
| Pagos/webhooks | conservar según obligación fiscal y contractual aplicable |
| Cuenta y perfil | hasta baja y plazos legales aplicables |
| Aceptaciones legales | evidencia versionada durante la relación y plazos de reclamación aplicables |
| Consentimiento de marketing | historial de alta/baja para acreditar la preferencia y respetar oposiciones |
| Campañas y entregas | evidencia operativa durante los plazos legales y de reclamación aplicables |

El borrado de clientes,
pagos o evidencia contractual requiere una política legal aprobada y un flujo
de solicitud de derechos; no se debe improvisar desde cron.

`scripts/audit-data-retention.sql` es solo lectura y permite revisar volúmenes y
antigüedad sin borrar información.
