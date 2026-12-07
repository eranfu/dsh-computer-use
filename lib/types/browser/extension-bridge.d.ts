import { type CdpConnection } from './connection.js';
import type { ExtensionLike } from './lane.js';
export declare const HOST_NAME = "com.copylee.dsh_computer_use";
export declare const EXTENSION_ID = "jcbhdmbfgadmpmaamojffgkopehmkbad";
export declare const extensionDir: () => string;
/** One pipe per Windows user, so two people on one machine never meet. */
export declare function pipeName(): string;
export declare class ExtensionBridge implements ExtensionLike {
    private readonly log;
    private readonly pollMs;
    private started;
    private connecting;
    private readonly live;
    private retry;
    /** The connect in flight: a busy pipe (another DSH holds the host) makes Windows retry it for 30 s. */
    private attempt;
    private disposed;
    private readonly listeners;
    constructor(log?: (message: string) => void, pollMs?: number);
    /** The first browser that connected wins; another one waits until it goes. */
    get connection(): CdpConnection | undefined;
    get product(): string | undefined;
    /** Called when a browser's extension comes up (BrowserLanes starts listening to it). */
    onConnect(listener: () => void): () => void;
    /** Look for a browser's host every pollMs while none is connected. */
    start(): void;
    private poll;
    private accept;
    dispose(): void;
}
/**
 * Make `to` match `from` in place: changed files are copied, stale ones removed.
 * The folder itself never disappears, so a browser that has it loaded, or a
 * folder picker showing it, keeps seeing it.
 */
export declare function syncTree(from: string, to: string): Promise<void>;
export interface ExtensionInstallStatus {
    installed: boolean;
    connected: boolean;
    product?: string | undefined;
    extensionDir: string;
    extensionId: string;
}
export declare function extensionStatus(bridge: ExtensionBridge): Promise<ExtensionInstallStatus>;
/**
 * Put the extension's files where the browser can load them, copy the helper
 * exe in as the host, write its secret and its manifest, and register it for
 * Chrome and Edge (per user, no admin rights).
 */
export declare function installExtension(): Promise<void>;
/** Keep an installed host in step with this plugin version (run at startup). */
export declare function refreshExtensionInstall(): Promise<void>;
export declare function uninstallExtension(): Promise<void>;
/** Open the browser's extensions page (to load the unpacked folder) and the folder itself. */
export declare function openExtensionPages(browserPath: string | undefined): void;
