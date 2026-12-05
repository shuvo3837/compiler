# CodeCompileX

A browser-based C, C++ and Java coding environment. Write code, click **Run code**, and see the output. You can also click **Show all compiler steps** to see six compiler-analysis stages built from real compiler output.

## Live demo

**Try it here: https://codecompilex-app.vercel.app**

No sign-up or installation is needed. Open the link, choose C, C++ or Java, and click **Run code**.

- The backend runs on a free server that sleeps after 15 minutes without visitors. The first request after a quiet period can take about a minute; later ones are fast.
- Programs run in your own browser (C/C++ as WebAssembly, Java on CheerpJ). Java needs a few extra seconds the first time.

| Folder | Contents |
|---|---|
| `frontend/` | React + Vite + Monaco UI ([frontend/README.md](frontend/README.md)) |
| `backend/` | Express API and execution engine ([backend/README.md](backend/README.md)) |
| `mini-compiler/` | Separate Flex/Bison academic module |
| `test-projects/` | Sample source programs |
| `compiler-outputs/` | Local scratch output (contents ignored by git) |
| `scripts/` | Setup and utility scripts (`check-setup.ps1` checks the local Windows setup) |
| `docs/` | Project documentation, including the [zero-cost deployment guide](docs/ZERO_COST_DEPLOYMENT.md) and the [Railway + Judge0 guide](docs/CLOUD_DEPLOYMENT_GUIDE.md) |

There is intentionally no root `package.json`: the frontend and backend each have their own.

## How it fits together

