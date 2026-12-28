import { readFile } from 'node:fs/promises';

import { SIGNATURE, SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { PRODUCT_PRE_PUSH } from '../core/external-application-paths.mjs';

const support = SIGNATURE_FILES.support;
export const PRODUCT_PLAYWRIGHT_VERSION = '1.66.1';
const PLAYWRIGHT_IMAGE = `mcr.microsoft.com/playwright:v${PRODUCT_PLAYWRIGHT_VERSION}-noble@sha256:6e4815b5ff11cda4a541946976a4d75be8ad3aa034198628327e1e251067d79e`;
const source = (path) =>
    readFile(new URL('../../../' + path, import.meta.url), 'utf8');
export const VERIFY_COMMAND = `node ${support}/verify.mjs`;

function workflow(bun) {
    return `name: Verify
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  product-verify:
    runs-on: ubuntu-24.04
    container: ${PLAYWRIGHT_IMAGE}
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Séparer les écrans et les contrôles
        shell: bash
        run: |
          git config --global --add safe.directory "$PWD"
          if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
            parents=$(git show -s --format=%P HEAD)
            read -r first second extra <<< "$parents"
            if [[ -z "$first" || -z "$second" || -n "$extra" ]]; then
              echo "Le contrôle de PR exige un commit de fusion à deux parents."
              exit 1
            fi
            changed=$(mktemp)
            trap 'rm -f "$changed"' EXIT
            git diff --no-renames --name-only -z HEAD^1 HEAD -- > "$changed"
            screens=() controls=()
            while IFS= read -r -d '' path; do
              if [[ "$path" =~ ^libs/[^/]+-interface/src/ ]]; then
                screens+=("$path")
              fi
              case "$path" in
                .github/*|${SIGNATURE.dir}/*) controls+=("$path") ;;
                apps/*/*|libs/*/*)
                  project_file=\${path#*/}
                  case "\${project_file#*/}" in
                    */*) ;;
                    eslint.config.*|.eslintrc*|project.json|tsconfig*.json|vite*.config.*|stylelint*.config.*|.stylelintrc*|.stylelintignore)
                      controls+=("$path") ;;
                  esac ;;
                */*) ;;
                package.json|bun.lock|bunfig.toml|.npmrc|.nvmrc|.node-version|\\
                eslint.config.*|.eslintrc*|.eslintignore|nx.json|.nxignore|workspace.json|project.json|angular.json|\\
                tsconfig*.json|playwright.config.*|vitest.config.*|vitest.workspace.*|vite.config.*|\\
                .prettier*|prettier.config.*|.editorconfig|.git*|.gitleaks*)
                  controls+=("$path") ;;
              esac
            done < "$changed"
            if (( \${#screens[@]} && \${#controls[@]} )); then
              echo "Séparez la modification en deux PR, une pour les écrans et une pour les contrôles."
              printf '  %q\\n' "\${screens[@]}" "\${controls[@]}"
              exit 1
            fi
          fi
          git show HEAD:package.json | node -e '
            const pkg = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
            if (pkg.scripts?.verify !== "${VERIFY_COMMAND}") {
              console.error("package.json : rétablissez la commande verify du produit.");
              process.exit(1);
            }'
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version-file: .nvmrc
          package-manager-cache: false
      - name: Installer unzip dans l’image Playwright
        shell: bash
        run: |
          apt=(apt-get -o Acquire::Retries=1 -o Acquire::http::Timeout=10 -o Acquire::https::Timeout=10)
          "\${apt[@]}" update
          "\${apt[@]}" install --yes --no-install-recommends unzip
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version: '${bun}'
      - run: bun install --frozen-lockfile --ignore-scripts
      - run: bun run verify
`;
}

export async function renderProductProtection({ packageManager, reviewOwner }) {
    const [nodeVersion, release, scanner, verify] = await Promise.all([
        source('.nvmrc'),
        source('tools/gitleaks-release.json'),
        source('tools/check-secrets.mjs'),
        source('tools/generator-platform/product-support/verify.mjs'),
    ]);
    return {
        '.nvmrc': nodeVersion,
        '.github/workflows/verify.yml': workflow(packageManager.split('@')[1]),
        '.github/CODEOWNERS': `* @${reviewOwner}\n`,
        '.gitleaks.toml': '[extend]\nuseDefault = true\n',
        [PRODUCT_PRE_PUSH]: `#!/bin/sh\nset -eu\nexport PATH="$HOME/.bun/bin:$PATH"\nexec node ${support}/scan-history.mjs --pre-push\n`,
        [support + '/verify.mjs']: verify.replace(
            '__APP_MANIFEST__',
            SIGNATURE_FILES.appManifest
        ),
        [support + '/scan-history.mjs']: scanner.replace(
            'const PRODUCT = false;',
            'const PRODUCT = true;'
        ),
        [support + '/gitleaks-release.json']: release,
    };
}
