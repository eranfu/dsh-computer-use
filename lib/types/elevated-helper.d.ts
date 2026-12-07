import { type HelperLike } from './helper-client.js';
export interface ElevatedHelperLike {
    readonly active: boolean;
    ensure(session: string, target: string, verb: string): Promise<HelperLike>;
    dispose(): void;
}
export interface ElevatedLaunchResult {
    started?: boolean;
    cancelled?: boolean;
}
export interface ElevatedHelperOptions {
    /** Override the UAC launcher (used by tests to simulate an elevated helper without popping a real UAC dialog). */
    launch?: (pipe: string, keyFile: string) => Promise<ElevatedLaunchResult>;
    /** How long to wait for the elevated helper to connect after UAC approval. */
    connectTimeoutMs?: number;
    /** Directory for temporary one-time secret files. */
    keyDir?: string;
}
export declare class ElevatedHelperClient implements ElevatedHelperLike {
    private readonly baseHelper;
    private readonly log;
    private readonly options;
    private socket;
    private connecting;
    private readonly pending;
    private readonly listeners;
    private readonly declinedSessions;
    private nextId;
    private disposed;
    private readonly proxy;
    constructor(baseHelper: HelperLike, log?: (message: string) => void, options?: ElevatedHelperOptions);
    get active(): boolean;
    ensure(session: string, target: string, verb: string): Promise<HelperLike>;
    dispose(): void;
    private connect;
    private send;
    private handleMessage;
}
