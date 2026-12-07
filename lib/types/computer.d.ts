import { AccessControl, type AccessMode, type WindowLike } from './access.js';
import { BackendStatsStore } from './backend-stats.js';
import { type BrowserTab } from './browser-host.js';
import { type Display, type Point, type ScreenshotDetail, type Size } from './coords.js';
import type { HelperLike } from './helper-client.js';
import type { ElevatedHelperLike } from './elevated-helper.js';
import { DesktopLease } from './lease.js';
import { type UiElement } from './target.js';
import { UiDiffTracker } from './ui-diff.js';
import { type NoGoZone, type SketchCircle } from './collab.js';
import { type CancellableAgent, type HostWindowMode, type OverlayController, type PetCardSize, type UserActionEvent, type WaitHandle } from './overlay.js';
export type AutoScreenshotDetail = 'standard' | 'compact';
export type SessionMode = 'off' | 'on' | 'always';
export interface Settings {
    /** Web GUI origin, inferred from the local web server unless configured. */
    harnessUrl?: string | undefined;
    accessMode: AccessMode;
    /** Per-session activation mode: off (per-session pill, default off), on (default on with pill), always (always on, hide composer pill). */
    sessionMode: SessionMode;
    /** Derived convenience flag (`sessionMode !== 'off'`); kept for backwards compatibility. */
    defaultSessionEnabled: boolean;
    blockedApps: string[];
    overlay: boolean;
    overlayLabel: string;
    hostWindow: HostWindowMode;
    /** Size tier for the mini progress card: compact, standard, or detailed. */
    petSize: PetCardSize;
    /** Card opacity in percent while controlling (it turns opaque when the pointer rests on it). */
    cardOpacity: number;
    maxLongEdge: number;
    maxPixels: number;
    jpegQuality: number;
    /** Screenshots kept as images in a conversation; older ones become text placeholders and their files are cleaned up. 0 keeps all. */
    keepScreenshots: number;
    autoScreenshot: boolean;
    /** Detail tier for automatic post-action screenshots: standard or compact (smaller/cheaper). */
    autoScreenshotDetail: AutoScreenshotDetail;
    settleMs: number;
    /** Pause while the user types or clicks physically. */
    pauseOnUserInput: boolean;
    /** Feed sanitized summaries of user physical clicks/scrolls/typing back to the model when the user intervenes. */
    reportUserActions: boolean;
    /** How long the keyboard must be quiet before resuming. */
    userIdleMs: number;
    /** How text is entered: stream = paste block by block, type = key by key, paste = at once. */
    typingMode: TypingMode;
    /** Run the model at its lowest reasoning effort for the requests in the middle of operating the computer. */
    quickSteps: boolean;
    /** Run screenshots, display / window queries and idle input in-process through DSH's koffi instead of the C# helper. */
    nativeHelper: boolean;
    /** Try background UIA semantic click at coordinate before falling back to a physical pointer click. */
    uiaPointClick: boolean;
    /** Restore the user's physical mouse position right after a physical click. */
    restorePointer: boolean;
    /** Refuse automated typing into password fields (UIA IsPassword / Win32 ES_PASSWORD) and mask values. */
    protectPasswords: boolean;
    /** Guard coordinate clicks/drags when the foreground window moved/resized or is occluded since the last screenshot. */
    windowChangeGuard: boolean;
    /** The agent may pause and wait for the user to act on screen (show_user wait, pick). Off for remote control. */
    handOff: boolean;
    /**
     * How much the agent may use the user's foreground: collab (visible, hands steps over),
     * efficient (fastest route), quiet (background first, borrow briefly), background (never).
     */
    workMode: WorkMode;
    /** Background web tabs: auto (extension if connected, else the agent browser), agent, extension, off. */
    browserLane: 'auto' | 'agent' | 'extension' | 'off';
    /** Which browser the agent browser runs. */
    agentBrowser: 'auto' | 'chrome' | 'edge';
    /** Explicitly enable the optional local Chromium CDP browser fast-lane (off by default unless enabled or cdpPort > 0). */
    cdpEnabled: boolean;
    /** Optional local Chromium remote debugging port for CDP fast-lane (0 = default port 9222 when cdpEnabled is true). */
    cdpPort: number;
}
export type TypingMode = 'stream' | 'type' | 'paste';
export type WorkMode = 'collab' | 'efficient' | 'quiet' | 'background';
export interface WindowInfo extends WindowLike {
    hwnd: number;
    pid: number;
    className: string;
    path: string;
    x: number;
    y: number;
    width: number;
    height: number;
    minimized: boolean;
    maximized: boolean;
    foreground?: boolean;
    /** On the background desktop (programs the agent started in background mode): never on the user's screen. */
    hidden?: boolean;
    /** Running with administrator privileges while this plugin is non-elevated (Windows UIPI blocks input/window control). */
    elevated?: boolean;
}
export interface Shot {
    data: Uint8Array;
    width: number;
    height: number;
}
/** What a tool call knows about its caller. */
export interface CallContext {
    session: string;
    agent: CancellableAgent | undefined;
    signal: AbortSignal;
    /** Whether the conversation model can look at images. */
    vision: boolean;
    /** The session never prompts for approval (full access / auto review): access requests are granted as they come. */
    autoApprove?: boolean;
}
export declare const ACTIONS: readonly ["screenshot", "left_click", "right_click", "middle_click", "double_click", "triple_click", "mouse_move", "left_click_drag", "left_mouse_down", "left_mouse_up", "scroll", "type", "key", "hold_key", "wait", "zoom", "cursor_position", "ui_action"];
export type Action = typeof ACTIONS[number];
export type UiSemanticOperation = 'invoke' | 'focus' | 'set_checked' | 'expand' | 'collapse' | 'select' | 'set_value';
export type ActionFeedback = 'auto' | 'state' | 'diff' | 'screenshot' | 'none';
export interface ActionInput {
    action: Action;
    coordinate?: number[];
    start_coordinate?: number[];
    text?: string;
    modifiers?: string;
    scroll_direction?: 'up' | 'down' | 'left' | 'right';
    scroll_amount?: number;
    duration?: number;
    region?: number[];
    /** A control named by what it says, instead of a coordinate. */
    target?: string;
    /** With a coordinate click: the visible text or name of what the model means to hit; a wrong point is moved onto it. */
    label?: string;
    /** ui_action: deterministic UIA Control Pattern operation on `target`. */
    operation?: UiSemanticOperation;
    /** ui_action (set_checked): desired idempotent checked state (true/false). */
    checked?: boolean;
    /** ui_action (set_value): value to set directly via ValuePattern. */
    value?: string;
    /** wait: what to wait for ("window:记事本", "target:保存"). */
    until?: string;
    /** wait: wait for it to disappear instead. */
    gone?: boolean;
    /** screenshot / zoom: capture even when pixels match the previous image. */
    force?: boolean;
    /** Screenshot detail: 'high' uses full configured limits; 'low' uses a compact budget for quick checks. */
    detail?: ScreenshotDetail;
    /** type: select all (Ctrl+A) before entering replacement text. */
    replace?: boolean;
    /** Post-action feedback mode: 'auto' skips screenshots for verified deterministic ui_action, 'state'/'none' skips screenshot, 'diff' returns UIA delta, 'screenshot' forces visual capture. */
    feedback?: ActionFeedback;
}
export interface ActionOutcome {
    text: string;
    /** A screenshot or zoom image to return to the model, or 'unchanged' when deduplicated. */
    image?: Shot | 'unchanged';
    /** The action was not performed because the user took over the keyboard. */
    skipped?: boolean;
    /** True when a deterministic UIA Control Pattern read back and verified the desired post-state. */
    verified?: boolean;
    /** For input actions: 'observed' = read back from the control, 'unconfirmed' = read back and it does not match, 'sent' = input sent, nothing to read back. */
    verification?: Verification;
}
export type Verification = 'observed' | 'unconfirmed' | 'sent';
/** Whitespace-insensitive tail of typed text, as it should appear in the field afterwards. */
export declare function typedTextLanded(typed: string, fieldValue: string): boolean;
export interface ClickResult {
    x?: number;
    y?: number;
    button?: string;
    count?: number;
    repeat?: number;
}
export interface OcrBox {
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
}
export interface OcrLine extends OcrBox {
    words: OcrBox[];
}
/** Exact label bounds, including labels Windows OCR split into several words. */
export declare function ocrLabelBoxes(lines: OcrLine[], label: string): Array<OcrBox & {
    lineText: string;
}>;
export interface OcrResult extends Partial<WindowInfo> {
    language: string;
    text: string;
    x: number;
    y: number;
    width: number;
    height: number;
    lines: OcrLine[];
}
/** Text returned instead of an identical screenshot. */
export declare const UNCHANGED_TEXT = "Compared with the previous screenshot, the action had no visible effect. If a click missed, locate the intended control by name or marks. For visible text use ui_elements({ocr:true, query:\"label\"}) to get its exact position and surrounding text before retrying.";
/** wait until: give up early once the screen and window text have been still this long. */
export declare const WAIT_STILL_MS = 6000;
export declare const WAIT_STILL_WINDOW_MS = 15000;
/** Longest adaptive wait for the screen to settle after an action. */
export declare const MAX_SETTLE_MS = 2500;
export declare class Computer {
    readonly helper: HelperLike;
    readonly access: AccessControl;
    readonly overlay: OverlayController;
    readonly settings: () => Settings;
    readonly elevated?: ElevatedHelperLike | undefined;
    readonly backendStats: BackendStatsStore;
    private displays;
    private displayIndex;
    private heldButton;
    /** Dimensions of the latest full-display screenshot shown to the model (keeps coordinate conversion exact across detail modes). */
    private lastShot;
    /** Recent click locations (repeat counter + scoped auto physical-click fallback if a UIA invoke had no effect). */
    private readonly clickHistory;
    /** Per-session turn counter so helper-side click repeat history resets cleanly across sessions and turns. */
    private readonly turnEpochs;
    /** Rolling per-phase timing samples (settle + screenshot) for diagnostics & performance profiling. */
    private readonly phaseSamples;
    /** The agent that last wrote the clipboard; when it goes idle the user's clipboard comes back. */
    clipboardAgent: CancellableAgent | undefined;
    /** Single-machine desktop control lease preventing concurrent sessions from colliding. */
    readonly lease: DesktopLease;
    /** Per-window UI Automation tree snapshot tracker for incremental `diff: true` queries. */
    readonly uiDiff: UiDiffTracker;
    constructor(helper: HelperLike, access: AccessControl, overlay: OverlayController, settings: () => Settings, lease?: DesktopLease, elevated?: ElevatedHelperLike | undefined, backendStats?: BackendStatsStore);
    /** Helper to use for a window: automatically elevates via UAC on demand when the target is an admin (UIPI) window. */
    helperFor(call: CallContext, win: WindowInfo | undefined, verb: string, requireForElevated?: boolean): Promise<HelperLike>;
    refreshDisplays(): Promise<Display[]>;
    display(): Promise<Display>;
    selectDisplay(index: number): Promise<Display>;
    get currentIndex(): number;
    private shotBudget;
    shotSize(display: Display, detail?: ScreenshotDetail): Size;
    /** Coordinate space of the latest full screenshot of `display` (or its default full size before any capture). */
    coordSize(display: Display): Size;
    private point;
    toModel(point: Point): Promise<Point & {
        offscreen: boolean;
    }>;
    /** Unconditional full screenshot (used when the model must see a fresh frame, e.g. after pause/switch). */
    screenshot(detail?: ScreenshotDetail): Promise<Shot>;
    /**
     * Explicit model-requested screenshot: deduplicates against the last full
     * screenshot shown to the model unless `force: true` or higher detail is asked.
     */
    takeScreenshot(options?: {
        force?: boolean;
        detail?: ScreenshotDetail;
    }): Promise<Shot | 'unchanged'>;
    /**
     * A fresh post-action screenshot, or 'unchanged' when the screen looks the
     * same as in the last one the model saw (saves an image and tells it the
     * action had no visible effect). Respects `autoScreenshotDetail` unless
     * overridden by an explicit `detail`.
     */
    freshShot(detail?: ScreenshotDetail): Promise<Shot | 'unchanged'>;
    /** The foreground window as of the model's latest look at the screen. */
    private seen;
    /** The last wait found the work window closed or behind the user's: the next blind input is held once. */
    private leftBehind;
    /** Snapshot of the foreground window geometry captured during the latest screenshot/marks look. */
    private lastShotWindow;
    /** Most recent Set-of-Marks element list so `target: "#12"` resolves directly until the screen mutates. */
    private lastMarks;
    /** The latest foreground window that was not DeepSeek Harness itself. */
    private lastTarget;
    /** A new turn starts: the user may have rearranged things while chatting. */
    resetLook(): void;
    /** Drop cached Set-of-Marks indices whenever the screen or foreground state mutates. */
    invalidateMarks(): void;
    private remember;
    /**
     * Did another window come to the front since the model last looked, without
     * the agent acting in between? Then the user (or a popup) changed the screen.
     */
    private foregroundChanged;
    private capture;
    /** In quiet / background modes, the work window when it is not in front: screenshots draw it over what covers it. */
    private coveredWork;
    zoom(region: number[] | undefined, options?: {
        force?: boolean;
        detail?: ScreenshotDetail;
    }): Promise<Shot | 'unchanged'>;
    /** Record a click position and return how many times this spot (±24 px) was clicked in the same session & window in the last 2 minutes. */
    private noteClick;
    /**
     * Whether this spot (±24 px) in the same session & window was recently invoked via UIA
     * (and is NOT a non-idempotent submit/delete/pay button), so a retry upgrades to physical click.
     */
    private hadRecentUiaClickAt;
    /** Rolling average settle/screenshot phase timings for diagnostics. */
    timingSummary(): {
        samples: number;
        avgSettleMs: number;
        avgShotMs: number;
    };
    /** The window the agent works in while it stays out of the user's way (quiet / background modes). */
    private work;
    /** The text field a background click picked: where the next `type` without a target goes. */
    private field;
    /** Sessions whose current turn the user let use the foreground (background mode escalated to collaboration). */
    private readonly foregroundGrants;
    /** The work mode for this session's turn. */
    mode(session?: string): WorkMode;
    /** Quiet and background modes keep away from the user's foreground, mouse and keyboard. */
    isQuiet(session?: string): boolean;
    /** The user approved foreground control for the rest of this session's turn. */
    grantForeground(session: string): void;
    /** The session's turn ended: a foreground grant and per-turn click repeat history last one turn. */
    endTurn(session: string): void;
    /** Make `win` the window the agent works in without bringing it forward. */
    setWork(win: WindowInfo | undefined): void;
    /** The work window with its current geometry, if it still exists. */
    workWindow(): Promise<WindowInfo | undefined>;
    /**
     * Where named targets are looked up: the work window in quiet / background
     * modes (it may be behind the user's windows), else the foreground window.
     */
    targetWindow(session?: string): Promise<WindowInfo | undefined>;
    /** A minimized work window is shown again behind the user's windows (it cannot be drawn or acted on minimized). */
    unminimizeQuietly(win: WindowInfo): Promise<void>;
    foreground(): Promise<WindowInfo | undefined>;
    /**
     * The user clicked into the DeepSeek Harness card (to read or scroll the
     * chat): keys would go there. Put the window the agent was working in back
     * in front instead of refusing.
     */
    private refocusFromHost;
    /** Prefer sampling the visible foreground target window (clamped to current display) so taskbar/side-app animations never disrupt settle detection. */
    private settleRect;
    /** Wait at most `maxMs`, returning once the screen settles (for waits ≥ 4s, waits for a real visual update first and emits progress checkpoints if still changing so AI can act early or wait again). */
    waitForQuiet(maxMs: number, signal: AbortSignal, wait?: WaitHandle): Promise<{
        ms: number;
        skipped: boolean;
        changed?: boolean;
        checkpoint?: boolean;
    }>;
    /** Wait until the screen stops changing (bounded), instead of a fixed delay. */
    settle(signal: AbortSignal): Promise<void>;
    windowAt(point: Point): Promise<WindowInfo | undefined>;
    windows(): Promise<WindowInfo[]>;
    /** Windows when control started (hwnd -> minimized), and windows brought back from the tray since. */
    private before;
    private readonly fromTray;
    /** Remember the window layout at the start of a task, to tell what the agent opened or restored. */
    noteStart(): Promise<void>;
    noteFromTray(hwnd: number): void;
    /** How a window relates to the layout before the task: opened by the agent, or restored from minimized / tray. */
    origin(win: WindowInfo): 'opened' | 'minimized' | 'tray' | undefined;
    /** Programs running without any visible window (closed to the system tray); `tray` = has a tray icon. */
    backgroundApps(tray?: boolean): Promise<Array<WindowInfo & {
        tray: boolean;
    }>>;
    cursor(): Promise<Point>;
    /** Short description of the frontmost window, for result text. */
    describeForeground(): Promise<string>;
    /** Enforce access control for read/observe surfaces (UIA, OCR, Set-of-Marks, CDP, clipboard). */
    assertReadable(call: CallContext, win: WindowInfo | undefined, verb?: string, requireGrant?: boolean): void;
    assertAllowed(call: CallContext, win: WindowInfo | undefined, verb: string): Promise<BrowserTab | undefined>;
    private checkWebContent;
    /** Physical rectangles of the strokes the user drew with the no-go pen. */
    static noGoRects(sketch: {
        strokes: readonly (readonly number[])[];
        noGo?: readonly number[] | undefined;
    }): NoGoZone[];
    /**
     * Tie each new no-go zone to the window under it, so it follows that window
     * when it moves (the DSH card, the desktop and the taskbar stay screen zones).
     */
    bindNoGo(): Promise<void>;
    /** Move window-bound zones to where their window is now; drop those whose window closed. */
    private liveNoGo;
    /** Refuse input aimed inside an area the user marked off-limits this turn. */
    private guardNoGo;
    /** Keys go to the focused control: refuse them when it lies in a no-go zone. */
    private guardNoGoFocus;
    private assertNotElevated;
    private checkPointer;
    private checkKeyboard;
    private sendKeys;
    /** Overlay status line for an action (Chinese, shown to the user). */
    static statusOf(input: ActionInput): string;
    /**
     * Controls of the foreground window, in physical pixels. `where` picks the
     * window itself or its popups (open menus and flyouts are windows of their
     * own). They are read separately because scanning both costs a second or
     * more on a file dialog, and the control is nearly always in the window.
     */
    elements(where?: 'window' | 'popups', hwnd?: number): Promise<UiElement[]>;
    /** Read visible text and physical bounding boxes via built-in Windows OCR. */
    ocr(hwnd?: number): Promise<OcrResult>;
    /** Capture a Set-of-Marks annotated screenshot and cache indexed elements so `target: "#N"` works directly. */
    marks(hwnd?: number, max?: number, helper?: HelperLike): Promise<{
        window: Partial<WindowInfo>;
        elements: UiElement[];
        shot: Shot;
    }>;
    /** Targeted C#-side UIA lookup; returns undefined if helper does not support `ui_find`. */
    findElements(options: {
        hwnd?: number;
        automationId?: string;
        role?: string;
        name?: string;
        query?: string;
        maxMatches?: number;
    }, helper?: HelperLike): Promise<(Partial<WindowInfo> & {
        elements: UiElement[];
        truncated?: boolean;
    }) | undefined>;
    /**
     * Look for a named control via tiered C#-side targeted UIA lookup:
     * 1. Exact AutomationId native PropertyCondition
     * 2. Exact Name (+ optional Role) native PropertyCondition
     * 3. Role + fuzzy query (accepting unique results only when not truncated)
     * 4. Full window UIA -> popup UIA -> Windows OCR fallback.
     */
    private find;
    /**
     * Where a named control is. It may still be appearing (the menu just
     * opened), so look again for a few seconds before giving up; an ambiguous
     * name fails at once, with the candidates, rather than clicking a guess.
     */
    locate(target: string, signal: AbortSignal, waitMs?: number, session?: string): Promise<{
        point: Point;
        element: UiElement;
        window: WindowInfo;
    }>;
    /**
     * A coordinate click that lands on bare background a few pixels from one small
     * control (a 14 px icon button, a radio dot) was almost surely meant for it: the
     * model's estimate from a downscaled screenshot is off by a few pixels. Move the
     * click to that control's centre. Text, fields and large controls are never
     * snapped to, and nothing moves when two controls are in reach.
     */
    private snapToSmall;
    /**
     * The model named what it means to click (`label`). Reading a coordinate off a
     * downscaled screenshot can be tens of pixels off; the name is not. When the point
     * is not on that control, find the control by its name (UIA, then OCR) and click
     * its centre: the nearest one when the name is on screen more than once.
     */
    private aimAtLabel;
    /** The point an action aims at: a named control, a coordinate, or nothing (the cursor). */
    private aim;
    private checkNamed;
    private checkNamedPoint;
    private semanticAction;
    private namedClickPoint;
    /**
     * A press outside an open menu or flyout only closes it (light dismiss), so a
     * drag that starts there draws nothing (Paint's shape gallery left open).
     * Close such popups of the app under the start point with Esc first.
     * Returns how many Esc presses it took.
     */
    private closePopupsOutside;
    /** The window a wait is watching (the work window in quiet / background modes), if it is the user's app rather than DSH or a shell overlay. */
    private watchedWindow;
    /** Whether `win` is still open; undefined when that cannot be told. */
    private alive;
    /**
     * The window the agent was working in closed while it waited (the user shut
     * the app or the browser): say so plainly, so the next step does not click
     * where it used to be.
     */
    private goneNote;
    /**
     * The user brought another app to the front while the agent waited (to answer
     * a message, look something up): the work window is still open but behind it,
     * and the next click or key would land in the user's window. Say which one.
     */
    private focusNote;
    /** wait with `until`: done as soon as the window or control is there (or gone), or the user clicks "跳过等待". */
    private waitUntil;
    /** Drain buffered physical user actions and format them in screenshot coordinates for the model. */
    drainUserActionNotes(): Promise<string>;
    /** Format physical user takeover actions into concise screenshot-coordinate context for the model. */
    private formatUserActions;
    /** One numbered line per physical user action, in screenshot coordinates. */
    userActionLines(actions: readonly UserActionEvent[]): Promise<string[]>;
    /** Compare the focused field with what was just typed (ValuePattern only; rich editors report 'sent'). */
    private readBackTyped;
    /** Run one action. Returns text plus an image for screenshot/zoom. */
    run(input: ActionInput, call: CallContext): Promise<ActionOutcome>;
    /**
     * Quiet mode, when a step has no background route: wait until the user's hands
     * are off the keyboard and mouse, bring the work window forward, act, then put
     * the user's window and pointer back.
     */
    private borrow;
    /** The window a background action at `p` goes to: the work window if `p` is in it, else the window there. */
    private quietWindowAt;
    /**
     * Quiet / background modes: do the action inside its window through UI
     * Automation (or the control's own messages), leaving the user's foreground,
     * pointer and keyboard alone. Undefined when it has no background route.
     */
    private quietAction;
    /**
     * Some controls activate their window when pressed through UI Automation
     * (Win32 buttons click themselves with a simulated mouse press). Give the
     * user's window back; a dialog the step opened becomes the work window.
     */
    private keepForeground;
    /** Why the last action had no background route, for the NEEDS_FOREGROUND message. */
    private quietNote;
    /**
     * A Chromium-based window (browsers, Electron apps) that is fully covered
     * pauses its page: input sent in the background would wait until it shows.
     */
    private pausedWhenCovered;
    private quietRoute;
    private perform;
    /**
     * Enter text the way the settings ask. Long text is pasted (literally: typing
     * Markdown key by key trips editors' auto-formatting); in stream mode block
     * by block so the user watches it appear. Between pieces the user can pause
     * (Esc / typing); if another window comes to the front meanwhile, stop.
     */
    private enterText;
    /** Run `step` per piece; between pieces yield to the user and make sure the target window is still in front. */
    private pieces;
    /** Release a mouse button left down by an aborted run. */
    releaseHeld(): Promise<void>;
    /**
     * After a mutating action: wait for the screen to settle, then capture
     * (vision models only). A wait already waited, so it is captured at once:
     * "wait, then look" should be one step, not two.
     */
    after(inputs: readonly ActionInput[], call: CallContext, detail?: ScreenshotDetail, forceScreenshot?: boolean): Promise<Shot | 'unchanged' | undefined>;
    /** Bring a window forward and verify it is the foreground window. */
    focus(win: WindowInfo, call?: CallContext): Promise<WindowInfo & {
        focused: boolean;
    }>;
    /** Window rectangle in screenshot coordinates, for listings. */
    windowBox(win: WindowInfo): Promise<string>;
    /**
     * The user's marks as the model should see them: a fresh full screenshot of
     * the current display with the strokes painted in (it becomes the model's
     * latest view), each stroke's box in its coordinates, and the text inside.
     */
    sketchView(strokes: readonly (readonly number[])[], noGo?: readonly number[]): Promise<{
        shot: Shot;
        circles: SketchCircle[];
    }>;
    /**
     * The text inside each rectangle. One or two marks: OCR each. More: one OCR
     * over the area they span, its lines handed out by position (one pass instead
     * of up to 12, and every mark reads the same moment of the screen).
     */
    private readMarks;
    /**
     * The physical rectangle `show_user` should circle: a named control, a
     * screenshot region, or a spot around a coordinate.
     */
    calloutRect(input: {
        target?: string;
        region?: number[];
        coordinate?: number[];
    }, signal: AbortSignal): Promise<{
        x: number;
        y: number;
        width: number;
        height: number;
        label: string;
    }>;
}
