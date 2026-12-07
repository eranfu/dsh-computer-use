/**
 * Incremental UI Automation tree diffing: caches the previous element snapshot
 * scoped by (sessionId, hwnd, pid, queryProfile) so concurrent sessions or
 * differing query parameters never cross-contaminate diffs, and prefers UIA
 * runtimeId for stable element identity — saving 70-94% tokens on long tasks.
 */
import type { UiElement } from './target.js';
export interface UiElementChange {
    element: UiElement;
    changes: string[];
}
export interface UiDiffScope {
    sessionId: string;
    hwnd: number;
    pid?: number | undefined;
    queryProfile?: string | undefined;
}
export interface UiDiffResult {
    isBaseline: boolean;
    titleChanged: boolean;
    previousTitle?: string;
    added: UiElement[];
    changed: UiElementChange[];
    removed: UiElement[];
    unchangedCount: number;
}
export declare class UiDiffTracker {
    private readonly snapshots;
    /** Record a full snapshot as the latest baseline for `scope` without computing a diff. */
    record(scope: UiDiffScope | number, title: string, elements: readonly UiElement[]): void;
    /** Compute the incremental delta against the last snapshot of `scope`, updating the stored baseline. */
    diff(scope: UiDiffScope | number, title: string, elements: readonly UiElement[]): UiDiffResult;
    /** Remove cached snapshots for a disposed session so memory stays bounded. */
    clearSession(sessionId: string): void;
    clear(hwnd?: number): void;
    private store;
}
