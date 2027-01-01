import { readFile } from 'node:fs/promises';

import { SIGNATURE, SIGNATURE_FILES } from '../core/atelier-signature.mjs';
import { PRODUCT_PRE_PUSH } from '../core/external-application-paths.mjs';

const support = SIGNATURE_FILES.support;
const source = (path) =>
    readFile(new URL('../../../' + path, import.meta.url), 'utf8');
export const VERIFY_COMMAND = `node ${support}/verify.mjs`;
export const VERSIONS_COMMAND = 'check:versions-atelier';
const versionsTool = support + '/check-versions-atelier.mjs';

const workflowDirectory = (prefix) =>
    prefix
        ? `    defaults:\n      run:\n        working-directory: ${prefix.slice(0, -1)}\n`
        : '';
const selectProductPath = `case "$path" in
                .github/*) controls+=("$path"); continue ;;
                "$prefix"*) path=\${path#"$prefix"} ;;
                *) continue ;;
              esac
              `;
const workflow = (prefix) => `name: Verify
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
${workflowDirectory(prefix)}    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Séparer les écrans et les contrôles
        shell: bash
        run: |
          ${prefix ? 'prefix=$(git rev-parse --show-prefix)\n          ' : ''}if [[ "$GITHUB_EVENT_NAME" == pull_request ]]; then
            parents=$(git show -s --format=%P HEAD)
            read -r first second extra <<< "$parents"
            if [[ -z "$first" || -z "$second" || -n "$extra" ]]; then
              echo "Le contrôle de PR exige un commit de fusion à deux parents."
              exit 1
            fi
            changed=$(mktemp)
            trap 'rm -f "$changed"' EXIT
            git diff ${prefix ? '--no-relative ' : ''}--no-renames --name-only -z HEAD^1 HEAD -- > "$changed"
            screens=() controls=()
            while IFS= read -r -d '' path; do
              ${prefix ? selectProductPath : ''}if [[ "$path" =~ ^libs/[^/]+-interface/src/ ]]; then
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
          git show ${prefix ? '"HEAD:${prefix}package.json"' : 'HEAD:package.json'} | node -e '
            const pkg = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
            if (pkg.scripts?.verify !== "${VERIFY_COMMAND}") {
              console.error("package.json : rétablissez la commande verify du produit.");
              process.exit(1);
            }'
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version-file: ${prefix}.nvmrc
          package-manager-cache: false
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version-file: ${prefix}package.json
      - run: bun install --frozen-lockfile --ignore-scripts --os='*' --cpu='*' --libc='*'
      - name: Audit npm des failles graves
        env:
          CHECK_LIBRARY_VARIANTS: '1'
        run: node --input-type=module -e 'import { readFileSync } from "node:fs"; import { auditDependencies } from "./${support}/dependencies.mjs"; auditDependencies(process.cwd(), JSON.parse(readFileSync("${SIGNATURE_FILES.workspaceManifest}", "utf8")))'
      # Un miroir Ubuntu muet bloquerait l’installation plus de vingt minutes.
      - name: Borner les attentes réseau d’APT
        run: |
          sudo tee /etc/apt/apt.conf.d/80-product-network >/dev/null <<'APT_CONFIG'
          Acquire::Retries "1";
          Acquire::http::Timeout "10";
          Acquire::https::Timeout "10";
          APT_CONFIG
      - run: bunx playwright install chromium --with-deps
      - run: bun run verify
        env:
          CHECK_LIBRARY_VARIANTS: '1'
`;

