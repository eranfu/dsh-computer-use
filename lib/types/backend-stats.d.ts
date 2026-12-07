export type ExecutionBackend = 'uia' | 'post_click' | 'message' | 'scroll_pattern' | 'wheel_message' | 'physical' | 'cdp';
export type TrackedAction = 'click' | 'type' | 'scroll' | 'ui_action';
export interface BackendBucket {
    app: string;
    controlType: string;
    action: TrackedAction;
    backend: ExecutionBackend;
    attempts: number;
    successes: number;
    noEffects: number;
    fgFlashes: number;
    totalLatencyMs: number;
    totalFgAwayMs: number;
    lastAt: number;
}
export interface BackendRecordInput {
    app: string;
    controlType?: string | undefined;
    action: TrackedAction;
    backend: ExecutionBackend;
    ok: boolean;
    latencyMs: number;
    fgAwayMs?: number | undefined;
    noEffect?: boolean | undefined;
}
export interface BackendBucketSummary {
    app: string;
    controlType: string;
    action: TrackedAction;
    backend: ExecutionBackend;
    attempts: number;
    successRate: number;
    effectiveRate: number;
    avgLatencyMs: number;
    fgFlashes: number;
    avgFgAwayMs: number;
}
export interface AppBackendSummary {
    app: string;
    recommendedClick: ExecutionBackend | 'auto';
    recommendedBgClick: 'uia' | 'post_click' | 'auto';
    buckets: BackendBucketSummary[];
}
/** Map helper background mechanism strings to a normalized ExecutionBackend. */
export declare function mechanismToBackend(mechanism: string | undefined, fallback?: ExecutionBackend): ExecutionBackend;
export declare class BackendStatsStore {
    private readonly filePath?;
    private readonly buckets;
    private lastBucketKey;
    private lastBucketAt;
    private saveTimer;
    constructor(filePath?: string | undefined);
    private load;
    private scheduleSave;
    flush(): Promise<void>;
    dispose(): void;
    private evictIfNeeded;
    /** Record one backend execution attempt and return its bucket key for optional follow-up feedback. */
    record(input: BackendRecordInput): string;
    /** Flag the immediately preceding recorded click as having no visible screen effect. */
    markLastNoEffect(maxAgeMs?: number): boolean;
    /** Aggregate stats for an app + action + backend across control types (or a specific controlType if given). */
    private aggregate;
    /**
     * Whether foreground coordinate clicks in `app` should bypass UIA point-click
     * and go straight to physical pointer clicks (e.g. Qt/Electron apps where UIA
     * InvokePattern repeatedly fails, has no visual effect, or blocks > 800 ms).
     */
    shouldSkipUiaPointClick(app: string | undefined, controlType?: string): boolean;
    /**
     * Preferred background click mechanism for `app`:
     * returns 'post_click' when UIA background clicks repeatedly fail on an app
     * where posted clicks succeed reliably, otherwise 'uia' or undefined (auto).
     */
    preferredBgClick(app: string | undefined, controlType?: string): 'uia' | 'post_click' | undefined;
    /** Compact per-app summary for diagnostics & bench inspection. */
    summary(): AppBackendSummary[];
}
