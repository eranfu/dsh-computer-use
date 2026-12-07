import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { type MacroStore } from './macros.js';
import { type SkillStore } from './skills.js';
import { Computer, type ActionInput, type CallContext, type Shot, type WindowInfo } from './computer.js';
import { type BrowserLanes } from './browser/lane.js';
type ToolDefinition = ReturnType<typeof defineTool>;
export interface ToolHost {
    computer: Computer;
    /** Persist an image so the model can see it. */
    saveImage(shot: Shot, name: string): Promise<ImageAttachmentRef>;
    /** Build the per-call context (session, agent, vision support). */
    context(exec: unknown): Promise<CallContext>;
    /** Per-app notes the agent keeps (optional: tests run without). */
    skills?: SkillStore;
    /** Saved replayable action macros (optional: tests run without). */
    macros?: MacroStore;
    /** True when the sibling `@copylee/dsh-office` COM plugin is active in DSH. */
    hasOfficePlugin?: () => boolean;
    /** Background web tabs (agent browser / browser extension); optional: tests run without. */
    browser?: BrowserLanes;
}
/** A mouse action aimed by coordinate (not by target): only valid on the screen the model last saw. */
export declare function usesScreenCoordinates(input: ActionInput): boolean;
/** How the foreground changed in a way that invalidates planned coordinates, or undefined. */
export declare function screenChange(before: WindowInfo | undefined, after: WindowInfo | undefined): string | undefined;
/** Observation budget for element lists: every row stays short, and the list stops at a size the model can afford. */
export declare const OBSERVATION_MAX_CHARS = 12000;
export declare function capObservation(text: string, maxChars?: number, maxLine?: number): string;
export declare function createTools(host: ToolHost): ToolDefinition[];
export {};
