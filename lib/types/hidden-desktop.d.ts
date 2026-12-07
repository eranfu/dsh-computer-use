/**
 * The background desktop (helper/Desktop.cs): in background mode, programs the
 * agent starts run on a hidden desktop of their own, so their windows never
 * show on the user's screen or take their foreground, mouse or keyboard.
 *
 * This wrapper keeps the rest of the plugin unaware of it: window lists
 * include the hidden desktop's windows (marked `hidden`), and any helper
 * command aimed at one of them (by hwnd or printHwnd) runs on the helper's
 * thread on that desktop. Screenshots of a hidden window show it alone.
 */
import type { HelperEvent, HelperLike } from './helper-client.js';
export declare class DesktopRouter implements HelperLike {
    private readonly inner;
    private readonly hidden;
    private used;
    constructor(inner: HelperLike);
    /** Whether the agent has started anything on the background desktop in this run. */
    get active(): boolean;
    isHidden(hwnd: number | undefined): boolean;
    call<T = unknown>(cmd: string, args?: Record<string, unknown>, timeoutMs?: number): Promise<T>;
    /** Ask every window on the background desktop to close (an app may still ask to save). */
    closeAll(): Promise<number>;
    onEvent(listener: (event: HelperEvent) => void): () => void;
    dispose(): void;
}
