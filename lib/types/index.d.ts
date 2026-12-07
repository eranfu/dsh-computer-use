import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { type AccessMode } from './access.js';
import { type AutoScreenshotDetail, type SessionMode, type TypingMode, type WorkMode } from './computer.js';
import { type HostWindowMode, type PetCardSize } from './overlay.js';
/** Parse `/cu [on|off|toggle|status|reset|stop|revoke <app>]` arguments into an action. */
export declare function parseCuCommand(rawInput: string): 'on' | 'off' | 'toggle' | 'status' | 'reset' | 'stop' | 'revoke' | 'invalid';
/** Parse `/interactive [on|off|status]` (no argument turns it on). */
export declare function parseInteractiveCommand(rawInput: string): 'on' | 'off' | 'status' | 'invalid';
/** Extract the app name argument after `/cu revoke ...` (empty means all granted apps). */
export declare function parseCuRevokeTarget(rawInput: string): string;
export { DEFAULTS, ENTRY_ID, resolveConfig } from './settings.js';
export declare const name = "@copylee/dsh-computer-use";
export declare const inject: string[];
export interface Config {
    harnessUrl?: string;
    accessMode?: AccessMode;
    sessionMode?: SessionMode;
    /** @deprecated replaced by sessionMode: 'on' */
    defaultSessionEnabled?: boolean;
    overlay?: boolean;
    overlayLabel?: string;
    hostWindow?: HostWindowMode;
    petStyle?: 'bar' | 'card' | 'compact' | 'detailed';
    /** Legacy: superseded by petStyle. */
    petSize?: PetCardSize;
    cardOpacity?: number;
    /** @deprecated replaced by hostWindow: 'minimize' */
    minimizeHostWindow?: boolean;
    autoScreenshot?: boolean;
    autoScreenshotDetail?: AutoScreenshotDetail;
    settleMs?: number;
    maxLongEdge?: number;
    maxPixels?: number;
    jpegQuality?: number;
    keepScreenshots?: number;
    blockedApps?: string[];
    pauseOnUserInput?: boolean;
    reportUserActions?: boolean;
    userIdleMs?: number;
    typingMode?: TypingMode;
    quickSteps?: boolean;
    nativeHelper?: boolean;
    uiaPointClick?: boolean;
    restorePointer?: boolean;
    protectPasswords?: boolean;
    windowChangeGuard?: boolean;
    handOff?: boolean;
    workMode?: WorkMode;
    browserLane?: 'auto' | 'agent' | 'extension' | 'off';
    agentBrowser?: 'auto' | 'chrome' | 'edge';
    cdpEnabled?: boolean;
    cdpPort?: number;
}
export declare const Config: z<Config>;
export declare function apply(ctx: Context, config?: Config): void;
