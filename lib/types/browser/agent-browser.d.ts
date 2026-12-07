import { type CdpConnection } from './connection.js';
export type AgentBrowserKind = 'auto' | 'chrome' | 'edge';
/** Where the window waits while the agent works: far off every display. */
export declare const OFFSCREEN: {
    left: number;
    top: number;
};
export declare const WINDOW_SIZE: {
    width: number;
    height: number;
};
export declare function chromiumFlags(profile: string): string[];
export declare function findBrowser(kind: AgentBrowserKind, exists?: (path: string) => boolean): {
    kind: 'chrome' | 'edge';
    path: string;
} | undefined;
export declare class AgentBrowser {
    private readonly kind;
    private readonly log;
    private child;
    private connection;
    private starting;
    /** Which browser runs now. */
    info: {
        kind: 'chrome' | 'edge';
        path: string;
        pid: number;
    } | undefined;
    constructor(kind: () => AgentBrowserKind, log?: (message: string) => void);
    get running(): boolean;
    /** The connection, starting the browser if needed. */
    connect(): Promise<CdpConnection>;
    private start;
    /** Close the agent browser (its profile, logins included, stays on disk). */
    stop(): Promise<void>;
}
