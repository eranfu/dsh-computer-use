import type { ActionInput } from './computer.js';
export declare const MAX_MACRO_ACTIONS = 30;
export interface ActionMacro {
    id: string;
    name: string;
    app?: string;
    description: string;
    params: string[];
    actions: ActionInput[];
    updatedAt: number;
}
export interface MacroInput {
    name: string;
    app?: string;
    description?: string;
    actions: ActionInput[];
}
export declare function macroId(name: string): string;
/** Collect `{{param}}` placeholder names referenced across macro actions. */
export declare function extractMacroParams(actions: readonly ActionInput[]): string[];
/** Substitute `{{param}}` placeholders into a fresh copy of `actions`. */
export declare function renderMacroActions(actions: readonly ActionInput[], params?: Record<string, string | number | boolean>): ActionInput[];
export declare class MacroStore {
    readonly dir: string;
    constructor(dir?: string);
    list(): ActionMacro[];
    get(nameOrId: string): ActionMacro | undefined;
    save(input: MacroInput): ActionMacro;
    remove(nameOrId: string): boolean;
}
