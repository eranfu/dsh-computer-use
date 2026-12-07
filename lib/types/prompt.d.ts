/** System-prompt guidance for driving the desktop. No `{{` sequences: the host interpolates them. */
import type { AccessMode } from './access.js';
import type { WorkMode } from './computer.js';
export declare function promptText(mode: AccessMode, options?: {
    hasOfficePlugin?: boolean;
    handOff?: boolean;
    interactive?: boolean;
    workMode?: WorkMode;
    browser?: boolean;
}): string;
