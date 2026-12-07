/**
 * Small HTTP bridge for the settings page: live status (helper, displays,
 * resulting screenshot size) and a short overlay preview.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Display, type ScreenshotSizeInfo } from './coords.js';
import type { AppBackendSummary } from './backend-stats.js';
import type { Settings } from './computer.js';
import { type DiagnosticsLog } from './diagnostics.js';
import type { HelperLike } from './helper-client.js';
import type { OverlayController } from './overlay.js';
import type { ScreenshotCache } from './screenshots.js';
import type { SessionGate } from './sessions.js';
import type { SkillStore } from './skills.js';
import { type AgentBrowserKind } from './browser/agent-browser.js';
import { type ExtensionBridge } from './browser/extension-bridge.js';
export declare const STATUS_ROUTE = "/api/dsh-computer-use/status";
export declare const PREVIEW_ROUTE = "/api/dsh-computer-use/preview";
export declare const SCREENSHOTS_ROUTE = "/api/dsh-computer-use/screenshots";
export declare const SCREENSHOTS_CLEAN_ROUTE = "/api/dsh-computer-use/screenshots/clean";
export declare const SKILLS_ROUTE = "/api/dsh-computer-use/skills";
export declare const SESSION_ROUTE = "/api/dsh-computer-use/session";
export declare const DIAGNOSTICS_ROUTE = "/api/dsh-computer-use/diagnostics";
export declare const UPDATE_ROUTE = "/api/dsh-computer-use/update";
export declare const WINDOWS_ROUTE = "/api/dsh-computer-use/windows";
export declare const EXTENSION_ROUTE = "/api/dsh-computer-use/browser-extension";
type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;
export interface StatusBody {
    ok: true;
    version: string;
    platform: string;
    helper: 'ready' | 'error';
    error?: string;
    displays: Array<Display & {
        shot: ScreenshotSizeInfo;
        compactShot: ScreenshotSizeInfo;
    }>;
    controlling: boolean;
}
export declare function statusRoute(helper: HelperLike, settings: () => Settings, overlay: OverlayController, pluginVersion?: string): Handler;
/** Show the overlay for a few seconds so the user can see how it looks (skipped while an agent is controlling). */
export declare function previewRoute(helper: HelperLike, settings: () => Settings, overlay: OverlayController, iconPath: string): Handler;
/** Screenshot cache size and how much of it is orphaned. */
export declare function screenshotsRoute(cache: ScreenshotCache): Handler;
/** Delete orphaned screenshots now. */
export declare function screenshotsCleanRoute(cache: ScreenshotCache): Handler;
/** App skills for the settings page: GET lists them; POST { op: 'save' | 'delete' | 'reset', ... } changes one. */
export declare function skillsRoute(skills: SkillStore): Handler;
/** Per-session computer-use toggle: GET ?sessionId=... reads resolved state; POST { sessionId, enabled } updates and syncs live agents. */
export declare function sessionRoute(gate: SessionGate, settings: () => Settings, parentIdsFor: (sessionId: string) => readonly string[], sync: () => void): Handler;
/** Export a sanitized diagnostic report (plain text by default, or JSON with ?format=json). */
export declare function diagnosticsRoute(helper: HelperLike & {
    available?: boolean;
}, settings: () => Settings, diagnostics: DiagnosticsLog, pluginVersion: string, phaseTiming?: () => {
    samples: number;
    avgSettleMs: number;
    avgShotMs: number;
}, backendStats?: () => readonly AppBackendSummary[]): Handler;
/** Check npmjs & npmmirror concurrently for a newer plugin version. */
export declare function updateRoute(pluginVersion: string): Handler;
/** Passive read-only window list for `@窗口` composer references (never triggers overlay or focus). */
export declare function windowsRoute(helper: HelperLike): Handler;
/** The browser extension: GET reports install and connection; POST { op: 'install' | 'open' | 'uninstall', browser?, open? }. */
export declare function extensionRoute(bridge: ExtensionBridge, browserKind: () => AgentBrowserKind): Handler;
export {};
