import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { prepareStack } from '../check-session-browser.mjs';
import { CLIENT_REPORT } from '../core/application-client.mjs';
import {
    SOCLE_CLIENT_DIR,
    SOCLE_ENTRY,
    socleRoot,
} from '../core/socle-names.mjs';
import { pascalCase } from '../renderers/shared.mjs';
import {
    editSessionClientInputs,
    probeOperation,
} from '../test-support/session-client-fixture.mjs';
import { addRefresh } from '../test-support/session-refresh-fixture.mjs';

export function languageStack(parent, spec) {
    const { domain, profile } = spec;
    const publicRead = domain + '-public-catalogue';
    const retrieve = domain + '-retrieve';
    return prepareStack(parent, spec, true, {
        messages: Object.fromEntries(
            [
                ['draft', 'Brouillon', 'Draft'],
                ['public', 'Public', 'Public'],
                ['file', 'Fichier', 'File'],
            ].map(([id, source, message]) => [
                'language-proof.' + id,
                {
                    description: 'Commande du banc de langue',
                    source,
                    origin: 'catalogue',
                    translations: { en: { message, based_on: source } },
                },
            ])
        ),
        async editInputs(product) {
            await editSessionClientInputs(product, domain, ({ contract }) => {
                probeOperation(
                    contract,
                    domain + '-catalogue',
                    publicRead,
                    (op) => {
                        op.path = '/public-items';
                        op.access = {
                            mode: 'public',
                            permissions: [],
                            security_scheme_ids: [],
                        };
                    }
                );
            });
            await addRefresh(product);
        },
        async editPages({ product, files }) {
            const app = product.appName;
            const socle = join(product.root, socleRoot(app));
            const entry = join(socle, SOCLE_ENTRY);
            const { operations } = JSON.parse(
                await readFile(
                    join(socle, SOCLE_CLIENT_DIR, CLIENT_REPORT),
                    'utf8'
                )
            );
            const sources = {};
            for (const id of [publicRead, retrieve]) {
                const operation = operations.find(
                    ({ operation_id }) => operation_id === id
                );
                assert.equal(
                    operation?.status,
                    'rendered',
                    JSON.stringify(operation)
                );
                const location = SOCLE_CLIENT_DIR + '/' + operation.module;
                const className = pascalCase(operation.client_id) + 'Source';
                sources[id] = className;
                await writeFile(
                    entry,
                    (await readFile(entry, 'utf8')) +
                        `\nexport { ${className} } from './${location.replace(/^src\//, '')}';\n`
                );
            }
            const read = sources[publicRead];
            const file = sources[retrieve];
            const angular = profile === 'angular-pwa';
            const input =
                domain === 'observatory'
                    ? '{ instrumentId: "00000000-0000-4000-8000-000000000000", frameCode: "essai" }'
                    : '{ rentalRef: 1, documentNo: 1 }';
            if (!angular)
                await writeFile(
                    entry,
                    (await readFile(entry, 'utf8')) +
                        "\nexport { useSocle } from './session/session.context';\n"
                );
            const name = Object.keys(files).find(
                (path) =>
                    path.includes(product.pages.catalogue.id) &&
                    path.endsWith(angular ? '.ts' : '.tsx')
            );
            const header = `import { ${read}, ${file}${angular ? '' : ', useSocle'} } from '@socle/${app}';\n`;
            if (angular) {
                files[name] =
                    header +
                    files[name]
                        .replace(
                            'providers: [',
                            `providers: [${read}, ${file}, `
                        )
                        .replace(
                            'export class PageComponent {',
                            `export class PageComponent {
    private readonly publicRead = inject(${read});
    private readonly fileRead = inject(${file});
    protected readPublic(): void { this.publicRead.readAll({}).subscribe(); }
    protected readFile(): void { this.fileRead.download(${input}).subscribe(); }`
                        );
                const template = name.replace(/\.ts$/, '.html');
                files[template] = files[template].replace(
                    '</section>',
                    `<label><ng-container i18n="Commande du banc de langue@@language-proof.draft">Brouillon</ng-container><input /></label>
                    <button type="button" (click)="readPublic()" i18n="Commande du banc de langue@@language-proof.public">Public</button>
                    <button type="button" (click)="readFile()" i18n="Commande du banc de langue@@language-proof.file">Fichier</button></section>`
                );
            } else {
                files[name] =
                    header +
                    files[name]
                        .replace(
                            'export function Page() {',
                            'export function Page() {\n    const socle = useSocle();'
                        )
                        .replace(
                            '</section>',
                            `<label>{m['language-proof.draft']()} <input /></label>
        <button type="button" onClick={() => void new ${read}(socle).readAll()}>{m['language-proof.public']()}</button>
        <button type="button" onClick={() => void new ${file}(socle).download(${input})}>{m['language-proof.file']()}</button></section>`
                        );
            }
        },
    });
}
