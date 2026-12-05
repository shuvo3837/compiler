# UniCompiler frontend

React 18 + Vite 6 + Monaco Editor + React Router 7.

## Requirements

- Node.js 20 or newer
- The backend running at `http://127.0.0.1:3001` (see [../backend/README.md](../backend/README.md)) for Run code and compiler steps. Without it, the pages still load and the editor shows a "Cannot connect to the backend" message.

## Commands (PowerShell, from `frontend\`)

```powershell
npm install        # once
npm run dev        # development server: http://localhost:5173
npm run build      # production build into dist\
npm run preview    # serve dist\ at http://localhost:4173
```

Both `http://localhost:5173` and `http://127.0.0.1:5173` work: the dev server binds to `127.0.0.1` and uses a fixed port. If port 5173 is busy, Vite exits with an error rather than silently choosing another port that the backend would reject under its CORS settings.

## Configuration

The API address defaults to `http://127.0.0.1:3001`. To change it, copy `.env.example` to `.env` and edit `VITE_API_URL`, then restart the dev server. If you serve the frontend from a different origin, add that origin to `CORS_ORIGINS` in `backend/.env`.

## Routes

| Path | Page |
|---|---|
| `/` | Home |
| `/compiler` | IDE workspace (editor, Run code, Show all compiler steps) |
| `/documentation` | Usage guide |
| `/examples` | Sample programs; "Open in editor" loads one into `/compiler` |
| `/about` | Project information |
| anything else | 404 page |

`vite dev` and `vite preview` both fall back to `index.html`, so refreshing any route works. If you host `dist/` with another static server, configure it to serve `index.html` for unknown paths; otherwise refreshing a non-root route returns a 404.