**Online, zero cost (the [live site](https://codecompilex-app.vercel.app)):** no part of it runs on your PC, and programs run in the visitor's browser. See [docs/ZERO_COST_DEPLOYMENT.md](docs/ZERO_COST_DEPLOYMENT.md).

```text
Browser ──> Vercel Hobby (frontend/, static site)
   │  └── runs the program: C/C++ as WebAssembly, Java on CheerpJ (in Web Workers)
   │
   └── API calls ──> Render free (backend/, Docker image)
                        ├── compiler analysis: gcc, g++, clang, javac, javap inside the container
                        └── Run code: compiles only (wasi-sdk Clang -> WebAssembly, javac -> JAR)
```

An alternative that runs programs on a Judge0 service (not free) is described in [docs/CLOUD_DEPLOYMENT_GUIDE.md](docs/CLOUD_DEPLOYMENT_GUIDE.md).

**Local development** (this README):

```text
Browser ──> http://localhost:5173  (Vite dev server, frontend/)
   │
   └── API calls ──> http://127.0.0.1:3001  (Express, backend/)
                        │
                        └── docker run ──> unicompiler-toolchain:local
                                           (gcc, g++, clang, javac, java, javap)
```

Locally, the compilers are **not** installed on Windows itself. The backend runs every compile and every program inside a locally built Docker image, so Docker Desktop must be running before code can compile. Without Docker, the website still works, but Run code reports that the toolchain is unavailable. Docker Desktop is needed only for local development, not for the online deployment.

## Windows setup (one time)

### 1. Install the prerequisites

| Tool | Why | How to check |
|---|---|---|
| Node.js 22 LTS or newer | Runs the frontend and backend | `node --version` |
| WSL 2 | Docker Desktop needs it (required on Windows Home) | `wsl --status` |
| Docker Desktop | Runs the compiler toolchain | `docker info` |

- **Node.js:** install from <https://nodejs.org> (LTS).
- **WSL 2:** open **PowerShell as Administrator** and run the command below, then **restart Windows**:

  ```powershell
  wsl --install
  ```

  If `wsl --status` prints usage text instead of a status, WSL is not installed yet. If Windows reports that virtualization is disabled, enable it (Intel VT-x / AMD SVM) in your BIOS/UEFI settings.
- **Docker Desktop:** install from <https://www.docker.com/products/docker-desktop/>. Keep the default **"Use WSL 2 based engine"** setting and Linux containers.

### 2. Start Docker Desktop

Open **Docker Desktop** from the Start menu. Wait until the status in the bottom-left corner shows **Engine running**. Then confirm it in PowerShell:

```powershell
docker info --format '{{.ServerVersion}}'
```

A version number means the daemon is running. An error mentioning `dockerDesktopLinuxEngine` means Docker Desktop is not running yet, or WSL 2 is missing.

### 3. Install dependencies, configure, and build the compiler image

From the project root (`CodeCompileX\`):

```powershell
cd backend
npm install
Copy-Item .env.example .env
docker build -t unicompiler-toolchain:local -f Dockerfile.toolchain .
cd ..\frontend
npm install
cd ..
```

The `docker build` step downloads Debian, GCC, G++, Clang and OpenJDK 17. That is several hundred MB, and you only need to do it once. Rebuild it only if `backend/Dockerfile.toolchain` changes.

### 4. Check the setup

```powershell
powershell -ExecutionPolicy Bypass -File scripts\check-setup.ps1
```

The script is read-only. It checks Node.js, WSL, the Docker daemon, the toolchain image and (if the backend is running) the compiler availability reported by `/api/health`.

## Starting the project (every time)

Docker Desktop must be running first. Then open **two** terminals at the project root.

**Terminal 1: backend**

```powershell
cd backend
npm start
```

Wait for `CodeCompileX backend listening at http://127.0.0.1:3001`.

**Terminal 2: frontend**

```powershell
cd frontend
npm run dev
```

Open **<http://localhost:5173>** in your browser (<http://127.0.0.1:5173> also works).

### Verify the compilers through the backend

In a third PowerShell window:

```powershell
$h = Invoke-RestMethod http://127.0.0.1:3001/api/health
$h | Select-Object sandboxAvailable, gccVersion, gppVersion, javaCompilerAvailable, javaRuntimeAvailable, toolchainError | Format-List
```

When everything is ready, `sandboxAvailable`, `javaCompilerAvailable` and `javaRuntimeAvailable` are `True`, the version fields show GCC/G++ versions, and `toolchainError` is empty.

To run a real program from PowerShell:

```powershell
$body = @{ filename = 'hello.c'; sourceCode = "#include <stdio.h>`nint main(void) { puts(`"hello from C`"); return 0; }`n" } | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:3001/api/run -Method Post -ContentType 'application/json' -Body $body | Select-Object compilationStatus, executionStatus, stdout
```

The backend test suite also compiles and runs C, C++ and Java programs when Docker is available (`cd backend; npm test`). Without Docker, those tests are reported as **skipped**, not passed.

## Local URLs and ports

| Service | URL | Notes |
|---|---|---|
| Frontend (dev) | <http://localhost:5173> or <http://127.0.0.1:5173> | `npm run dev`. Fixed port: Vite stops with an error if 5173 is busy instead of moving to another port. |
| Frontend (production preview) | <http://localhost:4173> | `npm run build` then `npm run preview` |
| Backend API | <http://127.0.0.1:3001> | Listens on loopback only |

The backend accepts browser requests only from the origins in `CORS_ORIGINS` (`backend/.env`). The default list covers both `localhost` and `127.0.0.1` on ports 5173 and 4173. If you change a port, update `CORS_ORIGINS`, plus `VITE_API_BASE_URL` in `frontend/.env` if the backend address changes.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Run code shows `failed to connect to the docker API ... dockerDesktopLinuxEngine` | Docker Desktop is not running, or WSL 2 is not installed. Start it and wait for **Engine running**. |
| Run code shows `Required local toolchain image "unicompiler-toolchain:local" is not installed` | Run the `docker build` command from step 3 inside `backend\`. |
| Run code shows `Cannot connect to the backend` | The backend is not running. Start it with `cd backend; npm start`. |
| Browser console shows a CORS error | The page's origin is not in `CORS_ORIGINS`. Use <http://localhost:5173>, or add your origin to `backend/.env` and restart the backend. |
| `npm run dev` fails with `Port 5173 is already in use` | Another dev server is still running. Close it, or find it with `Get-NetTCPConnection -LocalPort 5173` and stop that process. |
| Blank page after editing code | Open the browser console (F12). Page errors are caught by an error boundary and shown as **"This page could not be displayed"**, not a blank screen. |

## Deployment

To put the site online for $0 (frontend on Vercel Hobby, backend on Render free, programs run in the visitor's browser), follow [docs/ZERO_COST_DEPLOYMENT.md](docs/ZERO_COST_DEPLOYMENT.md). It also lists the measured free-tier performance and every known limitation. The Railway + Judge0 alternative is in [docs/CLOUD_DEPLOYMENT_GUIDE.md](docs/CLOUD_DEPLOYMENT_GUIDE.md). An older alternative, a backend on your own Linux VPS, is described in [docs/deployment.md](docs/deployment.md).

## Security note

**Locally**, programs run in Docker containers with no network, a read-only root filesystem, dropped capabilities and CPU/memory/time limits. That suits local, single-user use, but it is **not** a hardened sandbox: do not expose a local backend to the internet.

**Online**, the public backend never runs user programs. With the zero-cost setup the visitor's browser runs them in a Web Worker; with the alternative setup Judge0 does. The compilers used for analysis run as a separate unprivileged user with resource limits. See [backend/README.md](backend/README.md#security-model-and-limitations).
