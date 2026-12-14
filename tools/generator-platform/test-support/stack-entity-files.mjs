// Lot 2, commit 9 : fichiers de l'entité au banc de pile Angular. L'envoi
// (commande `multipart`) et le téléchargement (lecture `file`) de chaque
// domaine sont rendus comme la publication extérieure les publie, au chemin
// de leur publication ; la spec `entity-files.spec.ts` les lit par le
// runtime de la fixture.
import { compileActionRequestV2ExecutionModel } from '../core/action-request-v2-compiler.mjs';
import {
    actionOutputRoot,
    queryOutputRoot,
    SESSION_MODULE,
} from '../core/external-publication-paths.mjs';
import { compileListQueryV2ExecutionModel } from '../core/list-query-v2-compiler.mjs';
import { EXTERNAL_COMPOSITION_COMMAND_OPTIONS } from '../page-composition-targets.mjs';
import { renderAngularActionRequestV2 } from '../renderers/angular-action-request-v2-renderer.mjs';
import { sessionEndpointToken } from '../renderers/angular-application-session-renderer.mjs';
import { renderAngularExternalListQuery } from '../renderers/angular-external-list-query.mjs';
import { pascalCase } from '../renderers/shared.mjs';
import { entityFileDefinitions } from './session-file-fixture.mjs';

// `writePublished(base, files)` et `fromFixture(path)` : ceux du banc.
export async function publishEntityFiles({
    domain,
    backend,
    writePublished,
    fromFixture,
}) {
    const definitions = entityFileDefinitions(backend, domain);
    const token = sessionEndpointToken(`${domain}-service`);
    const exported = [];
    const command = compileActionRequestV2ExecutionModel({
        definition: definitions.attach,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
    });
    const [attach] = command.actions;
    const upload = renderAngularActionRequestV2(
        command,
        {
            services: {
                [`${domain}-service`]: { module: SESSION_MODULE, token },
            },
        },
        EXTERNAL_COMPOSITION_COMMAND_OPTIONS
    );
    const uploadBase = actionOutputRoot(domain, attach.id);
    await writePublished(uploadBase, upload.files);
    exported.push(
        `export { ${pascalCase(attach.id)}Source as AttachFileSource } from '${fromFixture(`${uploadBase}/src/${attach.id}.source`)}';`
    );
    const read = compileListQueryV2ExecutionModel({
        definition: definitions.retrieve,
        backendContractDocument: backend.document,
        backendContractUri: backend.uri,
        profile: 'external',
    });
    const [retrieve] = read.queries;
    const download = renderAngularExternalListQuery(read, {
        module: SESSION_MODULE,
        token,
    });
    const downloadBase = queryOutputRoot(domain, retrieve.id);
    await writePublished(downloadBase, download.files);
    const name = pascalCase(retrieve.id);
    exported.push(
        `export { ${name}Source as RetrieveFileSource } from '${fromFixture(`${downloadBase}/src/${retrieve.id}.source`)}';`,
        `export { ${name}Facade as RetrieveFileFacade } from '${fromFixture(`${downloadBase}/src/${retrieve.id}.facade`)}';`
    );
    return {
        exported,
        entityFiles: {
            attach: {
                path: attach.transport.path,
                status: attach.transport.success_response_status,
                parameters: attach.transport.parameters,
                fields: attach.request_model.fields,
                result: attach.result_model?.fields ?? null,
            },
            retrieve: {
                id: retrieve.id,
                path: retrieve.transport.path,
                parameters: retrieve.transport.parameters,
                mediaType: retrieve.transport.media_type,
                protected:
                    retrieve.request_policy.authentication.mode === 'host',
            },
        },
    };
}
