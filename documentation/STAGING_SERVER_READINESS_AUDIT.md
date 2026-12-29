# STAGING SERVER READINESS AUDIT

**Project:** DeliveryCaptain (Bellary Online)  
**Date:** 2026-12-29  
**Suitable Server Identified:** **NO** (no remote server access, credentials, or owner server designation is available)

---

## 1. Authorized Local Inspection Summary

*Note: This inspects the local Windows development workstation ONLY — NOT a staging server.*

| Metric / Tool | Local Windows Result | Suitable for Staging Server? |
|---|---|---|
| CPU Logical Cores | `12` | Local dev host only |
| Total / Free RAM | `15.4 GB` / `7.4 GB` | Local dev host only |
| Docker / Podman | **NOT FOUND** (prohibited locally) | **NO** |
| PostgreSQL (`psql`), Redis, MinIO | **NOT FOUND** | **NO** |
| Android `adb` / `gradle` | **NOT FOUND** | **NO** |
| QELVORA / Bellary Online | `D:\qelvora.in\bellaryonline` untouched (`36b0e95`) | **DO NOT USE** |

---

## 2. Exact Minimum Requirements for an Isolated Staging Server

| Resource | Recommended Minimum (Staging) | Recommended (Production Pilot) |
|---|---|---|
| OS | Ubuntu 22.04 LTS or 24.04 LTS (64-bit) | Ubuntu 22.04 LTS or 24.04 LTS (64-bit) |
| CPU | 4 vCPU | 6+ vCPU |
| RAM | 8 GB | 8–16 GB |
| Disk | 50 GB SSD (plus backup space) | 80–120 GB SSD (plus off-host backups) |
| Software | Docker Engine + Compose v2, Nginx/Caddy, Certbot, `postgresql-client`, `curl`, `openssl` | Same + monitoring agent / Prometheus exporter |
| Public Ports | `80`, `443`, restricted SSH (`22`) | `80`, `443`, restricted SSH (`22`) |
| Internal Ports | `5432`, `6379`, `9000`, `9001`, `5100` (blocked externally; `127.0.0.1:5100` only) | Same |
| Isolation | Separate VM/VPS preferred; zero shared DB, Redis, MinIO, Nginx blocks, or volumes with Bellary Online / QELVORA | Dedicated VM/VPS mandatory |

---

## 3. Manual Read-Only Audit Commands (Run by Owner on Candidate Server)

Copy and execute these **read-only** commands on the candidate isolated Linux server (do NOT install, stop, restart, or edit anything):

```sh
# 1. Host identity, OS, CPU, RAM, disk
hostname -f; lsb_release -a 2>/dev/null || cat /etc/os-release
nproc; free -h; df -h

# 2. Running services & listening ports
systemctl list-units --type=service --state=running --no-pager
sudo ss -tulpn

# 3. Docker & Compose availability and existing objects
docker --version 2>&1; docker compose version 2>&1
docker ps -a --format "table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}" 2>&1
docker network ls 2>&1
docker volume ls 2>&1

# 4. Existing web server / reverse proxy configs (names only — do NOT modify)
nginx -v 2>&1; ls -la /etc/nginx/sites-enabled/ /etc/nginx/conf.d/ 2>&1

# 5. Existing PostgreSQL / Redis / MinIO processes (read-only)
pg_lsclusters 2>&1 || which psql 2>&1
ps aux | grep -E "postgres|redis|minio|node|pm2" | grep -v grep

# 6. Firewall status
sudo ufw status verbose 2>&1 || sudo iptables -L -n -v | head -n 40
```

Share the output (redacting any private IPs/secrets if desired) so isolation and port/resource conflicts can be confirmed before requesting deployment approval.
