/**
 * Plugin settings shared by the host and the settings page: defaults and the
 * tolerant reader for the Loader entry config. No schemastery here so the
 * browser bundle stays small.
 */
import type { Settings } from './computer.js';
import type { PetCardSize } from './overlay.js';
/** The Loader entry id (settings namespace); see cordis.patch.yml. */
export declare const ENTRY_ID = "copylee-computer-use";
/**
 * The progress card's style. `petStyle` replaced `petSize` when the top bar became the default:
 * the old default ("standard") moves to the bar once; a compact or detailed card someone chose stays.
 * A standard card chosen since then is stored as petStyle "card".
 */
export declare function petStyleOf(style: unknown, legacy: unknown): PetCardSize;
export declare const DEFAULTS: Settings;
/** Unwrap `.volatile()` refs (`{ get() }`) and fall back to defaults for bad values. */
export declare function resolveConfig(raw: unknown): Settings;
