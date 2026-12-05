# CodeCompileX cloud deployment guide

> **Zero-cost alternative:** this guide uses Railway and Judge0, which are not free. For a $0 setup (Vercel Hobby + Render free, programs run in the visitor's browser), see [ZERO_COST_DEPLOYMENT.md](ZERO_COST_DEPLOYMENT.md). The production `Dockerfile` now defaults to `EXECUTION_PROVIDER=browser`; for this guide set `EXECUTION_PROVIDER=judge0` in the Railway variables.

This guide puts CodeCompileX online so that it keeps working when your own computer is switched off. It uses three hosted services:

```text
Browser
  │
  ├── https://<project>.vercel.app           Vercel: the React site (static files, global CDN)
  │
  └── https://<service>.up.railway.app/api   Railway: the Express backend (always-on container)
         │
         ├── Compiler analysis (6 stages)     GCC 12, G++ 12, Clang 14, javac/javap 17,
         │                                    installed inside the backend container.
         │                                    The analysis never runs the user's program.
         │
         └── Run code                         Judge0: a separate, isolated code-execution service.
                                              The backend forwards the source and stdin and
                                              returns stdout, stderr, exit code, time and memory.
```

| Part | Where it runs | Folder | Cost |
|---|---|---|---|
| Frontend | Vercel | `frontend/` | Hobby plan is free |
| Backend API + compiler analysis | Railway | `backend/` | Trial credit, then a paid plan (see [Costs](#7-costs)) |
| Program execution | A hosted Judge0 provider | none (external) | Depends on the provider (see [Judge0](#3-judge0-execution-service)) |

Nothing in this setup uses your PC, Docker Desktop or a tunnel. Railway builds `backend/Dockerfile` on its own servers.

**Why user programs do not run inside the backend:** the backend is public. Running arbitrary programs in the same process or container as the API, and next to its secrets, is unsafe. Only Judge0 executes programs. The backend container only runs compilers on the submitted file: preprocessing, parsing, emitting IR, assembly and bytecode, and disassembly. Those compilers run as a separate unprivileged user (uid 10001) that cannot read the server's environment variables, with memory, file-size, process and time limits.

Do the steps in this order: **Judge0 → Railway → Vercel → verification.**

---

## 1. Before you start

You need:

- The GitHub repository (`shuvo3837/compiler`) with the current code pushed to `main`.
- A Railway account (<https://railway.com>). You can sign in with GitHub.
- A Vercel account. The project `unicompiler` already exists.
- Credentials for a Judge0 provider (section 3).

Every secret goes into the Railway dashboard only: never into the code, the frontend, Vercel or GitHub. `backend/.env.production.example` lists every backend variable, with no values.

---

## 2. Push the code

From the project root:

```powershell
git add -A
git status          # check: no .env file, only *.example files
git commit -m "Cloud deployment: Railway backend, Judge0 execution"
git push origin main
```

`git status` must not list `backend/.env` or `frontend/.env`. Both are ignored by `.gitignore`.

---

## 3. Judge0 (execution service)

### 3.1 Choose a provider

The backend works with any Judge0 CE–compatible API (Judge0 1.13.x). Check the provider's **current** limits and price before you subscribe. Hosted plans change, and none of them should be assumed free or permanent.

| Option | URL to use | Auth header (set automatically) | Notes |
|---|---|---|---|
| **Judge0 CE on RapidAPI** (the official hosted API) | `https://judge0-ce.p.rapidapi.com` | `X-RapidAPI-Key` (+ `X-RapidAPI-Host`) | Subscribe to a plan on <https://rapidapi.com/judge0-official/api/judge0-ce>. The plan page shows the daily request quota and the price per extra request. Recommended for this project. |
| Another hosted Judge0 provider | the provider's base URL | set `JUDGE0_AUTH_HEADER` to what the provider documents (`Authorization` sends `Bearer <key>`) | Check that it exposes the standard `/submissions` and `/languages` endpoints. |
| Self-hosted Judge0 | `https://judge0.<your-domain>` | `X-Auth-Token` | Needs its own Linux server (Judge0 runs in Docker with privileged containers, so it **cannot** run on Railway). You maintain it yourself. |

`https://ce.judge0.com` is Judge0's public documentation and demo instance. It is not offered as a production service, so do not point the backend at it.

### 3.2 Get the credentials (RapidAPI example)

1. Sign in at <https://rapidapi.com>, open **Judge0 CE**, choose **Pricing**, and subscribe to the plan you want. Read the quota and overage price first.
2. On the API's **Endpoints** page, copy your **X-RapidAPI-Key**.
3. Keep it for step 4.3. Do not paste it anywhere else.

### 3.3 What the backend sends

- `POST /submissions?base64_encoded=true&wait=false`, then polling `GET /submissions/{token}` every 0.75 s for up to 30 s. `wait=true` is not used: Judge0 recommends against it, and some hosted instances disable it.
- Every submission includes the source code, stdin, and the limits `cpu_time_limit` (5 s), `wall_time_limit` (10 s) and `memory_limit` (128000 KB). You can change these with variables (section 4.3).
- **C** → language 50, **C++** → 54, **Java** whose public class is `Main` → 62.
- **Any other Java class name** (for example `Hello.java`): Judge0's Java language requires the class to be `Main`. The backend therefore sends it as a *multi-file program* (language 89): a ZIP containing `Hello.java` plus `compile` and `run` scripts that call `javac` and `java Hello` from the Judge0 image.
- Judge0 statuses are mapped to the UI:
  - Compilation Error → compilation failed and the program is not run.
  - Runtime Error (NZEC, SIGSEGV, …) → failed with the exit code and stderr.
  - Time Limit Exceeded → HTTP 504.
  - Internal Error → HTTP 502.

### 3.4 Abuse and cost protection (already built in)

- At most 20 compile/run/analysis requests per client IP per minute (`RATE_LIMIT_PER_MINUTE`).
- At most `MAX_CONCURRENT_JOBS` (3 in the container) jobs at once.
- A server-wide cap of `JUDGE0_DAILY_SUBMISSION_LIMIT` (default 500) Judge0 submissions per UTC day. After that, Run code returns `429 DAILY_EXECUTION_LIMIT` until midnight UTC. Set the cap below your plan's daily quota so you cannot be billed for overage.
- Source code over 64 KiB or stdin over 64 KiB is rejected before Judge0 is called. Unsupported files are also rejected first.
- Every `/api/run` first goes through `/api/compile` in the browser, so code that does not compile never uses a Judge0 submission.

---

## 4. Railway (backend)

### 4.1 Create the service

1. Go to <https://railway.com/new> → **Deploy from GitHub repo** → choose `shuvo3837/compiler`. Allow Railway access to the repository if asked.
2. Open the new service → **Settings**:
   - **Source → Root Directory:** `/backend`
   - **Config-as-code → Railway Config File:** `/backend/railway.json`. Railway does not look for the config file relative to the root directory, so give the full path.
   - **Watch Paths** (optional): `/backend/**`, so frontend-only commits do not redeploy the backend.
3. Railway now finds `backend/Dockerfile`. `backend/railway.json` tells it to:
   - build with that Dockerfile
   - check `/api/health/live` before switching traffic to a new deployment (120 s timeout)
   - restart the container if it crashes (up to 5 retries)

The first build downloads GCC, Clang and OpenJDK, so it takes a few minutes. Later builds reuse the cached layers.

### 4.2 Build and start commands

There is nothing to enter: the Dockerfile defines both.

- **Build:** `npm ci --omit=dev` on `node:22-bookworm-slim`, plus `gcc g++ clang openjdk-17-jdk-headless`.
- **Start:** `node server.js`. It listens on `0.0.0.0:$PORT`; Railway sets `PORT` itself.

### 4.3 Variables

Service → **Variables** → **New Variable** (or **Raw Editor**). Required:

| Variable | Value |
|---|---|
| `FRONTEND_URL` | `https://unicompiler-beta.vercel.app` (your Vercel URL, no trailing slash) |
| `JUDGE0_API_URL` | e.g. `https://judge0-ce.p.rapidapi.com` |
| `JUDGE0_API_KEY` | your Judge0 key (secret) |

Optional:

| Variable | Default | Purpose |
|---|---|---|
| `CORS_ORIGINS` | empty | Extra allowed origins, comma-separated (custom domain, a fixed preview URL) |
| `JUDGE0_AUTH_HEADER` | `X-RapidAPI-Key` for `*.rapidapi.com`, else `X-Auth-Token` | Header that carries the key |
| `JUDGE0_LANGUAGE_ID_C` / `_CPP` / `_JAVA` / `_MULTI_FILE` | 50 / 54 / 62 / 89 | Change if your provider uses other IDs (step 6.2 shows them) |
| `JUDGE0_CPU_TIME_LIMIT` / `JUDGE0_WALL_TIME_LIMIT` | 5 / 10 seconds | Per-run limits |
| `JUDGE0_MEMORY_LIMIT_KB` | 128000 | Per-run memory limit |
| `JUDGE0_DAILY_SUBMISSION_LIMIT` | 500 | Cost cap; `0` disables it |
| `RATE_LIMIT_PER_MINUTE` | 20 | Requests per client IP per minute |
| `MAX_CONCURRENT_JOBS` | 3 | Compiler/run jobs handled at once |

Already set in the Dockerfile (leave them alone): `NODE_ENV=production`, `HOST=0.0.0.0`, `TOOLCHAIN_MODE=native`, `WORKSPACE_ROOT=/tmp/unicompiler-workspaces`, `COMPILER_UID/GID=10001`, `TRUST_PROXY=1`. The Dockerfile defaults to `EXECUTION_PROVIDER=browser`: for this Judge0 setup, add the variable `EXECUTION_PROVIDER=judge0`.

Saving variables triggers a redeploy.

### 4.4 Public URL

Service → **Settings → Networking → Generate Domain**. Railway normally detects the port. If it asks, enter the port from the log line `listening at http://0.0.0.0:<port>` (Railway sets `PORT`; the image default is 8080). You get a URL such as `https://unicompiler-backend-production.up.railway.app`. This is the backend URL used in step 5.

### 4.5 Check the deployment logs

In **Deployments → View logs** you should see:

```text
CodeCompileX backend listening at http://0.0.0.0:<port>
Mode: production; toolchain: native; execution: judge0
Allowed browser origins: https://unicompiler-beta.vercel.app
Workspaces: /tmp/unicompiler-workspaces
Judge0: https://judge0-ce.p.rapidapi.com; key set
```

The key itself is never logged. A line starting with `WARNING:` means a required variable is missing.

---

## 5. Vercel (frontend)

The project `unicompiler` already deploys from the same GitHub repository.

1. **Settings → General → Build & Development Settings:**
   - **Root Directory:** `frontend`
   - **Framework Preset:** Vite. `frontend/vercel.json` also sets these, so the defaults are fine:
     - **Install Command:** `npm ci`
     - **Build Command:** `npm run build`
     - **Output Directory:** `dist`
2. **Settings → Environment Variables → Add:**
   - **Key:** `VITE_API_BASE_URL`
   - **Value:** the Railway URL from 4.4, e.g. `https://unicompiler-backend-production.up.railway.app` (no `/api`, no trailing slash)
   - **Environments:** Production (and Preview if you use preview deployments)

   This value is public: it is compiled into the JavaScript bundle. Never put the Judge0 key in Vercel.
3. **Deployments → ⋯ → Redeploy** on the latest production deployment. Vite reads `VITE_API_BASE_URL` **at build time**, so a change has no effect until the next build.

`frontend/vercel.json` rewrites every path to `index.html`, so opening `/compiler` directly or refreshing `/about` works.

A production build without `VITE_API_BASE_URL` shows "This deployment has no backend address configured (VITE_API_BASE_URL)…" instead of quietly calling `localhost`.

### Custom domain (optional)

1. Vercel → **Settings → Domains → Add** → for example `unicompiler.example.com`. Create the DNS record Vercel shows at your DNS provider.
2. Railway → **Variables** → set `CORS_ORIGINS=https://unicompiler.example.com`. Keep `FRONTEND_URL` as well if the `vercel.app` URL should keep working.
3. If you want an API domain too (`api.example.com`), add it in Railway → **Networking → Custom Domain**. Then update `VITE_API_BASE_URL` in Vercel and redeploy the frontend.

**Preview deployments** get changing URLs that the backend does not allow (CORS). To test one, add its exact URL to `CORS_ORIGINS`.

---

## 6. Verify production

Replace `$api` with your Railway URL.

### 6.1 Backend alive

```powershell
$api = 'https://<service>.up.railway.app'
Invoke-RestMethod "$api/api/health/live"
# status ok, backendStatus online
Invoke-RestMethod "$api/api/health" | Select-Object environment, toolchainMode, executionProvider, executionConfigured, sandboxAvailable, gccVersion, javaVersion, toolchainError | Format-List
```

Expected:
- `environment` is `production`
- `toolchainMode` is `native`
- `executionProvider` is `judge0`
- `executionConfigured` and `sandboxAvailable` are `True`
- GCC and Java versions are shown
- `toolchainError` is empty

### 6.2 Judge0 reachable, key valid, languages present

```powershell
(Invoke-RestMethod "$api/api/health/execution").judge0 | ConvertTo-Json -Depth 4
```

Expected:
- `reachable: true` and `error: null`
- `available: true` for `c`, `cpp`, `java` and `multiFile`, with the provider's compiler names

Each check uses one `/languages` request and is cached for 10 minutes. If something fails, `error` names the problem: an authentication failure means a wrong key or header, and "not listed" means a wrong language ID.

### 6.3 CORS

```powershell
curl.exe -s -o NUL -w "%{http_code}`n" -X OPTIONS "$api/api/run" -H "Origin: https://unicompiler-beta.vercel.app" -H "Access-Control-Request-Method: POST"   # 204
curl.exe -s -o NUL -w "%{http_code}`n" "$api/api/health/live" -H "Origin: https://example.com"                                                             # 403
```

### 6.4 In the browser

Open the Vercel URL, go to **Open compiler**, and check:

| Test | Expected |
|---|---|
| Run `hello.c`, `hello.cpp`, `Hello.java` | Program output, then `[Program finished with exit code 0.]`. Compiler Logs shows `Executed by: judge0`, CPU time and memory. |
| **Input** tab: type `3 4`, run a program that reads two numbers | The program receives the input |
| Remove a `;` and run | Compilation Errors tab with the real GCC/javac message; the program is not run |
| `int *p = 0; *p = 1;` in C | Execution Errors tab, runtime error with exit code / signal |
| `while(1){}` | "Time limit exceeded (limits: 5s CPU, 10s wall clock)." (HTTP 504) |
| **Show all compiler steps** for C, C++, Java | Six stage cards. C/C++ are all completed. Java shows Code Optimization as *not available*, because javac does not optimize and JVM JIT activity is not captured. Each card has a download button that returns the file. |
| Open `<vercel-url>/about` directly, then refresh | The page loads (no 404) |

---

## 7. Costs

Prices were checked in December 2026 from the pages linked below. They change, so confirm them on the provider's own pricing page before subscribing.

| Service | What you pay | Estimate for a class project |
|---|---|---|
| Vercel Hobby | Free for personal, non-commercial projects | $0 |
| Railway | New accounts get a one-time trial credit (reported as $5 for 30 days, no card). After that, the **Hobby plan is $5/month**, which includes $5 of usage. Usage is billed per resource (RAM, CPU, egress). | About $5–10/month. An idle Node container with the toolchain uses a few hundred MB of RAM. Usage rises with compile traffic. |
| Judge0 on RapidAPI | Plan-dependent. Third-party comparisons in 2026 list paid tiers of about $45, $90 and $170 a month, and overage of roughly $0.0017 per submission. RapidAPI's plan page is the authority, including whether a free Basic tier is still offered and its daily quota. | $0 to about $45/month depending on the plan; the daily cap limits overage |

Railway: watch **Usage** in the dashboard and set a **usage limit** in workspace billing settings. The service stops when the trial credit runs out unless a plan is active.

Sources:
- <https://rapidapi.com/judge0-official/api/judge0-ce>
- <https://ce.judge0.com/>
- <https://onlinecompiler.io/judge0-alternatives>
- <https://railway.com/pricing>
- <https://outplane.com/blog/railway-pricing>
- <https://temps.sh/blog/railway-pricing-2026>
- <https://vercel.com/pricing>

---

## 8. Redeploying after changes

Both services deploy from GitHub:

```powershell
git add -A
git commit -m "Describe the change"
git push origin main
```

- **Vercel** rebuilds the frontend on every push to `main`.
- **Railway** rebuilds the backend on every push to `main`. If Watch Paths is set to `/backend/**`, it rebuilds only when backend files change.
- Changing variables:
  - a Railway variable redeploys the backend by itself
  - a Vercel variable needs **Redeploy**, because it is baked in at build time
- **Rollback:** both dashboards keep earlier deployments. Use **Redeploy** (Railway) or **Promote / Instant Rollback** (Vercel) on a previous one.

Run `cd backend; npm test` before pushing. The Judge0 and cloud-configuration tests need no credentials; they use a local mock.

---

## 9. Staying online when your PC is off

- **Frontend:** Vercel serves the built files from its own CDN.
- **Backend:** a container on Railway's servers, restarted automatically if it crashes.
- **Program execution:** runs on the Judge0 provider's servers.

Your PC is only used to edit code and `git push`. Nothing in production points at `localhost`, a tunnel or Docker Desktop.

The site stays up as long as:
- the Railway service has an active plan or credit
- the Judge0 subscription has quota left (or the daily cap has not been reached)

If Judge0 is unavailable, the site still loads and compiler analysis keeps working. Run code then shows "The code execution service could not be reached. Try again shortly."

---

## 10. Known limitations

- **Different compiler versions for analysis and execution.** Analysis uses the backend container's compilers (GCC/G++ 12, Clang 14, OpenJDK 17). Execution uses the Judge0 provider's (for RapidAPI CE: GCC 9.2 and OpenJDK 13). Code using newer language features can pass analysis and still fail on Judge0 with a compilation error. If your provider offers newer compilers, set the `JUDGE0_LANGUAGE_ID_*` variables to them.
- **Java run limits.** One public class per file is expected (the class name must match the file name). Multi-file Java projects are not supported.
- **No interactive input.** stdin is sent all at once with the run. The program cannot prompt and wait for typed input.
- **Single backend instance.** The rate limiter, download tokens (10 minutes) and workspaces live in memory or on local disk in one container. Do not scale the Railway service to more than one replica.
- **Downloads expire** after 10 minutes, and when the backend restarts or redeploys.
- **Compiler isolation is process-level** (separate uid, resource limits, scrubbed environment), not a VM. It only covers compiling, not running programs, which happen in Judge0.
- **The Java lexical stage is an educational tokenizer** and is labeled approximate. javac has no token dump. Java "Code Optimization" is reported as not available: javac emits unoptimized bytecode, JVM JIT optimization happens at run time and is not captured, and JVM bytecode is not native machine code.
- The **mini-compiler** (Flex/Bison) module is not part of the web deployment.

---

## Local development (unchanged)

Local development still uses Docker Desktop and the `unicompiler-toolchain:local` image (`TOOLCHAIN_MODE=docker`, `EXECUTION_PROVIDER=docker`); see the root [README](../README.md). Docker is needed only for local development, not for production.
