export interface SessionResolveOptions {
    defaultEnabled?: boolean;
    alwaysOn?: boolean;
    parentIds?: readonly string[];
}
export interface SessionToggleStatus {
    sessionId: string;
    enabled: boolean;
    explicit: boolean;
    inherited: boolean;
    defaultEnabled: boolean;
    alwaysOn: boolean;
}
export interface AgentLineageLike {
    readonly id?: string;
    readonly session: {
        readonly id: string;
        readonly header?: {
            readonly parentSession?: string;
        };
    };
}
export interface AgentRegistryLike {
    get?(id: string): AgentLineageLike | undefined;
    list?(): readonly AgentLineageLike[];
    isOwnedBy?(id: string, owner: AgentLineageLike): boolean;
}
export declare function defaultSessionsFile(): string;
/**
 * Walk an agent's parent chain (nearest ancestor first), combining durable
 * `session.header.parentSession` with runtime parent ownership for subagents.
 */
export declare function parentSessionChain(agent: AgentLineageLike | undefined, registry?: AgentRegistryLike): string[];
export declare class SessionGate {
    /** Disk path for persistence; pass `null` for an in-memory store (tests). */
    private readonly storeFile;
    private readonly log;
    private readonly entries;
    private saving;
    constructor(
    /** Disk path for persistence; pass `null` for an in-memory store (tests). */
    storeFile?: string | null, log?: (message: string) => void);
    /** Explicit decision stored for `sessionId`, or undefined when unset. */
    explicit(sessionId: string): boolean | undefined;
    /** Effective enabled state for `sessionId`, inheriting ancestors before falling back to `defaultEnabled`. */
    isEnabled(sessionId: string | undefined, options?: SessionResolveOptions): boolean;
    /** Inspect the resolved state plus whether it came from an explicit choice or ancestor inheritance. */
    status(sessionId: string, options?: SessionResolveOptions): SessionToggleStatus;
    /** Persist an explicit on/off choice for `sessionId`. */
    set(sessionId: string, enabled: boolean): void;
    /** Remove an explicit choice so the session falls back to inheritance / default. */
    clear(sessionId: string): void;
    /** Wait for any pending write to settle (used by tests). */
    flush(): Promise<void>;
    private trim;
    private loadSync;
    private persist;
}
