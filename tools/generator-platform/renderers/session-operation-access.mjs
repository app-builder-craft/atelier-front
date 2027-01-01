// Ce module source est interne au socle. Les clients publient leur appel,
// jamais la capacité qui autorise le transport à lier la session.
export function operationDeclaration(contract, operation) {
    const auth = operation.request_policy.authentication;
    if (auth.mode === 'omit') return undefined;
    const scheme = auth.schemes?.[0];
    if (
        auth.mode !== 'host' ||
        auth.schemes?.length !== 1 ||
        scheme.kind !== 'bearer' ||
        !scheme.id ||
        !contract.id
    )
        throw new Error('SESSION_OPERATION_SCHEME');
    const { service_id, operation_id, method, path } = operation.transport;
    if (!service_id || !operation_id || !method || !path)
        throw new Error('SESSION_OPERATION_BINDING');
    return {
        contract_id: contract.id,
        service_id,
        operation_id,
        method,
        path,
        security_scheme_id: scheme.id,
    };
}

export function renderOperationAccess(angular) {
    return `${angular ? "import { HttpContextToken } from '@angular/common/http';" : ''}
import type {SessionEndpoint} from './session.types';
import {templateRequestMatches} from './session.projection';
export interface OperationAccess {
 readonly contract_id:string;
 readonly service_id:string;
 readonly operation_id:string;
 readonly method:string;
 readonly path:string;
 readonly security_scheme_id:string;
}
const declared=new WeakSet<OperationAccess>();
export function declareOperation(binding:OperationAccess):OperationAccess {
 const frozen=Object.freeze({...binding});
 declared.add(frozen);
 return frozen;
}
${angular ? 'export const OPERATION_ACCESS=new HttpContextToken<OperationAccess | undefined>(()=>undefined);' : ''}
export function serviceRequest(url: string, endpoints: readonly SessionEndpoint[]): boolean {
    let target: URL;
    try { target = new URL(url); } catch { return false; }
    if (target.origin + target.pathname !== url.split(/[?#]/)[0]) return false;
    return endpoints.some(({ base_url }) => url.startsWith(base_url.replace(/\\/$/, '') + '/'));
}
export function operationMatches(binding:OperationAccess|undefined,url:string,method:string,endpoints:readonly SessionEndpoint[]):boolean{
 if(!binding||!declared.has(binding))return false;
 const bound=endpoints.filter(endpoint=>endpoint.contract_id===binding.contract_id&&endpoint.service_id===binding.service_id);
 return bound.length===1&&templateRequestMatches(url,method,binding.method,binding.path,bound[0].base_url);
}
`;
}

export function withOperationAccess(binding, contract, operation, angular) {
    const declaration = operationDeclaration(contract, operation);
    if (!declaration) return binding;
    const module = JSON.stringify(binding.module + '/operation-access');
    const imports = angular
        ? 'declareOperation, OPERATION_ACCESS'
        : 'declareOperation';
    const source =
        'import { ' +
        imports +
        ' } from ' +
        module +
        ';\nconst operationAccess=declareOperation(' +
        JSON.stringify(declaration) +
        ');\n';
    return { ...binding, access: source };
}
