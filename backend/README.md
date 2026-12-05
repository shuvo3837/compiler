# CodeCompileX backend

The backend exposes the JSON contract used by `frontend/src/services/api.js`. It detects languages from the submitted filename extension; a request's optional `language` property is ignored. C (`.c`), C++ (`.cpp`, `.cc`), and Java (`.java`) are supported.

## Backend layout

```text
backend/
├── .dockerignore
├── .env.example                 # local development
├── .env.production.example      # Railway variables (no values)
├── .gitignore
├── compiler-analysis/
│   ├── adapters/
│   │   ├── cAdapter.js
│   │   ├── cppAdapter.js
│   │   ├── javaAdapter.js
│   │   └── nativePipeline.js
│   ├── code-generation/
│   │   ├── artifactFormatter.js
│   │   ├── codeGenerator.js
│   │   ├── index.js
│   │   └── javaArtifacts.js
│   ├── lexical/
│   │   ├── index.js
│   │   ├── lexicalAnalyzer.js
│   │   └── tokenFormatter.js
│   ├── syntax/
│   │   ├── astExtractor.js
│   │   ├── index.js
│   │   └── syntaxAnalyzer.js
│   ├── semantic/
│   │   ├── diagnosticFormatter.js
│   │   ├── index.js
│   │   └── semanticAnalyzer.js
│   ├── intermediate/
│   │   ├── index.js
│   │   ├── intermediateGenerator.js
│   │   └── irFormatter.js
│   ├── optimization/
│   │   ├── index.js
│   │   ├── optimizationAnalyzer.js
│   │   └── optimizationFormatter.js
│   ├── index.js
│   └── phaseResult.js
├── config/
│   ├── compilerConfig.js
│   └── environment.js
├── controllers/
│   ├── artifactController.js
│   ├── compileController.js
│   ├── compilerStepController.js
│   ├── healthController.js
│   └── runController.js
├── engines/
│   ├── cEngine.js
│   ├── cppEngine.js
│   └── javaEngine.js
├── middleware/
│   ├── errorHandler.js
│   ├── rateLimiter.js
│   └── validateRequest.js
├── routes/
│   ├── artifactRoutes.js
│   ├── compileRoutes.js
│   ├── compilerStepRoutes.js
│   ├── healthRoutes.js
│   └── runRoutes.js
├── services/
│   ├── artifactService.js
│   ├── browserBuildService.js    # EXECUTION_PROVIDER=browser: builds for the visitor's browser
│   ├── compilerService.js
│   ├── compilerStepService.js
│   ├── executionService.js
│   ├── judge0Service.js          # program execution through Judge0 (production)
│   ├── languageDetector.js
│   ├── toolchainService.js
│   └── workspaceService.js
├── runtime/java/…/JavaLauncher.java # launcher packed into browser Java builds
├── docker/
│   ├── install-wasi-sdk.sh       # downloads and verifies wasi-sdk (image build)
│   └── prebuild.mjs              # precompiled <iostream> + launcher (image build)
├── test/
│   ├── backend.test.js           # local Docker toolchain tests
│   ├── browser.integration.test.js # browser provider (run inside the production image)
│   ├── cloud.integration.test.js # production config against a mock Judge0
│   ├── judge0.test.js
│   └── support/
│       ├── localTestEnv.js
│       └── mockJudge0.js         # test-only stand-in for Judge0; executes nothing
├── utils/
│   ├── appError.js
│   ├── cleanup.js
│   ├── fileManager.js
│   ├── processRunner.js
│   ├── responseFormatter.js
│   └── zipArchive.js
├── Dockerfile                    # production image (Render free; browser provider)
├── Dockerfile.toolchain          # local development toolchain image
├── package.json
├── package-lock.json
├── railway.json
├── README.md
└── server.js
```

## Runtime modes

| | Local development | Production image (`Dockerfile`) |
|---|---|---|
| `TOOLCHAIN_MODE` | `docker`: compilers run via `docker run unicompiler-toolchain:local` | `native`: compilers are installed in the backend's own image (`Dockerfile`) |
| `EXECUTION_PROVIDER` | `docker`: programs run in a locked-down local container | `browser` (default): `/api/run` only compiles (C/C++ to WebAssembly with wasi-sdk, Java to a JAR) and the visitor's browser runs the program. `judge0`: programs run on a Judge0 service. In both, the backend never executes them |
| Listen address | `127.0.0.1:3001` | `0.0.0.0:$PORT` |
| Allowed origins | localhost defaults or `CORS_ORIGINS` | only `FRONTEND_URL` + `CORS_ORIGINS` (none if both are empty) |

