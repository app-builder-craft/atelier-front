export const SESSION_REFRESH_STREAM = String.raw`
type BrowserFetch = typeof fetch;
const SIGNAL_SILENCE = 35000;

export function retryDelay(response: Response): number {
    const value = response.headers.get('Retry-After')?.trim();
    if (!value) return 0;
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}

export const sessionRequest = (fetcher: BrowserFetch, url: string, token: string, controller: AbortController, headers: Record<string, string>, locale: string) =>
    fetcher(url, {
        headers: { ...headers, Authorization: 'Bearer ' + token, 'Accept-Language': locale },
        credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal,
    });

class SignalFrames {
    private line = '';
    private splitCR = false;
    private relis = false;
    private emptyData = false;
    private hasData = false;
    private overflow = false;

    read(text: string, activity: () => void, relire: () => void): void {
        for (const char of text) {
            const splitCR = this.splitCR;
            this.splitCR = char === '\r';
            if (char === '\n' && splitCR) continue;
            if (char === '\r' || char === '\n') {
                this.finishLine(activity, relire);
                this.line = '';
                this.overflow = false;
            } else if (this.line.length < 128) this.line += char;
            else this.overflow = true;
        }
    }

    private finishLine(activity: () => void, relire: () => void): void {
        if (this.line === '') {
            if (this.relis && this.hasData && this.emptyData) { activity(); relire(); }
            this.relis = false;
            this.hasData = false;
            this.emptyData = false;
        } else if (this.line.startsWith(':')) activity();
        else if (this.line.startsWith('event:')) {
            this.relis = !this.overflow && this.line.slice(6).replace(/^ /, '') === 'relis';
        } else if (this.line === 'data' || this.line.startsWith('data:')) {
            this.emptyData = !this.hasData && !this.overflow && ['data', 'data:', 'data: '].includes(this.line);
            this.hasData = true;
        }
    }
}

export async function readSignal(response: Response, controller: AbortController, relire: () => void, received: () => void): Promise<void> {
    if (response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'text/event-stream') return;
    const reader = response.body?.getReader();
    if (!reader) return;
    const decoder = new TextDecoder();
    const frames = new SignalFrames();
    let silence: ReturnType<typeof setTimeout> | undefined;
    const watchSilence = () => {
        clearTimeout(silence);
        silence = setTimeout(() => controller.abort(), SIGNAL_SILENCE);
    };
    watchSilence();
    const activity = () => { watchSilence(); received(); };
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done || controller.signal.aborted) break;
            frames.read(decoder.decode(value, { stream: true }), activity, relire);
        }
    } finally {
        clearTimeout(silence);
        reader.releaseLock();
    }
}
`;
