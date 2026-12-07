type RemoteResult<T> = {
    ok: true;
    value: T;
} | {
    ok: false;
    error: {
        code?: string;
        message: string;
    };
};
interface NamespaceView {
    ns: string;
    value: unknown;
    revision: number;
}
/** DSH's workspace navigation: opens a blank session with a prompt in the composer, unsent. */
interface UiWorkspace {
    startSession(workspaceId?: string, options?: {
        prompt?: string;
        whenDraftExists?: 'replace' | 'append' | 'keep';
    }): void;
}
/** The prompt for a new session that finishes the extension install in the browser itself. */
export declare function extensionInstallPrompt(browser: 'chrome' | 'edge', folder: string): string;
interface ClientContext {
    effect(execute: () => (() => void) | void, label?: string): void;
    inject?(deps: string[], callback: (scope: {
        effect(fn: () => (() => void) | void, label?: string): void;
        inputTriggers?: unknown;
        uiWorkspace?: UiWorkspace;
    }) => void): void;
    slots: {
        inject(name: string, register: () => unknown): void;
        register(meta: Record<string, unknown>, render: (props: unknown) => unknown): unknown;
    };
    remote: {
        $on?(event: string, listener: (...args: unknown[]) => void): () => void;
        settings: {
            describe(): Promise<RemoteResult<{
                writable: boolean;
                namespaces: NamespaceView[];
            }>>;
            mutate(ns: string, ops: {
                op: 'set' | 'unset';
                path: string[];
                value?: unknown;
            }[], expectedRevision?: number): Promise<RemoteResult<unknown>>;
        };
    };
}
export declare const inject: string[];
export declare function apply(ctx: ClientContext): void;
export {};