Native mode is used only inside the production container. There, compilers run as the unprivileged `compiler` user (uid 10001) with:
- a scrubbed environment and a per-request workspace (mode 0700)
- `prlimit` limits (address space, file size, open files, processes)
- a timeout that kills the whole process group
- JVM heap limits for `javac`/`javap`

`/workspace/...` paths are mapped to the real workspace and hidden again in output. Running compiled programs is refused in native mode. Deployment steps are in [../docs/ZERO_COST_DEPLOYMENT.md](../docs/ZERO_COST_DEPLOYMENT.md) (browser provider, Render free) and [../docs/CLOUD_DEPLOYMENT_GUIDE.md](../docs/CLOUD_DEPLOYMENT_GUIDE.md) (Judge0); every variable is listed in `.env.production.example`.

## Requirements and startup

- Node.js 22 or newer and npm.
- Docker Desktop using Linux containers on Windows, or Docker Engine on Linux.
- Enough Docker resources for the toolchain image (at least 2 GB memory recommended).

From `backend/`:

```powershell
npm install
Copy-Item .env.example .env
docker build -t unicompiler-toolchain:local -f Dockerfile.toolchain .
npm start
```

On Windows, Docker Desktop needs WSL 2 (`wsl --install` from an Administrator PowerShell, then restart Windows). Start Docker Desktop and wait for **Engine running** before starting the backend. The root [README](../README.md) has the full Windows walkthrough and `scripts/check-setup.ps1`.

The server listens on `127.0.0.1:3001` by default. Configure `PORT` and comma-separated `CORS_ORIGINS` in `backend/.env` if needed. When `CORS_ORIGINS` is unset, the allowed origins are `http://localhost:5173`, `http://127.0.0.1:5173` (Vite dev server), `http://localhost:4173` and `http://127.0.0.1:4173` (`vite preview`). Browsers treat `localhost` and `127.0.0.1` as different origins, so both are listed. Requests from any other origin receive `403 ORIGIN_NOT_ALLOWED`. The server binds to loopback intentionally; it does not authenticate users and should not be exposed publicly.

Compilers live in the locally built toolchain image: GCC 9+, G++ 10+, Clang/Clang++ 10+, and OpenJDK 11+ (`javac`, `java`, and `javap`). The supplied Dockerfile installs GCC, G++, Clang, and OpenJDK 17. No compiler executable or command can be selected by an API caller. The image is not downloaded or built automatically by the server. Rebuild the local image after changing the toolchain Dockerfile.

## API

All request and response bodies are JSON. Compile and analysis requests use:

```json
{
  "filename": "hello.c",
  "sourceCode": "#include <stdio.h>\nint main(void) { puts(\"hello\"); }\n"
}
```

`POST /api/run` also accepts an optional `"stdin": "input text\n"` property.

### `GET /api/health/live`

Liveness only (`{ status, backendStatus }`), with no compiler checks. Railway uses it as the deployment health check.

### `GET /api/health/execution`

With the Judge0 provider: whether Judge0 is configured and reachable, and whether the configured C, C++, Java and multi-file language IDs exist (from `GET /languages`, cached for 10 minutes). The key is never returned.

### `GET /api/health`

Returns `status`, `backendStatus`, `environment`, `toolchainMode`, `executionProvider`, `executionConfigured`, `sandboxAvailable`, `compilerAvailability`, `compilerInstalled`, `compilerSupport`, `gccVersion`, `gppVersion`, `clangVersion`, `clangppVersion`, `javaCompilerAvailable`, `javaRuntimeAvailable`, `javaVersion`, and `toolchainError`. Installed versions below the supported minimum are reported but not marked available for analysis or compilation. Versions are `null` when the Docker daemon or local toolchain image is unavailable.

### `POST /api/compile`

Returns `success`, `detectedLanguage`, `language`, `compilationStatus`, `compilationErrors`, `logs`, and `artifact`. Compilation errors are reported in a normal `200` response with `success: false`; malformed or unsupported requests use `4xx`, and a missing sandbox/compiler uses `503`. An available artifact has a generated name and a short-lived `/api/artifacts/:token` download URL. Its filesystem path is never returned.

