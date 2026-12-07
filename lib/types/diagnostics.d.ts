import type { AppBackendSummary } from './backend-stats.js';
import { describeScreenshotSize, type Display } from './coords.js';
import type { Settings } from './computer.js';
export interface DiagnosticCall {
    at: string;
    tool: string;
    action?: string;
    durationMs: number;
    ok: boolean;
    error?: string;
}
export interface DiagnosticSnapshot {
    generatedAt: string;
    pluginVersion: string;
    nodeVersion: string;
    os: string;
    helper: {
        status: 'ready' | 'error';
        nativeAvailable: boolean;
        error?: string;
    };
    displays: Array<{
        index: number;
        primary: boolean;
        width: number;
        height: number;
        dpi: number;
        shot: ReturnType<typeof describeScreenshotSize>;
        compactShot: ReturnType<typeof describeScreenshotSize>;
    }>;
    settings: {
        accessMode: Settings['accessMode'];
        sessionMode: Settings['sessionMode'];
        defaultSessionEnabled: boolean;
        overlay: boolean;
        hostWindow: Settings['hostWindow'];
        petSize: Settings['petSize'];
        cardOpacity: number;
        typingMode: Settings['typingMode'];
        quickSteps: boolean;
        autoScreenshot: boolean;
        autoScreenshotDetail: Settings['autoScreenshotDetail'];
        settleMs: number;
        maxLongEdge: number;
        maxPixels: number;
        jpegQuality: number;
        pauseOnUserInput: boolean;
        reportUserActions: boolean;
        userIdleMs: number;
        nativeHelper: boolean;
        uiaPointClick: boolean;
        restorePointer: boolean;
        protectPasswords: boolean;
        windowChangeGuard: boolean;
        cdpEnabled: boolean;
        cdpPort: number;
        blockedAppsCount: number;
        hasCustomHarnessUrl: boolean;
    };
    recentCalls: readonly DiagnosticCall[];
    phaseTiming?: {
        samples: number;
        avgSettleMs: number;
        avgShotMs: number;
    };
    backendStats?: readonly AppBackendSummary[];
}
export declare class DiagnosticsLog {
    private readonly calls;
    record(entry: Omit<DiagnosticCall, 'at'> & {
        at?: string;
    }): void;
    recent(): readonly DiagnosticCall[];
}
/** Extract a safe short action summary from tool arguments without leaking typed/clipboard text. */
export declare function summarizeToolAction(tool: string, rawArgs: unknown): string | undefined;
export declare function buildDiagnosticSnapshot(options: {
    pluginVersion: string;
    settings: Settings;
    displays: readonly Display[];
    helperStatus: 'ready' | 'error';
    helperError?: string;
    nativeAvailable: boolean;
    recentCalls: readonly DiagnosticCall[];
    phaseTiming?: {
        samples: number;
        avgSettleMs: number;
        avgShotMs: number;
    };
    backendStats?: readonly AppBackendSummary[];
}): DiagnosticSnapshot;
export declare function formatDiagnosticText(snap: DiagnosticSnapshot): string;
