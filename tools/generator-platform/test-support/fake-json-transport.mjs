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
