#!/bin/sh
# Install a trimmed wasi-sdk (Clang + WASI sysroot, Apache-2.0) into $3.
# Used by Dockerfile and Dockerfile.toolchain while building the image.
#
# Usage: install-wasi-sdk.sh <version> <sha256 of the x86_64-linux tarball> <target dir>
#
# Only what C/C++ builds for wasm32-wasip1 need is kept: clang, wasm-ld, their
# shared libraries, Clang's resource headers and builtins, and the wasip1
# sysroot including the exception-enabled libc++/libunwind (eh/). That is about
# 200 MB instead of about 650 MB for the full SDK.
set -eu

version=$1
sha256=$2
target=$3
archive=/tmp/wasi-sdk.tar.gz
full=/tmp/wasi-sdk-full

curl --fail --silent --show-error --location --retry 3 --output "$archive" \
  "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${version}/wasi-sdk-${version}.0-x86_64-linux.tar.gz"
echo "${sha256}  ${archive}" | sha256sum -c -

mkdir -p "$full"
tar -xzf "$archive" -C "$full" --strip-components=1

mkdir -p "$target/bin" "$target/lib/clang" "$target/share/wasi-sysroot/lib"
# Clang adds the libc++ header path only when <sysroot>/include/c++/v1 exists.
mkdir -p "$target/share/wasi-sysroot/include/c++/v1"
cp -a "$full/bin/clang" "$full/bin/clang++" "$full/bin/clang-"[0-9]* "$full/bin/wasm-ld" "$full/bin/lld" "$target/bin/"
cp -a "$full/lib/"libLLVM.so* "$full/lib/"libclang-cpp.so* "$full/lib/"libedit.so* "$target/lib/"
for resource in "$full"/lib/clang/*; do
  resource_version=$(basename "$resource")
  mkdir -p "$target/lib/clang/$resource_version/lib"
  cp -a "$resource/include" "$target/lib/clang/$resource_version/"
  cp -a "$resource/lib/wasm32-unknown-wasip1" "$target/lib/clang/$resource_version/lib/"
done
cp -a "$full/share/wasi-sysroot/include/wasm32-wasip1" "$target/share/wasi-sysroot/include/"
cp -a "$full/share/wasi-sysroot/lib/wasm32-wasip1" "$target/share/wasi-sysroot/lib/"
find "$target" -type d -name llvm-lto -prune -exec rm -rf {} +

rm -rf "$full" "$archive"
"$target/bin/clang" --version | head -n 1
