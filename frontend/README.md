# CodeCompileX frontend

React 18 + Vite 6 + Monaco Editor + React Router 7.

## Requirements

- Node.js 20 or newer
- A running backend (locally `http://127.0.0.1:3001`, see [../backend/README.md](../backend/README.md)) for Run code and compiler steps. Without it, the pages still load and the editor shows a "Cannot connect to the backend" message.

## Commands (PowerShell, from `frontend\`)

```powershell
npm install        # once
npm run dev        # development server: http://localhost:5173
npm run build      # production build into dist\
npm run preview    # serve dist\ at http://localhost:4173
```

Both `http://localhost:5173` and `http://127.0.0.1:5173` work: the dev server binds to `127.0.0.1` and uses a fixed port. If port 5173 is busy, Vite exits with an error rather than silently choosing another port that the backend would reject under its CORS settings.

## Configuration

The backend address comes from `VITE_API_BASE_URL` (the older name `VITE_API_URL` is still read):

- **Development** (`npm run dev`): if it is unset, the frontend uses `http://127.0.0.1:3001`. To change it, copy `.env.example` to `.env`, edit the value, and restart the dev server.
- **Production builds** (`npm run build`, Vercel): there is no localhost fallback. Set `VITE_API_BASE_URL` to the public backend URL (for example `https://<service>.up.railway.app`) **before** building. Vite compiles it into the bundle. On Vercel it is a project environment variable, and changing it needs a redeploy. Without it, Run code shows that no backend address is configured.

The value is public, so never put secrets in `VITE_*` variables. If you serve the frontend from a different origin, add that origin to the backend's `CORS_ORIGINS` (or `FRONTEND_URL` in production). Deployment: [../docs/CLOUD_DEPLOYMENT_GUIDE.md](../docs/CLOUD_DEPLOYMENT_GUIDE.md).

The **Input** tab next to Output holds the standard input (stdin) sent with **Run code**.

## Running programs in the browser

When the backend uses `EXECUTION_PROVIDER=browser` (the zero-cost setup, [../docs/ZERO_COST_DEPLOYMENT.md](../docs/ZERO_COST_DEPLOYMENT.md)), **Run code** asks the backend only to compile, then runs the program here, in a new Web Worker per run:

- `src/services/browserExecution/wasiRuntime.js` + `wasiWorker.js`: C and C++ compiled to WebAssembly (WASI preview 1): stdin, stdout/stderr, exit codes, traps.
- `public/java-worker.js`: Java on CheerpJ 5.0 (Java 17), loaded from the CheerpJ CDN. Built with CheerpJ; free Community licence for non-commercial use.
- `src/services/browserExecution/index.js`: starts the worker, enforces the time and output limits sent by the backend, and stops the program (Stop button) with `worker.terminate()`.

With the `docker` or `judge0` providers the server's result is shown as before.

## Routes

| Path | Page |
|---|---|
| `/` | Home |
| `/compiler` | IDE workspace (editor, Run code, Show all compiler steps) |
| `/documentation` | Usage guide |
| `/examples` | Sample programs; "Open in editor" loads one into `/compiler` |
| `/about` | Project information |
| anything else | 404 page |

`vite dev`, `vite preview` and the Vercel deployment (rewrite in `vercel.json`) all fall back to `index.html`, so refreshing any route works. If you host `dist/` with another static server, configure it to serve `index.html` for unknown paths; otherwise refreshing a non-root route returns a 404.
