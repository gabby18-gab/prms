# Deployment guide

PRMS is a single Node.js process (Express API + built React SPA) backed by PostgreSQL.
That makes it small enough for a shop PC, a VPS or a small managed container host. This
guide covers the production checklist, Docker Compose and manual deployments, TLS/reverse
proxy, backups, key management and upgrades.

---

## 1. Topology

```
           HTTPS (443)                HTTP (5000, loopback / docker network)
 Browser ───────────────▶ Reverse proxy ───────────────▶ PRMS (Express API + client/dist)
                          (TLS, HSTS)                         │
                                                              ▼
                                                    PostgreSQL 17 (5432)
```

- The API serves the compiled SPA on the same origin, so production needs no CORS entries
  for the bundled client and no separate static host.
- All API state (sessions, devices, policies, rentals…) lives in PostgreSQL. The API process
  is stateless apart from an in-memory cache of Google access tokens and the in-memory rate
  limiter — run **one** API instance unless you accept per-instance rate limiting, and use
  sticky sessions if you scale out.
- PostgreSQL does not need to be reachable from the internet. Publish it only to the app
  container/network.

Minimum host: 1 vCPU, 1 GB RAM, 10 GB disk for a single shop with 10–30 devices. The larger
consumer is PostgreSQL and logs, not PRMS itself.

## 2. Production checklist (do these before real use)

- [ ] Generate a strong `PROVIDER_ENCRYPTION_KEY` and store it in a secret manager, not only
      on the server disk. Losing it makes saved Android credentials unreadable.
- [ ] Set a strong, unique `ADMIN_PASSWORD` (or change the password after first sign-in).
      Never keep `Admin@12345!` on a reachable deployment.
- [ ] Leave `ENABLE_DEMO_MODE=false` and `SEED_DEMO_DATA=false`. PRMS is real-device-only by
      default: seeding creates the administrator, settings, the app catalog and starter
      policies, and never creates simulated devices, groups or rentals.
- [ ] Serve only over HTTPS. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, `TRUST_PROXY=1`
      (adjust if your proxy chain is longer), and `CLIENT_ORIGIN=https://your-domain`.
- [ ] Restrict PostgreSQL with a dedicated role/password and firewall rules.
- [ ] Schedule database backups and test a restore once.
- [ ] Complete the checklist in [ANDROID_ENTERPRISE.md](ANDROID_ENTERPRISE.md) and verify
      the Android Enterprise connection before registering real phones. Until Google is
      connected, newly registered devices stay `Not enrolled` and policy syncs report
      `Not configured` — nothing is simulated.
- [ ] Confirm Google's current Permissible Usage policy and quotas allow your use case
      (see ANDROID_ENTERPRISE.md section 2) before relying on production access.
- [ ] Decide who can reach the admin UI. It is a single-admin console; put it behind your
      VPN/zero-trust proxy or IP allowlist if the shop does not need public access.

## 3. Option A — Docker Compose (recommended)

Prerequisites: Docker Engine 24+ with Compose v2, a hostname, TLS (Caddy/nginx/Traefik or a
cloud load balancer).

```bash
git clone <your-repo-url> prms && cd prms
cp .env.example .env
# edit .env:
#   POSTGRES_PASSWORD=<long random>
#   PROVIDER_ENCRYPTION_KEY=<node -e "console.log(require('crypto').randomBytes(32).toString('base64'))">
#   ADMIN_EMAIL / ADMIN_PASSWORD
#   SEED_DEMO_DATA=false
#   COOKIE_SECURE=true
#   TRUST_PROXY=1
#   CLIENT_ORIGIN=https://prms.example.com
#   APP_PORT=127.0.0.1:5000   (bind to loopback; the reverse proxy is the only public entry)

docker compose up -d --build
docker compose ps
```

First run only:

```bash
docker compose exec app node prisma/seed.js
```

Open `https://your-domain` through the reverse proxy. The app container applies pending
migrations on every start.

Upgrade:

```bash
git pull
docker compose build app
docker compose up -d
```

Backup / restore:

```bash
# backup (custom format, compressed)
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc > backup-$(date +%F).dump

# restore into a fresh database (stop the app first or expect brief errors)
docker compose stop app
docker compose exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists < backup-YYYY-MM-DD.dump
docker compose start app
```

Notes:

- The compose file does not publish PostgreSQL. Uncomment the `ports:` block in
  `docker-compose.yml` only for temporary local administration and bind it to `127.0.0.1`.
