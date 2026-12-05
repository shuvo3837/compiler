# Zero-cost deployment: browser execution

This guide describes how CodeCompileX runs online for $0: the frontend on Vercel's Hobby plan, the backend on Render's free web service, and **programs executed in the visitor's own browser**. It covers how execution works, the settings, measured performance on a free-tier CPU, the test results and every known limitation.

> Status: implemented and tested locally (December 2026). Nothing has been deployed and no hosting account has been created. Before signing up, check the current free-plan terms of each service; they can change.

- [1. Architecture](#1-architecture)
- [2. How programs run](#2-how-programs-run)
- [3. Costs and the conditions of each free plan](#3-costs-and-the-conditions-of-each-free-plan)
- [4. Settings](#4-settings)
- [5. Deploying later (step by step)](#5-deploying-later-step-by-step)
- [6. Performance on a free-tier CPU](#6-performance-on-a-free-tier-cpu)
- [7. Tests](#7-tests)
- [8. Limitations](#8-limitations)
- [9. Switching to another execution provider](#9-switching-to-another-execution-provider)

## 1. Architecture

```text
Visitor's browser
  │
  ├── https://<project>.vercel.app             Vercel Hobby: the React site (static files)
  │      │
  │      ├── Web Worker: WebAssembly (WASI)    runs C and C++ programs
  │      └── Web Worker: CheerpJ (Java 17)     runs Java programs (runtime loaded from the CheerpJ CDN)
  │
  └── https://<service>.onrender.com/api       Render free: the Express backend (Docker image)
         │
         ├── Compiler analysis (6 stages)       GCC 12, G++ 12, Clang 14, javac/javap 17
         │                                      (unchanged; never runs the program)
         │
         └── Build for the browser (/api/run)   C/C++: wasi-sdk 33 Clang 22 -> WebAssembly module
                                                Java:  javac --release 17 -> JAR + launcher class
```

The backend **never executes submitted programs**. `/api/run` only compiles and returns the result; the browser runs it in a Web Worker. This meets the rule that arbitrary user code must not run in the public backend, and it needs no paid execution service and no API key.

The three parts stay separate: `frontend/` (React; runs programs in the browser), `backend/` (Express; compiles and analyses), and the six compiler stages (`backend/compiler-analysis/`, unchanged).

`EXECUTION_PROVIDER` selects the behaviour of `/api/run`:

| Value | Who runs the program | Used for |
|---|---|---|
| `browser` (default in `backend/Dockerfile`) | The visitor's browser | Zero-cost hosting (this guide) |
| `docker` (default without the Dockerfile) | Local Docker containers | Local development on Windows |
| `judge0` | A Judge0 service | [CLOUD_DEPLOYMENT_GUIDE.md](CLOUD_DEPLOYMENT_GUIDE.md) (Railway + Judge0, not free) |

## 2. How programs run

### Run code, step by step

1. The IDE sends **one** request, `POST /api/run` (filename, source, stdin). Earlier versions sent `/api/compile` first and then `/api/run`, which compiled every program twice; `/api/run` already reports compilation errors, so the first request was removed. `/api/compile` still exists for API users.
2. The backend compiles:
   - **C**: `clang -std=c17 -O2` from wasi-sdk 33 (Clang 22.1) to a `wasm32-wasip1` module.
   - **C++**: `clang++ -std=c++20 -O2`. Programs that contain `try`, `throw` or `catch` are built with WebAssembly exception handling (`-fwasm-exceptions -mllvm -wasm-use-legacy-eh=false`, linked with `-lunwind`). All other C++ programs are built with `-fno-exceptions`, which runs in every browser (see [Limitations](#c-and-c)).
   - **Java**: `javac --release 17`, then the program's classes and a small launcher class (`backend/runtime/java/unicompiler/runtime/JavaLauncher.java`) are packed into a JAR.
3. The response contains `executionProvider: "browser"`, `executionStatus: "pending"`, the toolchain description and `browserExecution` (the module or JAR in base64, plus the limits). If compilation failed, it contains the compiler's errors and nothing is run.
4. The frontend (`frontend/src/services/browserExecution/`) starts a **new Web Worker** for the run, gives it the program and stdin, shows output while the program runs, and reports the exit code, runtime error, time limit or output limit.
5. **Stop**, the time limit and the output limit call `worker.terminate()`, which stops even an infinite loop immediately. Each run gets a fresh worker, so a killed run cannot affect the next one.

### C and C++ (`wasiWorker.js`, `wasiRuntime.js`)

A small WASI preview-1 implementation written for CodeCompileX (no third-party runtime): stdin from the Input tab, stdout and stderr, arguments, clocks, random numbers and exit codes. File-system, socket and other calls return an error. Traps are described in plain words: division by zero, invalid memory access, stack overflow, `abort()`, uncaught C++ exception.

### Java (`frontend/public/java-worker.js`)

[CheerpJ](https://cheerpj.com) 5.0 (Leaning Technologies) is a Java virtual machine for the browser; its Java 17 runtime is loaded from `https://cjrtnc.leaningtech.com/5.0/loader.js`. The launcher class connects the program to the page: it supplies stdin (`System.in`), forwards `System.out`/`System.err` while the program runs, starts the time limit when `main` is called (not while the JVM loads), returns the program's exit code (`System.exit(n)`), and returns exit code 1 with a `Exception in thread "main" ...` stack trace for an uncaught exception. When the backend uses the browser provider, the IDE starts loading CheerpJ while the backend is still compiling.

The IDE shows "Built with CheerpJ" with every Java result (Compiler Logs tab).

## 3. Costs and the conditions of each free plan

| Part | Service | Cost | Conditions to respect |
|---|---|---|---|
| Frontend | Vercel Hobby | $0 | Hobby is for personal, non-commercial use. |
| Backend | Render free web service | $0 | 512 MB RAM and a small CPU share (0.1 CPU). The service sleeps after 15 minutes without traffic; the next request waits while it starts again. Free instance hours per month are limited (750 at the time of writing, enough for one service running all month). Choose the **Free** instance type; do not add a payment method. |
| C/C++ runtime | Own code + wasi-sdk (Apache-2.0 with LLVM exception) | $0 | None. |
| Java runtime | CheerpJ Community licence | $0 | Free for personal, educational and non-commercial use. A commercial or institutional deployment may need a paid licence: read CheerpJ's licensing page before going public. Keep the "Built with CheerpJ" credit. |
| Database | none | $0 | CodeCompileX stores nothing; no database is needed. |

No paid API, API key, trial or credit card is required. Execution uses the visitor's CPU, so execution cost does not grow with the number of users.

## 4. Settings

### Backend (Render environment variables)

`backend/Dockerfile` already sets the production values below. On Render you only need `FRONTEND_URL` (and optionally `CORS_ORIGINS`); Render provides `PORT`.

| Variable | Dockerfile value | Meaning |
|---|---|---|
| `FRONTEND_URL` | (none: set it) | The Vercel site, e.g. `https://codecompilex-app.vercel.app`. Only this origin (and `CORS_ORIGINS`) may call the API. |
| `CORS_ORIGINS` | (empty) | Extra allowed origins, comma-separated. |
| `EXECUTION_PROVIDER` | `browser` | See [Architecture](#1-architecture). |
| `TOOLCHAIN_MODE` | `native` | Compilers installed in the image, run as an unprivileged user (uid 10001). |
| `WASI_SDK_PATH` | `/opt/wasi-sdk` | wasi-sdk 33 (checksum-verified at build time, trimmed to 196 MB). |
| `PREBUILT_PATH` | `/opt/unicompiler` | Precompiled `<iostream>` and Java launcher made at image build time (`backend/docker/prebuild.mjs`). Optional: without it builds are identical, only slower. |
| `BROWSER_TIME_LIMIT_MS` | `10000` | Run-time limit enforced by the browser (wall clock, counted from the start of `main`). |
| `BROWSER_MAX_OUTPUT_BYTES` | `1048576` | Output limit (stdout + stderr). |
| `BROWSER_MEMORY_LIMIT_MB` | `256` | Maximum WebAssembly memory, fixed at link time. |
| `COMPILE_TIMEOUT_MS` | `90000` | Per compiler call. Sized for 0.1 CPU (see [Performance](#6-performance-on-a-free-tier-cpu)). |
| `ANALYSIS_TIMEOUT_MS` | `90000` | Per tool call of the six-stage analysis. |
| `TOOL_PROBE_TIMEOUT_MS` | `30000` | Compiler version checks behind `/api/health`. |
| `MAX_CONCURRENT_JOBS` | `2` | Compiler requests handled at once; more get HTTP 429 "busy". |
| `RATE_LIMIT_PER_MINUTE` | `20` | Compiler requests per client IP per minute. |
| `TRUST_PROXY` | `1` | Render's proxy supplies the client IP. |

No secret is needed in browser mode.

### Frontend (Vercel environment variable)

| Variable | Value |
|---|---|
| `VITE_API_BASE_URL` | The Render URL, e.g. `https://codecompilex-api.onrender.com` (no trailing slash). |

## 5. Deploying later (step by step)

These steps were **not** carried out. They are for when you decide to deploy.

1. **Render** (backend): the repository contains a Blueprint, `render.yaml` (Docker, root directory `backend`, plan `free`, region Singapore, health check `/api/health/live`). In Render: New → Blueprint → connect the repository; Render asks for `FRONTEND_URL`. Check that the plan shown is **Free** before applying (Render's default for new web services is a paid plan; the Blueprint sets `free`). Without the Blueprint: New → Web Service → connect the repository. Root directory `backend`, runtime **Docker** (it builds `backend/Dockerfile`), instance type **Free**. Health check path `/api/health/live`. Environment: `FRONTEND_URL=https://<your-project>.vercel.app`. The first build downloads wasi-sdk and the JDK and takes several minutes; the image is about 1.8 GB.
2. Check the backend: `https://<service>.onrender.com/api/health` must show `"executionProvider":"browser"` and `"executionConfigured":true`. The first request after sleeping takes longer.
3. **Vercel** (frontend): import the repository, root directory `frontend`, framework Vite, environment variable `VITE_API_BASE_URL=https://<service>.onrender.com`, deploy.
4. If the Vercel URL differs from `FRONTEND_URL`, update `FRONTEND_URL` on Render (or add the URL to `CORS_ORIGINS`).
5. Open the site, run the starter `hello.c`, `hello.cpp` and `Hello.java`, and open **Show all compiler steps** for each.

## 6. Performance on a free-tier CPU

Measured with the production image under `docker run --cpus=0.1 --memory=512m --memory-swap=512m` (Render free: 0.1 CPU, 512 MB), on a Windows 11 PC with Docker Desktop. Real Render hardware may differ.

| Request (0.1 CPU) | Time |
|---|---|
| Server start to first response | 3.4–5.1 s |
| First `/api/health` (compiler version probes) | 8–14 s |
| `/api/run` C (build for the browser) | 6 s |
| `/api/run` C++ with `<iostream>` | 10–12 s (was 36–46 s before the precompiled header) |
| `/api/run` C++ with heavy headers (`<format>`, `<ranges>`, `<map>`, no `<iostream>`) | about 60–69 s end to end |
| `/api/run` Java | 18–22 s (was 30–52 s before the JVM start-up flags and the prebuilt launcher) |
| Six compiler stages, C | 8–10 s |
| Six compiler stages, C++ (GCC, `<iostream>`) | about 62 s |
| Six compiler stages, Java | 22–28 s |
| Three `/api/run` at once | two succeed (14 s), the third gets 429 "busy" (limit 2) |
| Peak container memory | 127–336 MB of 512 MB |

Running the program in the browser then adds: C/C++ under 1 s to start; Java about 7–15 s for the first run in a browser (CheerpJ download and JVM start), then about 3–7 s per run, plus the program itself.

Two optimisations made this practical, both without changing any result:

- **javac/javap JVM flags** (`-J-XX:TieredStopAtLevel=1 -J-XX:CICompilerCount=1 -J-XX:+UseSerialGC`, `backend/utils/processRunner.js`): javac 24 s → 13 s at 0.1 CPU. Not used for `java`, which runs programs in Docker mode.
- **Precompiled `<iostream>`** for browser C++ builds: parsing `<iostream>` was 35 of 39 s. It is used only for programs that include `<iostream>` themselves, so no program sees declarations it did not include; errors and line numbers are unchanged (tested). If Clang rejects the file, the server compiles again without it.

At 0.5 CPU every request is several times faster (earlier measurement: no timeouts).

## 7. Tests

| Suite | Where | Result |
|---|---|---|
| Backend unit + integration (`cd backend && npm test`) | Windows host, Docker toolchain mode | 52 tests: 45 pass, 0 fail, 7 skipped (6 need wasi-sdk and run in the image instead; 1 applies only without a sandbox) |
| Browser-provider integration (`backend/test/browser.integration.test.js`) | Inside the production image: `docker run --rm -v "<backend>/test:/app/test" -w /app <image> node --test test/browser.integration.test.js` | 8/8 pass |
| Production black-box checks (CORS, compile, six stages with downloads for C/C++/Java, browser builds, secret-leak attempts) | Production image at 0.1 CPU / 512 MB | all pass |
| End-to-end in the real IDE (headless Chrome 158 driving the built frontend against the production image) | Production image at 0.1 CPU / 512 MB | 28/28 pass |

The end-to-end cases: C stdin/stdout/stderr and exit code 3; Unicode output; `exit(42)` from a nested call; stdin to EOF; division by zero; `abort()`; stack overflow; infinite loop → time limit; output limit; Clang compile error; Stop button; time/rand; threads and files unavailable; 32-bit data model, NULL read and out-of-bounds trap; C++ iostream/vector/string with stdin and `std::cerr`; caught exceptions with destructors; uncaught exception; `vector::at` abort in a no-exceptions build; C++20 ranges/format; Java Scanner stdin with Unicode and stderr; `System.exit(7)`; uncaught exception (exit 1 and stack trace); packages, records and several classes; infinite loop → time limit; a normal run after a killed run; Stop during `Thread.sleep`; javac compile error; output limit.

The end-to-end and timing scripts are not part of the repository (they depend on a local Chrome path).

## 8. Limitations

### Hosting

- **Render free sleeps** after 15 minutes without traffic. The first visitor afterwards waits for the service to start (the IDE asks the backend for its provider when the page opens, which starts the wake-up early). The wake-up time on Render itself was not measured.
- **0.1 CPU**: builds take seconds to a minute (table above). Only 2 compiler requests run at once; others get "busy" (HTTP 429), and each IP may send 20 per minute. A class using the site at the same moment will see waiting and "busy" messages.
- The image is about **1.8 GB** (GCC, Clang 14, JDK 17 and wasi-sdk); Render builds it on its own servers.
- **Vercel Hobby** and the **CheerpJ Community licence** are for non-commercial use (see [Costs](#3-costs-and-the-conditions-of-each-free-plan)).

### Running in the browser (all languages)

- Programs run on the visitor's device: speed depends on it, and the time limit (10 s) is **wall-clock time** measured by the browser, not CPU time. No CPU-time or memory figures are reported (Judge0 reported them).
- **stdin must be entered before running** (Input tab), as before; programs cannot be interactive.
- No files, network, processes or real threads: `fopen` returns `NULL`, `pthread_create` returns an error. Java threads work inside CheerpJ, but `java.io.File` access and networking were not tested.
- stdout and stderr are shown in separate tabs, not interleaved.
- **Browser coverage**: only Chrome 158 (headless, Windows) was tested. Firefox, Safari, Edge and mobile browsers were not.

### C and C++

- The program that runs is built by **Clang 22 for WebAssembly**, while the six-stage analysis (assembly, GIMPLE, etc.) uses GCC for x86-64. Diagnostics of **Run code** are Clang's; those of the analysis are GCC's. Code that relies on GCC-only extensions may compile in one and not the other.
- **32-bit target** (`wasm32`): `long`, `size_t` and pointers are 4 bytes (`long long` is 8). Programs that assume a 64-bit `long` can overflow differently than on a PC.
- **Reading or writing through a NULL pointer does not crash**: address 0 is valid WebAssembly memory. Only addresses outside the program's memory trap ("invalid memory access").
- Memory is limited to 256 MB and the stack to 8 MB.
- `sleep()`/`nanosleep()` busy-wait and count toward the time limit; `clock()` measures elapsed time, not CPU time.
- **C++ exceptions** use the standard WebAssembly exception-handling instructions (exnref), which only recent browsers support. According to MDN's compatibility data these are Chrome/Edge 137+ and Firefox 137+; Safari (and therefore every browser on iOS) did not support them at the time of writing. Only programs that contain `try`, `throw` or `catch` need them; the IDE says so when the browser cannot load such a program. Other C++ programs are built without exceptions and an exception thrown by the library (for example `vector::at` out of range) aborts the program ("abort() was called"), which is the same outcome as an uncaught exception.
- An uncaught C++ exception is reported as "uncaught C++ exception", without the exception's type or `what()` message (a native build prints them).
- wasi-sdk 34 has been released; the image pins wasi-sdk 33 by version and SHA-256. Upgrading needs a new checksum and a re-test (the exception-handling flags and precompiled headers depend on the version).

### Java

- Programs run on **CheerpJ's Java 17**, loaded from Leaning Technologies' CDN at run time. If that CDN is unreachable, blocked or changes, Java programs cannot run (the error says so). The page depends on a third party for Java execution.
- The first Java run in a browser downloads the runtime (about 7–15 s in the tests); every run starts a new JVM (a few seconds) so that runs are isolated and Stop always works.
- Programs are compiled with `--release 17`: features newer than Java 17 are not available.
- The time limit starts when `main` is called; JVM loading is not counted (up to 2 minutes are allowed for it).
- CheerpJ is not the HotSpot JVM: performance and rarely used APIs may differ. The six-stage analysis still shows javac's bytecode (`javap`), not native code, and does not describe any JIT optimisation.

### Security notes

- The compilers run as uid 10001, which cannot read the server's environment (`/proc/1/environ` is unreadable, tested). They **can** read world-readable files of the image, so a program can embed such a file (for example with `.incbin`) in its own build. Never put secrets in image files; browser mode needs no secrets at all.
- Code runs in the visitor's browser inside a Web Worker, isolated from the page by the browser's sandbox. A visitor runs only code they submitted themselves.

## 9. Switching to another execution provider

The previous providers are unchanged. For local development (`npm run dev` with Docker Desktop), `EXECUTION_PROVIDER` defaults to `docker` and the IDE shows the server's result as before. The Railway + Judge0 setup in [CLOUD_DEPLOYMENT_GUIDE.md](CLOUD_DEPLOYMENT_GUIDE.md) still works; with Judge0, `/api/run` now compiles locally first, so programs that do not compile use no Judge0 submission.

`backend/Dockerfile.toolchain` (the local Docker toolchain image) now also installs wasi-sdk, so `EXECUTION_PROVIDER=browser` can in principle be used with `TOOLCHAIN_MODE=docker` after rebuilding that image. This combination was **not tested** (rebuilding would have replaced your local image); everything above was tested with the production image. The precompiled `<iostream>` is used only in native toolchain mode.
