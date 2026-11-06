#!/usr/bin/env bash
# `yarn lint:tokens`, a step of `yarn check`.
#
# D-24 said colour is defined once, in tokens.css, and reached through a role. That was
# enforced for *where* a colour is written (openbooks/no-raw-color) and not at all for
# *what the tokens are*: this file was empty, so the gate step passed unconditionally and
# two roles shipped below the contrast floors in docs/design-system.md section 2. D-UX-2
# made the floors requirements in both themes; this is the gate that holds them.
#
# It runs the contrast test (every declared role pair at its WCAG floor, light and dark,
# and every @theme colour bound to a declared role). The dead-class check (DS-L6) is an
# ESLint rule, so it runs under `yarn lint`, not here.
set -euo pipefail

cd "$(dirname "$0")/../.."

./node_modules/.bin/vitest run --project web packages/web/src/styles/tokens.contrast.test.ts