- The `.env` file is used by Compose for interpolation and by the `app` container via
  `env_file`. It is git-ignored. Restrict its permissions (`chmod 600 .env`).
- `DATABASE_URL` inside the container is assembled from `POSTGRES_USER/PASSWORD/DB` by the
  compose file; the value in `.env` is used for host-side tools.

## 4. Option B — manual VM (Node + systemd + PostgreSQL + nginx/Caddy)

Tested target: Ubuntu 24.04 LTS or any modern Linux with Node.js 22 LTS and PostgreSQL 16/17.

```bash
# 1. System packages (example: Ubuntu)
sudo apt update && sudo apt install -y postgresql nginx git
# Node 22 via your preferred method (NodeSource, nvm, distro packages)

# 2. Database
sudo -u postgres psql -c "CREATE ROLE prms LOGIN PASSWORD 'change-me';"
sudo -u postgres psql -c "CREATE DATABASE prms OWNER prms;"

# 3. Application
sudo useradd --system --create-home --shell /usr/sbin/nologin prms
sudo -u prms git clone <your-repo-url> /opt/prms
cd /opt/prms
sudo -u prms npm run install:all
sudo -u prms npm run build

# 4. Environment
sudo -u prms cp server/.env.example server/.env
# edit /opt/prms/server/.env  (chmod 600, owned by prms)
#   NODE_ENV=production
#   PORT=5000
#   DATABASE_URL=postgresql://prms:change-me@127.0.0.1:5432/prms?schema=public
#   CLIENT_ORIGIN=https://prms.example.com
#   PROVIDER_ENCRYPTION_KEY=...
#   COOKIE_SECURE=true
#   TRUST_PROXY=1
#   SEED_DEMO_DATA=false
#   ADMIN_EMAIL / ADMIN_PASSWORD

# 5. Migrate + seed first admin (first run only)
cd /opt/prms
sudo -u prms npm run db:deploy
sudo -u prms npm run db:seed
```

### systemd unit

`/etc/systemd/system/prms.service`:

```ini
[Unit]
Description=PRMS - Phone Rental Management System
After=network.target postgresql.service
Wants=postgresql.service

[Service]
Type=simple
User=prms
Group=prms
WorkingDirectory=/opt/prms/server
ExecStart=/usr/bin/env node src/server.js
Restart=on-failure
RestartSec=5
Environment=NODE_ENV=production
# Optional: load secrets from an EnvironmentFile instead of server/.env
# EnvironmentFile=/etc/prms/prms.env
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/prms/server
KillSignal=SIGTERM
TimeoutStopSec=15

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now prms
sudo systemctl status prms
curl -fsS http://127.0.0.1:5000/api/health
```

The server handles `SIGINT`/`SIGTERM` with a graceful shutdown (stops accepting
connections, disconnects Prisma).

### Reverse proxy examples

**Caddy** (automatic HTTPS) — `/etc/caddy/Caddyfile`:

```caddyfile
prms.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:5000 {
        header_up X-Forwarded-For {remote_host}
        header_up X-Forwarded-Proto {scheme}
    }
    header {
        Strict-Transport-Security "max-age=31536000; includeSubDomains"
        X-Content-Type-Options nosniff
        Referrer-Policy strict-origin-when-cross-origin
        -Server
    }
}
```

**nginx**:

```nginx
server {
    listen 80;
    server_name prms.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name prms.example.com;

    ssl_certificate     /etc/letsencrypt/live/prms.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/prms.example.com/privkey.pem;

    client_max_body_size 2m;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
```

PRMS already sets its own security headers (Helmet: CSP, HSTS in production, frame
ancestors none, etc.), so the proxy only needs TLS and forwarding headers. Set
`CLIENT_ORIGIN=https://prms.example.com` and `TRUST_PROXY=1`.

## 5. Configuration reference

