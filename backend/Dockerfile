# Production image for the CodeCompileX backend, built by the hosting service
# (Render, Railway, ...) from backend/. No local Docker is involved.
#
# The compilers are installed here because the six-stage analysis needs real
# GCC/G++/Clang/javac/javap output, and because programs are compiled here for
# the visitor's browser (EXECUTION_PROVIDER=browser: wasi-sdk Clang -> WebAssembly,
# javac -> JAR for CheerpJ). The server only ever COMPILES submitted code; it
# never runs a user's program.

# Stage 1: download wasi-sdk, verify its checksum and keep only what is needed.
FROM debian:bookworm-slim AS wasi-sdk
ARG WASI_SDK_VERSION=33
ARG WASI_SDK_SHA256=0ba8b5bfaeb2adf3f29bab5841d76cf5318ab8e1642ea195f88baba1abd47bce
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
COPY docker/install-wasi-sdk.sh /tmp/install-wasi-sdk.sh
RUN sh /tmp/install-wasi-sdk.sh "$WASI_SDK_VERSION" "$WASI_SDK_SHA256" /opt/wasi-sdk

# Stage 2: the server.
FROM node:22-bookworm-slim

RUN mkdir -p /usr/share/man/man1 \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        gcc \
        g++ \
        libc6-dev \
        clang \
        openjdk-17-jdk-headless \
        util-linux \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 compiler \
    && useradd --system --uid 10001 --gid compiler --home-dir /nonexistent \
        --shell /usr/sbin/nologin compiler

COPY --from=wasi-sdk /opt/wasi-sdk /opt/wasi-sdk

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY . .
# Precompiled <iostream> and Java launcher for faster builds (docker/prebuild.mjs).
RUN WASI_SDK_PATH=/opt/wasi-sdk node docker/prebuild.mjs /opt/unicompiler

# The Node process keeps root inside the container only so it can start each
# compiler as the unprivileged "compiler" user (COMPILER_UID/GID). That user
# cannot read the server's environment (/proc/1/environ), so submitted code
# such as #include "/proc/1/environ" cannot reveal secrets.
#
# The time limits suit small shared CPUs such as free hosting tiers (about 0.1
# CPU). Measured there: C builds about 6 s, C++ with <iostream> 10-12 s, Java
# about 18 s, and C++ using heavy headers such as <format> about a minute.
# Faster hosts finish sooner.
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    TOOLCHAIN_MODE=native \
    EXECUTION_PROVIDER=browser \
    WASI_SDK_PATH=/opt/wasi-sdk \
    PREBUILT_PATH=/opt/unicompiler \
    WORKSPACE_ROOT=/tmp/unicompiler-workspaces \
    COMPILER_UID=10001 \
    COMPILER_GID=10001 \
    MAX_CONCURRENT_JOBS=2 \
    COMPILE_TIMEOUT_MS=90000 \
    ANALYSIS_TIMEOUT_MS=90000 \
    TOOL_PROBE_TIMEOUT_MS=30000 \
    TRUST_PROXY=1

# The live site is allowed by default, even if FRONTEND_URL on the host still
# names an old address. FRONTEND_URL is added to this list; setting
# CORS_ORIGINS on the host replaces this default.
ENV CORS_ORIGINS=https://codecompilex-app.vercel.app

EXPOSE 8080
CMD ["node", "server.js"]
