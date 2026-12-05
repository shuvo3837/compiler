# Alternative: Vercel frontend + self-hosted backend on a VPS

> **The recommended deployment is [CLOUD_DEPLOYMENT_GUIDE.md](CLOUD_DEPLOYMENT_GUIDE.md)** (Vercel + Railway + Judge0), which needs no server of your own. This page describes an older alternative: running the backend in local Docker mode on a Linux VPS that you administer. In that setup, user programs run in Docker containers on your server, so read the security notes in [backend/README.md](../backend/README.md#security-model-and-limitations) first. Where this page says `VITE_API_URL`, `VITE_API_BASE_URL` is now preferred; both are read.

```text
Browser ──> https://<your-project>.vercel.app      (frontend on Vercel, static files)
   │
   └── API calls ──> https://api.<your-domain>      (Caddy, HTTPS)
                        └── http://127.0.0.1:3001   (CodeCompileX backend, Node.js)
                               └── docker run ──> unicompiler-toolchain:local
```

**Why the backend can't run on Vercel:** Vercel runs static files and short serverless functions. It does not provide Docker, GCC, G++ or a JDK, so the backend must run on a server you control, such as a Linux VPS with Docker.

## 1. Frontend on Vercel

The Vercel project is `unicompiler`, linked from `frontend/` (`frontend/.vercel/project.json`, which git ignores). `frontend/vercel.json` builds with Vite and rewrites every path to `index.html`, so refreshing `/about` or opening `/compiler` directly works.

### Set the backend URL

`VITE_API_URL` is compiled into the JavaScript **at build time**. Set it in Vercel before deploying, and redeploy whenever it changes:

```powershell
cd frontend
npx vercel env add VITE_API_URL production   # enter: https://api.<your-domain>
```

Or set it in the Vercel dashboard under Project → Settings → Environment Variables. Without it, the deployed site calls `http://127.0.0.1:3001`, so Run code shows "Cannot connect to the backend".

### Deploy

```powershell
cd frontend
npx vercel deploy --prod
```

### Git-connected deployments

The Vercel project is also connected to the GitHub repository, so every push starts a Vercel build. The repository root has no `package.json`, so those builds **fail** unless you set Project → Settings → Build and Deployment → **Root Directory** to `frontend`. Choose one method:

- **Deploy from the CLI** (above): leave Root Directory empty and ignore or disable Git deployments.
- **Deploy by `git push`**: set Root Directory to `frontend`. After that, don't run `vercel deploy` from inside `frontend/`, because Vercel would look for `frontend/frontend`.

## 2. Backend on a Linux server

Tested target: Ubuntu 24.04 LTS, 2 vCPU / 4 GB RAM or more. Use a server dedicated to CodeCompileX. **Anyone who can open the website can run code on it.**

### Install Docker, Node.js 22 and Caddy

```bash
sudo apt update && sudo apt install -y ca-certificates curl git caddy
curl -fsSL https://get.docker.com | sudo sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

### Create a service user and get the code

```bash
sudo useradd --system --create-home --home-dir /opt/unicompiler --shell /usr/sbin/nologin unicompiler
sudo usermod -aG docker unicompiler        # needed to start compiler containers
sudo -u unicompiler git clone https://github.com/shuvo3837/compiler.git /opt/unicompiler/app
cd /opt/unicompiler/app/backend
sudo -u unicompiler npm ci --omit=dev
sudo -u unicompiler docker build -t unicompiler-toolchain:local -f Dockerfile.toolchain .
```

Membership of the `docker` group is equivalent to root on that machine. That is one more reason to keep this server dedicated.

### Configure `backend/.env`

```bash
sudo -u unicompiler tee /opt/unicompiler/app/backend/.env > /dev/null <<'EOF'
PORT=3001
NODE_ENV=production
CORS_ORIGINS=https://<your-project>.vercel.app
TRUST_PROXY=loopback
EOF
```

- `CORS_ORIGINS` must exactly match the address in the browser bar of the Vercel site: scheme and host, with no trailing slash. List extra domains separated by commas.
- `TRUST_PROXY=loopback` makes the per-visitor rate limit (20 compile requests per minute) see real visitor addresses instead of Caddy's `127.0.0.1`. Use it only with a proxy on the same machine.
- The backend keeps listening on `127.0.0.1`; only Caddy is reachable from the internet.

### Run it as a service

```bash
sudo tee /etc/systemd/system/unicompiler.service > /dev/null <<'EOF'
[Unit]
Description=CodeCompileX backend
After=network-online.target docker.service
Requires=docker.service

[Service]
User=unicompiler
WorkingDirectory=/opt/unicompiler/app/backend
ExecStart=/usr/bin/node server.js
Restart=on-failure

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now unicompiler
```

### HTTPS with Caddy

The Vercel site is served over HTTPS, and browsers block requests from an HTTPS page to a plain-HTTP API. The backend therefore needs HTTPS. Point a DNS `A` record such as `api.<your-domain>` at the server's IP address. Without a domain, `<server-ip-with-dashes>.sslip.io` works, for example `203-0-113-10.sslip.io`. Then:

```bash
sudo tee /etc/caddy/Caddyfile > /dev/null <<'EOF'
api.<your-domain> {
    reverse_proxy 127.0.0.1:3001
}
EOF
sudo systemctl reload caddy
```

Caddy obtains and renews the certificate automatically. Open ports 80 and 443 in the server's firewall; don't open port 3001.

### Verify on the server

```bash
curl -s https://api.<your-domain>/api/health
curl -s https://api.<your-domain>/api/run -H 'content-type: application/json' \
  -d '{"filename":"hello.c","sourceCode":"#include <stdio.h>\nint main(void){puts(\"ok\");}\n"}'
cd /opt/unicompiler/app/backend && sudo -u unicompiler npm test   # Docker tests run here, not skipped
```

## 3. Connect them

1. Set `VITE_API_URL=https://api.<your-domain>` in Vercel (Production) and redeploy the frontend.
2. Put the Vercel URL in `CORS_ORIGINS` on the server, then run `sudo systemctl restart unicompiler`.
3. Open the Vercel site, then use **Run code** and **Show all compiler steps** on the C, C++ and Java examples.

## Security: read before going public

Compiled programs run in Docker containers with no network, a read-only root, dropped capabilities, and CPU/memory/process/time limits. Requests are rate-limited per visitor and capped at 8 concurrent jobs. This is a reasonable setup for a class demo, but **it is not a hardened public sandbox**:

- Containers share the host kernel, so a kernel or Docker escape compromises the server. For wider use, run containers under gVisor (`runsc`) or in disposable VMs.
- There is no login. Anyone with the URL can use your server's CPU. Share the link only with the people who need it, and take the server down when the demo is over.
- Keep the OS, Docker and the toolchain image updated (`docker build --pull ...`).
