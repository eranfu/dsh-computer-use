/**
 * Composer `@` reference source for running Windows application windows.
 * Uses DSH's optional `inputTriggers` service (`ctx.inject(['inputTriggers'])`)
 * and queries the passive read-only `/api/dsh-computer-use/windows` endpoint
 * without ever lighting up the overlay or focusing any window.
 */
interface InputTriggersLike {
    registerSource?(source: {
        trigger: string;
        name: string;
        showGroupTitle?: boolean;
        lexicon?: () => unknown[];
        subscribeLexicon?: (session: unknown, listener: () => void) => () => void;
        candidates: (session: unknown, request?: {
            query?: string;
            quoted?: boolean;
            drilled?: boolean;
            signal?: AbortSignal;
        }) => Promise<unknown[]>;
        onPick: (pick: {
            candidate?: {
                value?: unknown;
                label?: string;
                description?: string;
            };
        }) => unknown;
        codec?: {
            clipboardText?: (ref: string) => string;
            serialize?: (ref: string, signal?: AbortSignal) => Promise<string>;
        };
    }): () => void;
}
export declare function registerWindowReferenceSource(scope: {
    effect(fn: () => (() => void) | void, label?: string): void;
    inputTriggers?: InputTriggersLike;
}): void;
export {};
