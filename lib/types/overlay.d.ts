import type { HelperLike } from './helper-client.js';
import { type NoGoZone, type Sketch } from './collab.js';
export interface CancellableAgent {
    cancel(cause: {
        kind: 'user';
    }): void;
}
export type HostWindowMode = 'pet' | 'card' | 'minimize' | 'keep';
export type PetCardSize = 'bar' | 'compact' | 'standard' | 'detailed';
/** Sanitized semantic summary of a physical user takeover action during computer control. */
export interface UserActionEvent {
    at: number;
    kind: 'click' | 'double_click' | 'scroll' | 'type';
    button?: 'left' | 'right' | 'middle';
    direction?: 'up' | 'down' | 'left' | 'right';
    x?: number;
    y?: number;
    exe?: string;
    title?: string;
    role?: string;
    name?: string;
    password?: boolean;
    keys?: number;
}
/** The slice of a DSH assistant-stream frame the progress card reads. */
export interface StreamFrame {
    type: string;
    chunk?: {
        type: string;
        text?: string;
        name?: string;
    };
}
/** Markdown reduced to one plain line for the progress card. */
export declare function plainLine(text: string): string;
/**
 * Reply text hands focus back to DeepSeek Harness only once it keeps streaming on its own:
 * this long after the first reply character with no reasoning or tool call in between, and
 * at least REPLY_HANDOFF_CHARS long. A sentence or two before the next tool call does not
 * flip the window back and forth. A reply this long hands over at once.
 */
