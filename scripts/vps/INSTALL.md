> Política vigente desde 2026-09-19: usar únicamente
> `holding_daily_backup.py` instalado en `/usr/local/sbin/holding-daily-backup`.
> Una copia por día, hoy y ayer; no instalar los crons históricos separados
> de PostgreSQL/Redis/envs descritos abajo. Ver
> `docs/enterprise/DISASTER-RECOVERY.md` para instalación y recuperación actuales.

# Instalación en el VPS (Arsys Ubuntu 24.04)

Todos los archivos de `scripts/vps/` deben subirse al VPS. Esta guía agrupa los pasos manuales de los bloques 1, 2, 3 y 5.

---

## Bloque 1 — Backups automáticos

```bash
# 1. Crear directorio y copiar scripts
sudo mkdir -p /apps/backup
sudo cp pg_backup.sh restore.sh /apps/backup/
sudo cp backup.env.example /apps/backup/.env
sudo chown -R root:root /apps/backup
sudo chmod +x /apps/backup/{pg_backup,restore}.sh
sudo chmod 600 /apps/backup/.env
sudo $EDITOR /apps/backup/.env   # rellenar credenciales

# 2. Instalar rclone si no está
which rclone || curl https://rclone.org/install.sh | sudo bash
```

### 2a. Preparar la carpeta en Google Drive

Antes de configurar rclone, crea **manualmente** la carpeta destino:

1. Abre https://drive.google.com con la cuenta que usarás para los backups.
   Recomendado: una cuenta dedicada (ej. `backups-cfanalisis@gmail.com`) con
   2FA activado, no la cuenta personal del día a día.
2. Botón "Nueva" → "Nueva carpeta" → nombre: `cfanalisis-backups` (en la
   raíz de Mi Unidad, sin anidar).
3. Click derecho → "Configuración para compartir" → asegúrate de que NO
   está compartida con nadie más.

### 2b. Configurar rclone con OAuth (paso interactivo)

El VPS no tiene navegador, así que el flujo OAuth se hace en **dos
máquinas**: VPS para la config + tu portátil para la autenticación.

**En tu portátil** (necesita rclone instalado):

```bash
# En Windows: descarga rclone.exe de https://rclone.org/downloads/
# En Mac/Linux: brew install rclone   o   curl https://rclone.org/install.sh | sudo bash

# Genera el token OAuth. Abre el navegador automáticamente.
rclone authorize "drive"
```

Te pedirá:
- `Use auto config?` → **y** (abre el navegador local)
- Login a Google con la cuenta de backups
- Aceptar permisos para rclone (acceso a Drive)
- Volverá al terminal con un bloque que empieza por `{"access_token":"..."}`
- **Copia ese bloque JSON completo** (incluyendo las llaves) — lo pegarás en el VPS

**En el VPS** (sesión ssh):

```bash
sudo -E rclone config
```

Responde así:

| Pregunta | Respuesta |
|---|---|
| `e) Edit existing remote / n) New remote / ...` | `n` |
| `name>` | `gdrive` |
| `Storage>` | `drive` (escribe `drive` o el número que aparezca) |
| `client_id>` | déjalo vacío (Enter) † |
| `client_secret>` | vacío |
| `scope>` | `1` (Full access all files) |
| `service_account_file>` | vacío |
| `Edit advanced config?` | `n` |
| `Use auto config?` | **`n`** ← clave: el VPS no tiene navegador |
| `Enter verification code>` | **pega aquí el JSON que generaste en el portátil** |
| `Configure this as a Shared Drive?` | `n` |
| `Yes this is OK / Edit this remote / Delete` | `y` |
| menú principal | `q` (quit) |

† **Nota sobre el client_id**: Si lo dejas vacío, rclone usa su cliente OAuth
compartido — funciona pero está rate-limited globalmente (todos los usuarios de
rclone compiten). Para un único backup diario es **suficiente**. Si llegaras a
ver `rate limit exceeded`, crea el tuyo: https://rclone.org/drive/#making-your-own-client-id

### 2c. Validar la configuración

```bash
# Lista carpetas en tu Drive — debes ver "cfanalisis-backups"
rclone lsd gdrive:

# Lista contenido (vacío al principio)
rclone ls gdrive:cfanalisis-backups
```

Si algo falla, edita el remote con `rclone config` → `e` → `gdrive` y revisa.

### 2d. Primer backup y cron

```bash
# Ejecutar manualmente la primera vez para validar
sudo -E /apps/backup/pg_backup.sh
tail -50 /apps/backup/backup.log

# Verificar que llegó al Drive
rclone ls gdrive:cfanalisis-backups

# Cron diario 3:00 AM Madrid
sudo crontab -e
# Añadir:
# 0 3 * * * /apps/backup/pg_backup.sh >> /apps/backup/backup.log 2>&1
```

**Probar restore (en una base de pruebas, NO en producción):**

```bash
sudo -E /apps/backup/restore.sh latest --dry-run
```

