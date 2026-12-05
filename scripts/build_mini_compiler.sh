#!/usr/bin/env bash
set -e

cd "$(dirname "$0")/../mini-compiler"
make clean
make
echo "Mini Compiler built successfully at mini-compiler/build/minic"