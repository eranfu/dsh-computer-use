export interface HelperEvent {
    event: string;
    reason?: string;
    data?: Record<string, unknown>;
}
export interface HelperLike {
    call<T = unknown>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
    onEvent(listener: (event: HelperEvent) => void): () => void;
    dispose(): void;
}
/** A file in helper/ at the package root: one level up from lib/ or src/, two from lib/types/. */
export declare function helperAssetPath(name: string): string;
export declare function helperSourcePath(): string;
/** All modular C# 5 source files under `helper/` compiled together into `cu-helper.exe`. */
export declare function helperSourceFiles(): string[];
/** Compile the helper if this source set has no cached exe yet; returns the exe path. */
export declare function ensureHelperExe(sources?: string | readonly string[]): Promise<string>;
export declare class HelperClient implements HelperLike {
    private readonly log;
    private child;
    private starting;
    private readonly pending;
    private readonly listeners;
    private readonly cardChildren;
    private nextId;
    private disposed;
    /** The helper's last "still running" report: which command, and where it was. */
    private slow;
    constructor(log?: (message: string) => void);
    onEvent(listener: (event: HelperEvent) => void): () => void;
    call<T = unknown>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
    private send;
    dispose(): void;
    private kill;
    private ensure;
    private start;
    private launch;
    private handle;
}
