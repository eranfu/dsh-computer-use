export interface CdpTarget {
    id: string;
    type: string;
    title: string;
    url: string;
    webSocketDebuggerUrl?: string;
}
export interface CdpDomElement {
    role: string;
    name: string;
    selector: string;
    x: number;
    y: number;
    width: number;
    height: number;
    value?: string;
    editable?: boolean;
    password?: boolean;
}
export interface CdpSnapshot {
    port: number;
    title: string;
    url: string;
    elements: CdpDomElement[];
}
/** Strip common browser window title suffixes so Chrome/Edge window titles match CDP page titles cleanly. */
export declare function normalizeBrowserTitle(title: string): string;
/** Verify a CDP WebSocket URL points strictly to the loopback interface on the expected port. */
export declare function isLocalCdpWsUrl(wsUrl: string, expectedPort?: number): boolean;
/**
 * Probe candidate localhost debugging ports and return the matching visible page target.
 * Never falls back to an unrelated tab (`pages[0]`) when `titleHint` fails to match or multiple
 * tabs are ambiguous — callers fall back to UIA / OCR instead of leaking another tab's DOM.
 */
export declare function findCdpTarget(options?: {
    ports?: readonly number[];
    titleHint?: string;
    urlHint?: string;
    harnessUrl?: string;
    timeoutMs?: number;
}): Promise<{
    port: number;
    target: CdpTarget;
} | undefined>;
/** Execute one CDP `Runtime.evaluate` returning JSON on a validated local debugger WebSocket URL. */
export declare function evalCdpJson<T>(wsUrl: string, expression: string, timeoutMs?: number, expectedPort?: number): Promise<T | undefined>;
/** Read visible interactive DOM controls from a local CDP-enabled browser tab. */
export declare function readCdpElements(options?: {
    ports?: readonly number[];
    titleHint?: string;
    urlHint?: string;
    harnessUrl?: string;
}): Promise<CdpSnapshot | undefined>;
/** Read visible innerText from a local CDP-enabled browser tab (excluding password inputs). */
export declare function readCdpText(options?: {
    ports?: readonly number[];
    titleHint?: string;
    urlHint?: string;
    harnessUrl?: string;
    tail?: number;
}): Promise<{
    port: number;
    title: string;
    url: string;
    text: string;
} | undefined>;