See the environment variable tables in [README.md](../README.md#environment-variables).
Production-critical values:

| Variable | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `COOKIE_SECURE` | `true` (also implied by `NODE_ENV=production`) |
| `TRUST_PROXY` | `1` behind one proxy hop |
| `CLIENT_ORIGIN` | `https://your-domain` (comma-separated if several) |
| `ENABLE_DEMO_MODE` | `false` (never enable in production) |
| `SEED_DEMO_DATA` | `false` (only seeds the optional simulation inventory when `ENABLE_DEMO_MODE=true`) |
| `DEVICE_PROVIDER` | `ANDROID_MANAGEMENT` |
| `PROVIDER_ENCRYPTION_KEY` | 32 random bytes, base64, kept in secret storage |
| `DATABASE_URL` | Dedicated DB user with a strong password, `sslmode=require` if remote |

Do not commit `.env`; only `.env.example` templates belong in git.

## 6. Secrets and key management

| Secret | Where it lives | Rotation |
| --- | --- | --- |
| Admin password | bcrypt hash in `admins` | Settings → Account → Change password (revokes other sessions). |
| Session tokens | SHA-256 hash in `sessions`; raw token only in the browser cookie | Sign out; revoke sessions; delete expired rows (`sessions` is pruned/ignored once expired). |
| `PROVIDER_ENCRYPTION_KEY` | Server environment / secret manager | No built-in re-encryption tool. To rotate: decrypt with the old key, set the new key, re-save the service-account JSON in Settings, then destroy the old key. |
| Google service-account JSON | AES-256-GCM ciphertext in `provider_configurations` | In Google Cloud create a new key, paste it in Settings → Device provider → Save & verify, then disable/delete the old key in Google Cloud. |
| Database password | Environment / Compose `.env` | `ALTER ROLE`, update env, restart app. |

The service-account key is never sent back to the browser; the UI only shows the credential
email, project ID, enterprise name and verification timestamps. Do not enable the server
environment variable `GOOGLE_SERVICE_ACCOUNT_JSON` unless you prefer env-based secrets; the
UI-saved encrypted value is the recommended path.

## 7. Backups and recovery

What to back up:

1. PostgreSQL database (required) — `pg_dump -Fc` nightly or managed automated backups;
   keep at least 14 daily copies off-host.
2. `PROVIDER_ENCRYPTION_KEY` and `.env` (in a secret manager, not next to the backups).
3. Optionally the `server/.env` non-secret settings.

Restore drill:

```bash
createdb -h 127.0.0.1 -U prms prms_restore
pg_restore -h 127.0.0.1 -U prms -d prms_restore --no-owner backup.dump
# Point a staging instance's DATABASE_URL at prms_restore and check the dashboard.
```

Without `PROVIDER_ENCRYPTION_KEY`, the restored database still works for inventory and
rentals, but saved Android credentials cannot be decrypted, so devices stay `Not enrolled`
and syncs report `Not configured`; re-save the JSON key in Settings to recover the Android
Enterprise connection.

## 8. Upgrades and migrations

1. Take a database backup.
2. Pull the new code / build the new image.
3. Apply migrations: `npm run db:deploy` (manual) or restart the container (Docker).
4. Restart the app, check `GET /api/health` and sign in.

Migrations are additive Prisma SQL in `server/prisma/migrations/`. Never edit an applied
migration in production; create a new one with `npm run db:migrate` in development.

## 9. Monitoring and troubleshooting

- Liveness: `GET /api/health` returns `200 {status:"ok",database:"connected"}`; returns `503`
  when PostgreSQL is unreachable. The Docker image has a built-in `HEALTHCHECK` using it.
- Logs: the server logs startup and unhandled errors (including method/path) to stdout. It
  never logs passwords, session tokens or service-account keys. Ship stdout via your
  process manager / container runtime.
- Audit: use **Activity Logs** for administrative history (who changed which device, policy,
  rental or provider setting).
- Rate-limit 429s: if staff share one NAT IP and hit the login limit, wait 15 minutes; tune
  limits in `server/src/app.js` / `routes/auth.routes.js` if your threat model allows.
- `trust proxy` misconfigured (all clients look like the proxy IP): check `TRUST_PROXY`.
- Session cookie not sticking behind HTTPS: `CLIENT_ORIGIN` must match the exact browser
  origin (scheme + host + port) and `COOKIE_SECURE=true` requires HTTPS.
- Android verification errors: see the troubleshooting table in
  [ANDROID_ENTERPRISE.md](ANDROID_ENTERPRISE.md#5-troubleshooting).

## 10. Scaling notes

For one shop (10–30 phones) a single process is ample. If you grow:

- Sessions are in PostgreSQL, so multiple API instances can share logins.
- Rate limiting is in-memory per instance; use a shared store (e.g. a rate-limit store
  backed by Redis) before scaling horizontally if rate limits matter.
- The Google access-token cache is per instance; each instance simply fetches its own token.
- Static assets (`client/dist/assets/*`) are content-hashed; serve them via a CDN or the
  reverse proxy cache if you like. The SPA shell (`index.html`) is tiny.
- Rental / audit tables grow slowly; the audit list is paginated and indexed. No special
  retention job is included; archive `audit_logs` older than a year if desired.