### `POST /api/run`

Returns `compilationStatus`, `executionStatus`, `stdout`, `stderr`, `exitCode`, `durationMs`, plus the frontend-compatible `output`, `executionErrors`, and `logs`. Compilation failure returns `executionStatus: "not_run"` and execution is not started. A nonzero program exit returns `executionStatus: "failed"` with the actual exit code. Timeouts use `504`; output limits use `413`.

With the Judge0 provider, the response also includes:
- `executionProvider: "judge0"` and `providerStatus` (Judge0's status id and description)
- `timeSeconds`, `wallTimeSeconds`, `memoryKb`, `limits`, `outputTruncated`
- `submissionMode` (`single-file`, or `multi-file` for Java classes not named `Main`)

Judge0 errors map to these responses:
- `503 EXECUTION_PROVIDER_UNAVAILABLE` or `503 EXECUTION_PROVIDER_BUSY`
- `502 EXECUTION_PROVIDER_AUTH`, `502 EXECUTION_PROVIDER_REJECTED` or `502 EXECUTION_PROVIDER_ERROR`
- `429 EXECUTION_PROVIDER_RATE_LIMITED`
- `429 DAILY_EXECUTION_LIMIT` (the server-wide `JUDGE0_DAILY_SUBMISSION_LIMIT`)

### `POST /api/compiler-steps`

Returns six `phases` in frontend display order. Each phase has `phase`, `name`, `status` (`completed`, `failed`, or `not_available`), `available`, `language`, `tool`, `summary`, `data`, `content`, `analysisResults`, `error`, `errors`, and `warnings`. The optional `optimizationLevel` request property accepts only `O0`, `O1`, `O2`, or `O3`; it defaults to `O2` for C/C++ and is ignored as not applicable for Java. Each available generated text file has `outputFile: { filename, name, content, downloadUrl }`; downloadable object/class artifacts are listed in `artifacts`. Download tokens expire after ten minutes.

Example compiler-step request:

```json
{
  "filename": "hello.cpp",
  "sourceCode": "int main() { return 0; }",
  "optimizationLevel": "O2"
}
```

Compiler analysis is toolchain-specific; completed results contain actual compiler output, while unavailable stages are marked `not_available`:

- **C and C++ lexical:** Clang's `-Xclang -dump-raw-tokens` stream, including token class and source location. If Clang is not available, this phase is unavailable; GCC is not substituted with a handwritten lexer.
- **C and C++ syntax:** GCC/G++ JSON diagnostics are preserved. Clang AST output is an AST, not a concrete parse tree; when the full AST exceeds the output cap, a declaration-filtered AST for `main` may be returned and is labeled partial. GCC/G++ syntax diagnostics also include integrated semantic errors.
- **C and C++ semantic:** compiler diagnostic-based name/type/scope errors; this is not represented as a separate GCC/G++ pass. A semantic error prevents dependent IR and code-generation phases from being reported as successful.
- **C and C++ intermediate / optimization / code generation:** GCC/G++ GIMPLE dumps are compiler IR (not source-level TAC); optimization reports and optimized GIMPLE are separately identified; `-S` output is target assembly, and an object file is listed only if generated. Analysis optimization levels are restricted to `O0`–`O3`.
- **Java lexical:** an educational tokenizer, explicitly labeled approximate and not `javac` token output. `javac` diagnostics remain authoritative.
- **Java syntax / semantics:** `javac -XDrawDiagnostics`; parsing, attribution, and type checking are integrated. The configured command does not emit a parse tree or AST.
- **Java intermediate / generated code:** `javap -c -p` disassembly of generated JVM class bytecode. Bytecode is not native machine code. Java optimization is marked unavailable because neither javac optimization internals nor JVM JIT activity are captured.
- A failed lexical, syntax, or semantic phase marks dependent phases unavailable. A failed individual output extraction is reported on that phase; it is not presented as completed.

Example requests:

```powershell
Invoke-RestMethod http://127.0.0.1:3001/api/health
$body = @{ filename = 'hello.cpp'; sourceCode = "#include <iostream>`nint main() { std::cout << `"hi\n`"; }" } | ConvertTo-Json
Invoke-RestMethod http://127.0.0.1:3001/api/compile -Method Post -ContentType 'application/json' -Body $body
Invoke-RestMethod http://127.0.0.1:3001/api/run -Method Post -ContentType 'application/json' -Body $body
Invoke-RestMethod http://127.0.0.1:3001/api/compiler-steps -Method Post -ContentType 'application/json' -Body $body
```

## Security model and limitations

**Production (browser provider, zero cost).** `/api/run` compiles and returns the build; the program runs in the visitor's browser in a Web Worker, never on the server. The compilers run as the unprivileged user described above; `/proc/1/environ` stays unreadable to them (checked against the built image, including `.incbin` attempts in browser builds). They can read world-readable files of the image, so never put secrets in image files; this mode needs no secrets. All limitations are listed in [../docs/ZERO_COST_DEPLOYMENT.md](../docs/ZERO_COST_DEPLOYMENT.md#8-limitations).

**Production (Railway + Judge0).** The public backend does not execute user programs: `/api/run` forwards the source and stdin to Judge0, and the Judge0 key exists only as a Railway variable. The backend only runs compilers on submitted files, as described under [Runtime modes](#runtime-modes). These compilers run as a separate unprivileged user. That user cannot read the server process's environment, so an `#include "/proc/1/environ"` attempt fails with "Permission denied". This was checked against the built image. The 20-requests-per-minute limit, the concurrency limit and the daily Judge0 cap limit abuse and cost. Process-level limits are not a VM boundary: a compiler vulnerability could still affect the container. The container holds no data besides the Judge0 key and temporary workspaces.

**Local development (Docker).** Every compiler and program runs in a newly named Docker container with networking disabled, a read-only container root, all Linux capabilities dropped, `no-new-privileges`, CPU/memory/PID/file-size limits, a process timeout, and bounded captured output. Runtime containers mount the per-request workspace read-only. Source files are limited to 64 KiB, standard input to 64 KiB, and retained analysis workspaces/download tokens expire after ten minutes. The backend accepts only a safe basename and a fixed tool allowlist; compiler arguments are passed as process arguments, never shell strings.

These controls reduce risk but do **not** make arbitrary code execution safe. Containers share the host kernel, Docker daemon access is privileged, compiler vulnerabilities and container escapes are possible, and resource exhaustion can still occur. The API limits compilation requests to `RATE_LIMIT_PER_MINUTE` (default 20) per client address per minute and `MAX_CONCURRENT_JOBS` (default 8, 2 in the production image) concurrent jobs per backend process. Run the backend under an unprivileged account, keep Docker and the toolchain image patched, use host-level disk quotas and monitoring, and do not expose this service publicly without authentication, abuse controls, and a stronger isolation boundary. For production, use disposable VMs or a hardened sandbox such as gVisor/Firecracker with network egress denied and per-job CPU, memory, process, and disk quotas. The in-memory rate limiter, artifact registry, and workspace lifecycle are single-process only; do not horizontally scale without shared coordination or sticky routing.

## Tests

```powershell
npm test
```

The tests cover compiler token/diagnostic formatting, the explicitly approximate Java tokenizer, phase dependency behavior, request validation, health shape, and the guarantee that failed compilation cannot proceed to execution. End-to-end C/C++/Java compilation, phase artifacts, optimization comparisons, timeouts, and output limits require Docker and the locally built toolchain image; those tests skip when that environment is unavailable.

`judge0.test.js` and `cloud.integration.test.js` cover the production configuration without credentials:
- CORS restricted to `FRONTEND_URL`
- health output that contains no secrets
- Judge0 submissions with stdin, including Java multi-file ZIPs
- status mapping for compilation errors, runtime errors, timeouts and internal errors
- polling, the daily cap, and the language check

With Judge0, `/api/run` compiles locally first, so the Judge0 run tests need the Docker toolchain and skip without it.

`browser.integration.test.js` checks the browser provider: WASI modules that import only WASI, C++ built with and without exceptions, the precompiled `<iostream>` keeping diagnostics exact, Java JARs (with packages) and compile errors. It needs wasi-sdk, so run it inside the production image:

```powershell
docker build -t unicompiler-backend .
docker run --rm -v "${PWD}/test:/app/test" -w /app unicompiler-backend node --test test/browser.integration.test.js
```

The Judge0 tests use `test/support/mockJudge0.js`, which imitates Judge0's HTTP API and runs nothing. They prove the integration logic, not a live Judge0 account. Test files run one at a time (`--test-concurrency=1`), so the Docker tests are not starved by parallel load.
