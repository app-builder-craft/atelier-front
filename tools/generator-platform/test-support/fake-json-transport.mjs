// Interface du transport factice des bancs de source. G5 est éprouvé sur les
// transports rendus ; ici le banc décide de la réponse de chaque requête.
export async function requestJson(url, init) {
    const response = await this.request(url, init);
    const text = await response.text();
    let payload = null;
    if (text) {
        try {
            payload = JSON.parse(text);
        } catch {
            payload = undefined;
        }
    }
    return { response, payload };
}

// Le double capture aussi la déclaration réellement émise par la source.
// La vérification de son identité appartient aux essais du transport rendu.
export const operationModule =
    'export const declareOperation = binding => Object.freeze({...binding});';
