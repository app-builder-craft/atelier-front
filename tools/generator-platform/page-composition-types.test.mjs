// La preuve de type que chaque page générée compile (`page-composition.api.ts`)
// est compilée ici, telle quelle, contre des compositions fictives. Une commande
// peut recevoir un fichier ; rien d'autre qu'une donnée n'y passe, quel que soit
// le nom des champs ; ce que la page lit ne porte jamais de fichier.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import ts from 'typescript';

import { renderCompositionApiAssertion } from './renderers/angular-page-composition-api.mjs';
import { renderReactCompositionApiAssertion } from './renderers/react-page-composition-api.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const API = [
    { path: 'envoyer.submit', member: 'submit', kind: 'command' },
    { path: 'fiche.record', member: 'record', kind: 'signal' },
];
const STACKS = {
    angular: {
        render: renderCompositionApiAssertion,
        composition: (
            input,
            record
        ) => `import type { Signal } from '@angular/core';
import type { Observable } from 'rxjs';
export interface PageComposition {
    readonly envoyer: { readonly submit: (input: ${input}) => Observable<{ readonly message: string }> };
    readonly fiche: { readonly record: Signal<${record}> };
}`,
    },
    react: {
        render: renderReactCompositionApiAssertion,
        composition: (input, record) => `export interface PageComposition {
    readonly envoyer: { readonly submit: (input: ${input}) => Promise<{ readonly message: string }> };
    readonly fiche: { readonly record: ${record} };
}`,
    },
};

// Les membres refusés par la preuve, compilée en mémoire à côté de l'atelier.
function refused({ render, composition }, input, record, json = false) {
    const files = {
        [HERE + 'page-composition.ts']: `${composition(input, record)}
export interface Tree { readonly name: string; readonly children?: readonly Tree[] }`,
        [HERE + 'page-composition.api.ts']: render(API, json),
    };
    const options = {
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler,
        lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
    };
    const host = ts.createCompilerHost(options);
    const { getSourceFile, fileExists, readFile } = host;
    host.fileExists = (path) => path in files || fileExists.call(host, path);
    host.readFile = (path) => files[path] ?? readFile.call(host, path);
    host.getSourceFile = (path, target, ...rest) =>
        path in files
            ? ts.createSourceFile(path, files[path], target)
            : getSourceFile.call(host, path, target, ...rest);
    const program = ts.createProgram(Object.keys(files), options, host);
    return ts
        .getPreEmitDiagnostics(program)
        .map(({ file, start, length }) =>
            file.text.slice(start, start + length)
        );
}

const TEXT = '{ readonly titre: string }';
const TOOL = '{ lancer(): void }';
for (const [stack, pieces] of Object.entries(STACKS))
    test(`${stack} : une commande reçoit un fichier, jamais une fonction`, () => {
        const COMMAND = /submit/;
        for (const input of [
            TEXT,
            '{ readonly titre: string; readonly piece?: Blob }',
            '{ readonly name: string; readonly piece?: Blob }',
            '{ readonly pieces: readonly Blob[] }',
            'Tree',
        ])
            assert.deepEqual(refused(pieces, input, TEXT), [], input);
        for (const input of [
            `{ readonly titre: string; readonly outil?: ${TOOL} }`,
            `{ readonly name: string; readonly outil?: ${TOOL} }`,
            // Un objet qui en prolonge un déjà vu n'est pas ce même objet.
            '{ readonly name: string; readonly autre?: { readonly name: string; lancer(): void } }',
            '() => void',
        ]) {
            const [found, ...others] = refused(pieces, input, TEXT);
            assert.match(found ?? '', COMMAND, input);
            assert.deepEqual(others, []);
        }
    });

for (const [stack, pieces] of Object.entries(STACKS))
    test(`${stack} : ce que la page lit ne porte ni fichier ni fonction`, () => {
        for (const json of [false, true]) {
            assert.deepEqual(refused(pieces, TEXT, 'Tree', json), []);
            for (const record of [
                '{ readonly name: string; readonly piece: Blob }',
                `{ readonly name: string; readonly outil?: ${TOOL} }`,
            ]) {
                const [found, ...others] = refused(pieces, TEXT, record, json);
                assert.match(found ?? '', /record/, record);
                assert.deepEqual(others, []);
            }
        }
    });
