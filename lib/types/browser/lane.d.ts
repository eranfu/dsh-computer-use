import type { AgentBrowser } from './agent-browser.js';
import type { CdpConnection } from './connection.js';
import { type PageSnapshot } from './page.js';
export type LaneKind = 'agent' | 'extension';
export type BrowserLaneSetting = 'auto' | 'agent' | 'extension' | 'off';
export interface BrowserSettings {
    browserLane: BrowserLaneSetting;
    maxLongEdge: number;
    jpegQuality: number;
    protectPasswords: boolean;
    harnessUrl?: string | undefined;
}
/** The relay to the user's own browser (extension-bridge.ts). */
export interface ExtensionLike {
    readonly connection: CdpConnection | undefined;
    /** "Chrome/131...", "Edge/131..." of the connected browser. */
    readonly product: string | undefined;
}
export interface Tab {
    key: string;
    lane: LaneKind;
    targetId: string;
    session: string;
    sessionId?: string;
    frameId?: string;
    world?: number;
    url: string;
    title: string;
    loading: boolean;
    dialog?: {
        type: string;
        message: string;
    };
    /** Tabs this one opened (target=_blank, window.open) since the last report. */
    opened: string[];
    /** Screenshot pixels per CSS pixel of the latest screenshot. */
    shotScale: number;
    /** Main-frame navigations so far: an action that navigates waits for the next one. */
    navigations: number;
    /** The user shared it from the extension: when a session lets go, it goes back to being shared. */
    shared?: true;
    /** Whether this tab has been brought in front of the user (so visible actions like typing can stream smoothly). */
    visible?: boolean;
    /** Set once the tab is gone (closed, or its browser quit): why, for the next action's error. */
    gone?: string;
    /** The agent itself is closing it (action "close"), so its end is not news. */
    closing?: boolean;
}
export interface PageShot {
    data: Uint8Array;
    width: number;
    height: number;
}
export interface WaitProbe {
    title: string;
    url: string;
    text: string;
    muts?: number;
    input?: number;
    now?: number;
}
/** Parse pixel dimensions from a JPEG SOF marker so reported size and click scale always match the actual image. */
export declare function jpegSize(buf: Uint8Array): {
    width: number;
    height: number;
} | undefined;
export declare function checkUrl(url: string, harnessUrl?: string): string;
/** One line per numbered control. */
export declare function formatItems(snap: PageSnapshot, limit?: number): string[];
export declare function describeSnapshot(tab: Tab, snap: PageSnapshot, limit?: number): string;
export declare class BrowserLanes {
    private readonly o;
    private readonly tabs;
    private count;
    private readonly wired;
    /** Tabs that went away under a session (key -> why), so its next call is told instead of "no tab t4". */
    private readonly gone;
    constructor(o: {
        settings(): BrowserSettings;
        agent: AgentBrowser;
        extension?: ExtensionLike | undefined;
        log?(message: string): void;
        /** Run `work` and give the user back their foreground window if the browser took it. */
        keepForeground?<T>(work: () => Promise<T>, browserPid: () => number | undefined): Promise<T>;
        /** Bring the agent browser's window to the user (after moving it on screen). */
        focusPid?(pid: number): Promise<void>;
    });
    /** Which lane a new tab goes to. */
    pick(prefer?: LaneKind): LaneKind;
    get extensionProduct(): string | undefined;
    private connection;
    private byTarget;
    private bySession;
    /** Start listening to a connection that just came up (the extension), so tabs the user shares are known before they are used. */
    wire(lane: LaneKind): Promise<void>;
    private event;
    private markGone;
    /** Why a tab of this session is gone, as an error for the action that wanted it. */
    private goneError;
    private add;
    list(session: string): Tab[];
    get(session: string, key: string | undefined): Tab;
    private attach;
    private evaluate;
    /** Wait for a navigation or load the last action started to finish (up to 10 s). */
    private settle;
    private blockedByDialog;
    open(session: string, url: string, prefer?: LaneKind, signal?: AbortSignal): Promise<Tab>;
    snapshot(tab: Tab, all?: boolean): Promise<PageSnapshot>;
    /** Text describing the tab now, for an action's result. */
    report(tab: Tab, withControls: boolean): Promise<string>;
    /**
     * Input that opens alert / confirm / prompt does not return until the dialog
     * is answered: stop waiting as soon as one opens (the result reports it).
     */
    private orDialog;
    private mouse;
    private aim;
    click(tab: Tab, target: {
        id?: number;
        x?: number;
        y?: number;
    }, options?: {
        count?: number;
        button?: 'left' | 'right' | 'middle';
        signal?: AbortSignal;
    }): Promise<string>;
    type(tab: Tab, text: string, options?: {
        id?: number;
        replace?: boolean;
        submit?: boolean;
        signal?: AbortSignal;
        stream?: boolean;
        streamDelayMs?: number;
        onProgress?: (done: number, total: number) => void;
    }): Promise<string>;
    private static readonly COMMANDS;
    keys(tab: Tab, text: string): Promise<string>;
    scroll(tab: Tab, direction: 'up' | 'down' | 'left' | 'right', amount: number, id?: number): Promise<string>;
    select(tab: Tab, id: number, option: string): Promise<string>;
    navigate(tab: Tab, to: string, signal?: AbortSignal): Promise<string>;
    dialog(tab: Tab, accept: boolean, text?: string): Promise<string>;
    read(tab: Tab): Promise<{
        title: string;
        url: string;
        text: string;
    }>;
    /** The page text with its DOM-change counter and the user's last input in it (for wait). */
    probe(tab: Tab): Promise<WaitProbe>;
    screenshot(tab: Tab): Promise<PageShot>;
    close(tab: Tab): Promise<string>;
    /** Put the tab in front of the user (a login, a CAPTCHA, something to look at). */
    show(tab: Tab, visible: boolean, screen: {
        x: number;
        y: number;
        width: number;
        height: number;
    }): Promise<string>;
    /** The session's turn ended or it was disposed: forget its tabs (they stay open in the browser). */
    forget(session: string): void;
}
