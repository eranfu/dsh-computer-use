/**
 * Single-machine desktop control lease: prevents concurrent sessions / subagents
 * from fighting over the mouse, keyboard, or shared Computer state (`lastMarks`,
 * `seen`, `lastShot`). A session acquires the lease while acting and releases it
 * immediately when its turn ends (or after `idleExpiryMs` of inactivity).
 */
export interface LeaseHolder {
    session: string;
    activeCalls: number;
    acquiredAt: number;
    lastActiveAt: number;
}
export declare class DesktopLease {
    private readonly idleExpiryMs;
    private readonly waitTimeoutMs;
    private holder;
    private readonly waiters;
    private tail;
    constructor(idleExpiryMs?: number, waitTimeoutMs?: number);
    private expireIfIdle;
    /** Current active lease holder (if not expired). */
    current(): Readonly<LeaseHolder> | undefined;
    /** Explicitly release the lease held by `session` (e.g. when a turn finishes). */
    release(session: string): void;
    /** Acquire the desktop lease for `session`, waiting briefly if another session is finishing up. */
    acquire(session: string, signal?: AbortSignal): Promise<void>;
    /** Run `fn` exclusively under `session`'s desktop lease, serializing overlapping calls. */
    withLease<T>(session: string, signal: AbortSignal | undefined, fn: () => Promise<T>): Promise<T>;
    private wakeNext;
}
