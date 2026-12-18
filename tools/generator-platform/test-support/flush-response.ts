import type { TestRequest } from '@angular/common/http/testing';

// Le backend de test Angular attend le même type de corps que le backend natif.
export function flushResponse(
    request: TestRequest,
    body: Parameters<TestRequest['flush']>[0],
    options?: Parameters<TestRequest['flush']>[1]
): void {
    if (
        request.request.responseType === 'arraybuffer' &&
        body !== null &&
        !(body instanceof ArrayBuffer)
    ) {
        request.flush(
            // TextEncoder peut venir de Node et ArrayBuffer de jsdom.
            Uint8Array.from(new TextEncoder().encode(JSON.stringify(body)))
                .buffer,
            options
        );
    } else {
        request.flush(body, options);
    }
}