### 2e. Si la cuenta es de Google Workspace (opcional)

Si en vez de una cuenta Gmail normal usas una cuenta de Workspace de tu
organización, considera crear un **service account** en Google Cloud Console
con acceso solo a la carpeta `cfanalisis-backups`. Es más limpio que OAuth de
usuario (no expira, no hay riesgo de revocación si cambias la contraseña).
Pasos: https://rclone.org/drive/#service-account-support

---

## Bloque 2 — PgBouncer

```bash
sudo apt update && sudo apt install -y pgbouncer

# Copiar config
sudo cp scripts/vps/pgbouncer.ini /etc/pgbouncer/pgbouncer.ini
sudo chown postgres:postgres /etc/pgbouncer/pgbouncer.ini
sudo chmod 640 /etc/pgbouncer/pgbouncer.ini

# Generar userlist.txt con el hash md5 actual del usuario cfanalisis
sudo -u postgres psql -d cfanalisis -tAc \
  "SELECT '\"' || rolname || '\" \"' || rolpassword || '\"' \
   FROM pg_authid WHERE rolname = 'cfanalisis';" \
  | sudo tee /etc/pgbouncer/userlist.txt
sudo chown postgres:postgres /etc/pgbouncer/userlist.txt
sudo chmod 640 /etc/pgbouncer/userlist.txt

# Habilitar y arrancar
sudo systemctl enable pgbouncer
sudo systemctl restart pgbouncer
sudo systemctl status pgbouncer

# Verificar
psql -h 127.0.0.1 -p 6432 -U cfanalisis cfanalisis -c 'SELECT 1;'
```

**Cambio coordinado del DATABASE_URL** (sólo después de validar la conexión por 6432):

```bash
sudo -E $EDITOR /apps/futbol/.env
# Cambiar el puerto de 5432 → 6432 en DATABASE_URL y desplegar
```

---

## Bloque 3 — Caddy HTTPS

```bash
# 1. Instalar Caddy (método oficial)
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' \
  | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' \
  | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy

# 2. Copiar Caddyfile
sudo cp scripts/vps/Caddyfile /etc/caddy/Caddyfile
sudo mkdir -p /var/log/caddy
sudo chown caddy:caddy /var/log/caddy

# 3. Abrir 443 (y 80 para validación ACME)
sudo ufw allow 80
sudo ufw allow 443

# 4. Habilitar y arrancar
sudo systemctl enable caddy
sudo systemctl restart caddy
sudo systemctl status caddy

# 5. Verificar HTTPS (Let's Encrypt tarda ~30s la primera vez)
curl -I https://cfanalisis.com/api/health
```

**Pre-requisito DNS**: `cfanalisis.com` debe apuntar a la IP del VPS antes de arrancar Caddy. Si el DNS no resuelve, Caddy fallará el challenge HTTP-01.

**Acción manual en panel de Arsys**: confirmar que el puerto 443 está abierto en el firewall del proveedor (no solo en UFW). Si no lo está, abrirlo desde el panel.

**No registres Caddy en PM2** — Caddy se gestiona via systemd con restart automático (`Restart=on-failure` ya viene en su service unit).

---

## Bloque 5 — Health check externo

```bash
sudo mkdir -p /apps/scripts
sudo cp scripts/vps/health_check.sh /apps/scripts/
sudo cp scripts/vps/health.env.example /apps/scripts/health.env
sudo chown root:root /apps/scripts/health_check.sh /apps/scripts/health.env
sudo chmod +x /apps/scripts/health_check.sh
sudo chmod 600 /apps/scripts/health.env
sudo $EDITOR /apps/scripts/health.env  # rellenar token y chat id

# Cron cada 5 minutos
sudo crontab -e
# Añadir:
# */5 * * * * /apps/scripts/health_check.sh >> /apps/scripts/health.log 2>&1
```

**Para BetterUptime / UptimeRobot**:
- URL: `https://cfanalisis.com/api/health`
- Método: GET
- Expected status: `200`
- Expected body contains: `"status":"ok"`
- Frecuencia recomendada: 1 minuto
- Webhook de alerta al bot Telegram `@cfanalisis_bot` (chat ID se incluye en `health.env`).

---

## Bloque 6 — staging privado y observabilidad

Después de un backup integral del VPS y con una release web válida:

```bash
cd /apps/futbol
sudo bash scripts/vps/provision-staging.sh
sudo bash scripts/vps/install-observability.sh
```

El staging queda en `127.0.0.1:3100`; Grafana en `127.0.0.1:3300` y Prometheus
en `127.0.0.1:9090`. No añadir estos puertos a Caddy/UFW. Los accesos, SLO y
procedimientos están en `docs/enterprise/`.

Instalar los crons complementarios (el backup PostgreSQL diario histórico
permanece en el crontab de root):

```bash
sudo install -m 0644 ops/cron/cfanalisis-enterprise /etc/cron.d/cfanalisis-enterprise
sudo systemctl is-active cron
```
