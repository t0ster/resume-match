#!/usr/bin/env bash
set -euo pipefail

source_checkout="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"

if [[ ! -e backend/.env && -f "$source_checkout/backend/.env" ]]; then
  cp "$source_checkout/backend/.env" backend/.env
fi

if [[ ! -e frontend/.env && -f "$source_checkout/frontend/.env" ]]; then
  cp "$source_checkout/frontend/.env" frontend/.env
fi

bun install --frozen-lockfile
