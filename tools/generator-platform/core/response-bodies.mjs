export function responseBodyEntries(response) {
    return [
        ...(response?.body ? [['body', response.body]] : []),
        ...(Array.isArray(response?.bodies)
            ? response.bodies.map((body, index) => [`bodies[${index}]`, body])
            : []),
    ];
}

export function responseMediaRefusal(operation) {
    const response = operation?.responses?.find(({ bodies }) => bodies);
    if (response)
        return `CLIENT_RESPONSE_MEDIA: ${operation.id} declares multiple response media types for HTTP ${response.status}`;
}