const versionsWorkflow = (prefix) => `name: Versions de l’atelier
on:
  schedule:
    - cron: '37 9 * * 1'
permissions:
  contents: read
  issues: write
jobs:
  versions:
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    continue-on-error: true
${workflowDirectory(prefix)}    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false
      - uses: oven-sh/setup-bun@0c5077e51419868618aeaa5fe8019c62421857d6
        with:
          bun-version-file: ${prefix}package.json
      - name: Comparer les versions qualifiées
        run: bun run --silent ${VERSIONS_COMMAND} | tee "$RUNNER_TEMP/versions.md" | tee -a "$GITHUB_STEP_SUMMARY"
      # Une seule issue : ouverte au premier écart, mise à jour ensuite, fermée quand tout est à jour.
      - name: Prévenir par une issue
        env:
          GH_TOKEN: \${{ github.token }}
          GH_REPO: \${{ github.repository }}
          TITRE: Une mise à jour de l’atelier est prête
        run: |
          rapport="$RUNNER_TEMP/versions.md"
          issue=$(gh issue list --state open --limit 200 --json number,title --jq '.[] | select(.title == env.TITRE) | .number' | head -n 1)
          case "$(head -n 1 "$rapport")" in
            Écarts*)
              if [ -n "$issue" ]; then gh issue edit "$issue" --body-file "$rapport"
              else gh issue create --title "$TITRE" --body-file "$rapport"; fi ;;
            'À jour'*)
              if [ -n "$issue" ]; then gh issue close "$issue" --comment 'Les versions sont à jour.'; fi ;;
          esac
`;

export const versionsScript = `bun ${versionsTool}`;

export async function renderProductProtection({ reviewOwner, repositoryRoot }) {
    const prefix = repositoryRoot ? 'web/' : '';
    const [nodeVersion, release, scanner, verify, versions] = await Promise.all(
        [
            source('.nvmrc'),
            source('tools/gitleaks-release.json'),
            source('tools/check-secrets.mjs'),
            source('tools/generator-platform/product-support/verify.mjs'),
            source(
                'tools/generator-platform/product-support/check-versions-atelier.mjs'
            ),
        ]
    );
    const dependencySupport = await Promise.all(
        [
            'check-licenses.mjs',
            'license-lock-inventory.mjs',
            'check-library-setup-deps.mjs',
            'spdx-expression.mjs',
            'spdx-licenses-3.28.0.json',
            'spdx-exceptions-3.28.0.json',
            'generator-platform/product-support/dependencies.mjs',
        ].map(async (path) => [
            support + '/' + path.split('/').at(-1),
            (await source('tools/' + path)).replaceAll(
                "from '../../",
                "from './"
            ),
        ])
    );
    return {
        ...Object.fromEntries(dependencySupport),
        '.nvmrc': nodeVersion,
        '.github/workflows/verify.yml': workflow(prefix),
        '.github/workflows/versions-atelier.yml': versionsWorkflow(prefix),
        '.github/CODEOWNERS': `* @${reviewOwner}\n`,
        '.gitleaks.toml': '[extend]\nuseDefault = true\n',
        [PRODUCT_PRE_PUSH]: `#!/bin/sh\nset -eu\nexport PATH="$HOME/.bun/bin:$PATH"\nexec node ${prefix}${support}/scan-history.mjs --pre-push\n`,
        [support + '/verify.mjs']: verify.replace(
            '__APP_MANIFEST__',
            SIGNATURE_FILES.appManifest
        ),
        [support + '/scan-history.mjs']: scanner
            .replace('const PRODUCT = false;', 'const PRODUCT = true;')
            .replace(
                "const CONFIG = join(ROOT, '.gitleaks.toml');",
                prefix
                    ? "const projectConfig = join(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8' }).trimEnd(), '.github/gitleaks.toml');\nconst CONFIG = existsSync(projectConfig) ? projectConfig : join(ROOT, '.gitleaks.toml');"
                    : "const CONFIG = join(ROOT, '.gitleaks.toml');"
            )
            .replace(
                /('--source',\s+)ROOT(?=,)/,
                prefix
                    ? "$1execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8' }).trimEnd()"
                    : '$1ROOT'
            ),
        [support + '/gitleaks-release.json']: release,
        [versionsTool]: prefix
            ? versions.replace(
                  '--target-root "<racine>"',
                  '--repository-root "<dépôt>" --target-root "<dépôt>/web"'
              )
            : versions,
    };
}
