/**
 * A DevTools-protocol connection to a whole browser (flattened sessions):
 * commands go out with an optional sessionId, results and events come back.
 * Two transports share it: the agent browser's --remote-debugging-pipe, and
 * the browser extension's relay (see extension-bridge.ts).
 */
export interface CdpEvent {
    method: string;
    params: Record<string, unknown>;
    sessionId?: string;
}
export interface CdpConnection {
    send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>, sessionId?: string, timeoutMs?: number): Promise<T>;
    on(listener: (event: CdpEvent) => void): () => void;
    onClose(listener: () => void): () => void;
    readonly closed: boolean;
    close(): void;
}
/** Shared bookkeeping: ids, pending replies, listeners; the transport only writes and feeds messages in. */
export declare abstract class MessageConnection implements CdpConnection {
    private nextId;
    private readonly pending;
    private readonly listeners;
    private readonly closeListeners;
    closed: boolean;
    protected abstract write(message: Record<string, unknown>): void;
    send<T = Record<string, unknown>>(method: string, params?: Record<string, unknown>, sessionId?: string, timeoutMs?: number): Promise<T>;
    protected receive(message: Record<string, unknown>): void;
    protected closedByPeer(): void;
    on(listener: (event: CdpEvent) => void): () => void;
    onClose(listener: () => void): () => void;
    abstract close(): void;
}
/** --remote-debugging-pipe: messages are JSON separated by NUL bytes on fds 3 (to the browser) and 4 (from it). */
export declare class PipeConnection extends MessageConnection {
    private readonly out;
    private buffer;
    constructor(out: NodeJS.WritableStream, input: NodeJS.ReadableStream);
    protected write(message: Record<string, unknown>): void;
    close(): void;
}
