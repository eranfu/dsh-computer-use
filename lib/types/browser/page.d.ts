/**
 * What runs inside a page, in an isolated world of the plugin's own (the
 * page's scripts cannot see it): numbering the controls the agent can use,
 * finding one again by its number, and reading the text. Plus the key table
 * for Input.dispatchKeyEvent.
 */
export interface PageItem {
    id: number;
    role: string;
    name: string;
    x: number;
    y: number;
    w: number;
    h: number;
    value?: string;
    checked?: boolean;
    disabled?: boolean;
    password?: boolean;
    offscreen?: boolean;
}
export interface PageSnapshot {
    title: string;
    url: string;
    vw: number;
    vh: number;
    scrollY: number;
    scrollH: number;
    items: PageItem[];
    truncated: boolean;
}
/** Number the visible controls (all of the page with `all`). */
export declare function snapshotScript(all: boolean, max: number): string;
/** Scroll control `id` into view and report where to click it, and whether something else covers that spot. */
export declare function aimScript(id: number): string;
/** Scroll the page (or the scrollable box around control `id`) by dx, dy CSS pixels; returns where it ended up. */
export declare function scrollScript(id: number | undefined, dx: number, dy: number): string;
/** Give control `id` the keyboard focus; with `select`, select its text so typing replaces it. */
export declare function focusScript(id: number, select: boolean): string;
/** Choose an option of a <select> by its text or value. */
export declare function selectScript(id: number, option: string): string;
/** The page's visible text. */
export declare function textScript(): string;
/**
 * The page text plus what moved since the wait started watching: DOM changes
 * (a counter, so a reply that rewrites the same text still counts) and when
 * someone last typed, clicked or scrolled in the page. Only a wait runs this,
 * and the agent sends no input while it waits, so that input is the user's.
 * The watcher lives in the isolated world and is set up again after a reload.
 */
export declare function waitProbeScript(): string;
/** Whether the field that has the keyboard is a password field. */
export declare function activeIsPasswordScript(): string;
interface KeyDef {
    key: string;
    code: string;
    vk: number;
    text?: string;
}
export interface KeyStroke {
    def: KeyDef;
    modifiers: number;
}
/** "ctrl+a", "Enter", "shift+Tab" ... into key strokes; space separates a sequence ("Tab Tab Enter"). */
export declare function parsePageKeys(text: string): KeyStroke[];
export {};