export declare const REPLY_HANDOFF_MS = 2200;
export declare const REPLY_HANDOFF_CHARS = 40;
export declare const REPLY_HANDOFF_LONG = 260;
export interface OverlaySettings {
    harnessUrl?: string | undefined;
    overlay: boolean;
    overlayLabel: string;
    hostWindow: HostWindowMode;
    petSize: PetCardSize;
    cardOpacity: number;
    userIdleMs: number;
    /** Quiet / background modes work beside the user, so their input does not hold the agent. */
    workMode?: string | undefined;
    /** false: never block waiting for the user on screen (they may be away or on remote control). */
    handOff?: boolean | undefined;
}
interface WindowRow {
    hwnd: number;
    pid: number;
    exe: string;
    title: string;
    minimized: boolean;
    maximized?: boolean;
    foreground?: boolean;
    x: number;
    y: number;
    width: number;
    height: number;
}
interface DisplayRow {
    x: number;
    y: number;
    width: number;
    height: number;
    workX: number;
    workY: number;
    workWidth: number;
    workHeight: number;
    primary: boolean;
    dpi: number;
}
/** Card rectangle in the bottom-right corner of a display's work area. */
export declare function cardRect(display: DisplayRow): {
    x: number;
    y: number;
    width: number;
    height: number;
};
export declare const CONTROL_STOPPED_MESSAGE = "The user stopped computer control and returned to DeepSeek Harness. Do not perform further desktop actions unless the user asks again; summarize your progress and reply in DeepSeek Harness.";
export interface WaitHandle {
    readonly signal: AbortSignal;
    readonly ready: Promise<void>;
    skipped(): boolean;
    controlStopped(): boolean;
    done(): void;
}
export declare class OverlayController {
    private readonly helper;
    private readonly settings;
    private readonly log;
    /** Absolute path of the pill icon (PNG). */
    private readonly iconPath;
    private agent;
    private visible;
    private idleTimer;
    private unusedTimer;
    private otherTools;
    private layout;
    private boundHost;
    private readonly webHosts;
    private workTab;
    private runId;
    private ending;
    private starting;
    private helperLost;
    private reattaching;
    private stopping;
    private readonly waitSkippers;
    private lastWait;
    private readonly stoppedAgents;
    private controlAbort;
    /** Progress card lines: host-provided reasoning, brief mid-turn reply, and recent operations. */
    private streamAgent;
    private thinking;
    private reply;
    /** Recent steps (tool actions), oldest first. */
    private steps;
    /** Steps this run in all (the list keeps only the last few). */
    private stepTotal;
    private pushTimer;
    /** Pending hand-back to DSH while a reply streams (see REPLY_HANDOFF_MS). */
    private replyTimer;
    /** An instruction the user typed into the progress card. */
    onMessage: ((agent: CancellableAgent, text: string) => void) | undefined;
    /** Marks the user drew on the ink layer (with their note). */
    onSketch: ((agent: CancellableAgent, sketch: Sketch) => void | Promise<void>) | undefined;
    /** The user finished demonstrating a step: their actions, in order. */
    onDemo: ((agent: CancellableAgent, actions: UserActionEvent[]) => void | Promise<void>) | undefined;
    /** Areas (physical px) the user marked off-limits for the rest of this turn. */
    noGoZones: NoGoZone[];
    /** Feedback being delivered: the agent waits as if paused until it is in its queue. */
    private holds;
    /** Said to the agent by the action that waited for that feedback. */
    private feedbackNote;
    /** Recording of a demonstration in progress (undefined when none). */
    private demoActions;
    /** The user's answer to the last pick layer. */
    private lastPick;
    /** Called when control starts (before the first action), e.g. to remember the window layout. */
    onStart: (() => Promise<void>) | undefined;
    onRelease: (() => Promise<void>) | undefined;
    /** Opacity the card was last given, to apply setting changes while it floats. */
    private cardOpacity;
    /** Paused by Esc or the pill; actions wait until resumed. */
    paused: boolean;
    /** When the user last typed or clicked physically while the overlay was up (ms epoch). */
    lastUserInput: number;
    /** Which physical key/action that was, for the log. */
    private lastUserKey;
    /** Bounded sanitized ring buffer of physical user actions since the model last saw them. */
    private userActions;
    constructor(helper: HelperLike, settings: () => OverlaySettings, log: (message: string) => void, 
    /** Absolute path of the pill icon (PNG). */
    iconPath?: string);
    /** Whether the user stopped computer control for this agent's current turn. */
    isControlStopped(agent: unknown): boolean;
    /** Clear the per-turn control-stopped guard once the agent finishes its turn. */
    clearControlStopped(agent: unknown): void;
    /** Wake any active `wait` action early when the user clicks "跳过等待". */
    private skipActiveWaits;
    /** Register an active wait so the Pet card / pill exposes the "跳过等待" button. */
    /**
     * `chain` names what is being waited for (the screen, a browser tab). A wait
     * that follows another on the same thing with no other action in between
     * (see breakWaitChain) keeps the pill's seconds counting instead of restarting.
     */
    beginWait(signal: AbortSignal, chain?: string): WaitHandle;
    /** Any action other than waiting or looking: the next wait counts from zero again. */
    breakWaitChain(): void;
    /** Mark that the computer-use tool finished and we are now waiting for the LLM API response. */
    awaitingModel(agent: unknown): void;
    /** Immediately show "正在输入" in the pet bar / card (no debounce) while text is being entered. */
    beginTyping(detail?: string): void;
    /** Restore normal tool phase after text entry completes. */
    endTyping(): void;
    private recordUserAction;
    /** Whether the user has performed physical mouse/keyboard actions not yet reported to the model. */
    hasUserActions(): boolean;
    /** Return and clear buffered user takeover actions so the model receives them once. */
    drainUserActions(): UserActionEvent[];
    /** The agent currently driving the computer, if any. */
    get controller(): CancellableAgent | undefined;
    /** Did the user type after `since`? */
    userTypedSince(since: number): boolean;
    /**
     * Hold the next action while the user has paused (Esc) or is typing.
     * Returns whether it had to wait, so the caller can re-check the screen.
     */
    yieldToUser(signal: AbortSignal, waitForTyping: boolean): Promise<boolean>;
    /** Why the agent cannot wait for the user on screen right now (undefined: it can). */
    handOffBlocker(): string | undefined;
    /** Whether the user can see the card or border right now (so a hand-off can show and be continued). */
    canHandOff(): boolean;
    /**
     * Ring candidates (physical px) and wait until the user clicks one, writes a
     * note instead, or dismisses it (index -1). Computer use stays paused meanwhile.
     */
    pick(rects: ReadonlyArray<{
        x: number;
        y: number;
        width: number;
        height: number;
    }>, labels: readonly string[], text: string, signal: AbortSignal): Promise<{
        index: number;
        label: string;
        note: string;
        ms: number;
    }>;
    /**
     * Hold the agent (as if paused) while `work` delivers the user's feedback, so
     * no action of the old plan runs before the agent has it. Bounded by HOLD_MAX_MS.
     */
    private holdWhile;
    /** What the agent should know about feedback that arrived while it waited (read once). */
    takeFeedbackNote(): string;
    /** Outline the user's no-go zones on screen and keep them for the action guard (until this turn ends). */
    setNoGo(zones: readonly NoGoZone[]): Promise<void>;
    /**
     * Hand a step to the user: the card says what to do and computer use stays
     * paused until they press continue (or stop). Returns how long they took.
     */
    handOff(text: string, signal: AbortSignal): Promise<number>;
    /** Called before every action: shows the overlay once and updates its status line. */
    begin(agent: CancellableAgent | undefined, status: string): Promise<number>;
    /** A delayed browser operation may not register a work tab for another owner or run. */
    isCurrentRun(run: number, agent: CancellableAgent | undefined): boolean;
    private showOverlay;
    private reattachOverlay;
    private start;
    status(status: string): Promise<void>;
    /** One more step on the card's timeline. */
    private step;
    /** Live model output (DSH agent/assistant-stream) for the progress card. */
    stream(agent: unknown, frame: StreamFrame): void;
    private replyChars;
    private cancelReplyHandoff;
    private handOffReply;
    /** A tool of another plugin started (computer-use tools report their own steps). */
    toolStarted(agent: unknown, name: string, detail: string): void;
    private schedulePush;
    /** Agent finished (idle), was cancelled, or the plugin is stopping. */
    end(agent?: CancellableAgent, replying?: boolean): Promise<void>;
    isRememberedWebWindow(win: {
        hwnd: number;
        pid: number;
    }): boolean;
    forgetWorkTab(agent: unknown): void;
    rememberWorkTab(agent: CancellableAgent | undefined, win: WindowRow, tab: string): void;
    rememberWebHost(win: WindowRow, tab?: string): boolean;
    isWorkTab(agent: CancellableAgent | undefined, win: WindowRow, tab: string): boolean;
    private rememberHost;
    /**
     * Stop computer control without changing foreground focus or
     * cancelling the whole conversation turn. Any in-flight wait exits at once
     * and subsequent desktop tool calls in this turn are refused cleanly until
     * the agent finishes its turn (goes idle).
     */
    private stopControl;
    /** Counted from the last computer action only: model output and other tools do not keep the overlay up. */
    private armUnused;
    private armIdle;
    private updateLayout;
    private shrinkHost;
    private changeLayout;
    private restoreHost;
}
export {};
