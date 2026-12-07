/**
 * This plugin's own accent colour (settings page, composer pill).
 *
 * One choice — black by default, terracotta orange or blue — is kept in the
 * browser under a key only this plugin reads, and painted as two CSS
 * variables on `<body>` that only this plugin's styles use
 * (`var(--dshcu-accent)` / `var(--dshcu-accent-ink)`). Changing it here does
 * not recolour the other copylee plugins, and theirs does not recolour this one.
 */
import * as React from 'react';
export type Accent = 'orange' | 'blue' | 'black';
export declare const ACCENTS: Record<Accent, {
    name: string;
    accent: string;
    ink: string;
}>;
export declare const ACCENT_IDS: Accent[];
export declare const DEFAULT_ACCENT: Accent;
/** Use these in styles; the fallbacks cover the moment before the first paint. */
export declare const ACCENT: string;
export declare const ACCENT_INK: string;
export declare const ACCENT_KEY = "copylee.dsh.computer-use.accent";
export declare function isAccent(value: unknown): value is Accent;
/** The choice made in this browser, or null while none has been made. */
export declare function storedAccent(): Accent | null;
export declare function readAccent(): Accent;
/** Choose this plugin's accent. */
export declare function writeAccent(accent: Accent): void;
/** Paint the current accent and keep it current. Returns the undo for plugin disposal. */
export declare function installAccent(): () => void;
export declare function useAccent(): [Accent, (accent: Accent) => void];
/** A row of round swatches: one of them is always chosen. */
export declare function AccentPicker({ label, hint, names }: {
    label?: string;
    hint?: string;
    /** Colour names in the page's language; the built-in ones are Chinese. */
    names?: Partial<Record<Accent, string>>;
}): React.ReactElement;
