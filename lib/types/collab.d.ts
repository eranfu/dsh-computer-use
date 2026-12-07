/**
 * Collaboration on the screen itself:
 * - sketch: the user circles things on an ink layer and adds a note; the agent
 *   gets a screenshot with the strokes painted in, each stroke's box in that
 *   screenshot's coordinates, and the text inside it.
 * - show_user: the agent circles something for the user with a short note and,
 *   if the step is the user's (a password, a choice, a CAPTCHA), waits for them.
 */
/** What the helper sends when the user presses 发送 on the ink layer. */
export interface Sketch {
    note: string;
    /** Each stroke as flat [x, y, x, y, ...] physical screen pixels. */
    strokes: number[][];
    /** Indices of strokes drawn with the no-go pen: areas the agent must not touch this turn. */
    noGo?: number[];
}
export interface SketchCircle {
    /** [x1, y1, x2, y2] in the attached screenshot's pixels. */
    box: [number, number, number, number];
    /** A single tap rather than a drawn shape. */
    dot: boolean;
    /** Not on the display the screenshot shows. */
    offscreen: boolean;
    /** Text read inside the box (UIA-free: Windows OCR), when any. */
    text: string;
}
export declare function parseSketch(data: Record<string, unknown> | undefined): Sketch | undefined;
/** Physical bounding box of one flat stroke. */
export declare function strokeBounds(flat: readonly number[]): {
    x: number;
    y: number;
    width: number;
    height: number;
};
/** The card's one-line summary of what the user sent. */
export declare function sketchStep(sketch: Sketch): string;
/** The steering message the agent reads (an image block follows it when the model has vision). */
export declare function sketchMessage(sketch: Sketch, circles: readonly SketchCircle[], vision: boolean, size?: {
    width: number;
    height: number;
}): string;
/** What building the steering message needs from the plugin. */
export interface SketchHost {
    sketchView(strokes: readonly (readonly number[])[], noGo?: readonly number[]): Promise<{
        shot: {
            data: Uint8Array;
            width: number;
            height: number;
        };
        circles: SketchCircle[];
    }>;
    /** Store the image; returns the attachment ref for an image block. */
    saveImage(shot: {
        data: Uint8Array;
        width: number;
        height: number;
    }): Promise<unknown>;
    log(message: string): void;
}
/**
 * The content blocks of the user message a sketch becomes: the text (always,
 * even if the screenshot fails, so the note is never lost) and, for vision
 * models, the screenshot with the marks painted in.
 */
export declare function sketchContent(host: SketchHost, sketch: Sketch, vision: boolean): Promise<unknown[]>;
/**
 * An area the user marked off-limits for the rest of the turn, in physical px.
 * With `hwnd` it belongs to that window and follows it when the window moves.
 */
export interface NoGoZone {
    x: number;
    y: number;
    width: number;
    height: number;
    hwnd?: number;
    /** Offset of the zone from the window's top-left when it was drawn. */
    dx?: number;
    dy?: number;
}
/** Physical rectangles of the strokes drawn with the no-go pen (a tap or thin line still covers an area). */
export declare function noGoRects(sketch: {
    strokes: readonly (readonly number[])[];
    noGo?: readonly number[] | undefined;
}): NoGoZone[];
export declare function insideZone(point: {
    x: number;
    y: number;
}, zone: {
    x: number;
    y: number;
    width: number;
    height: number;
}): boolean;
interface OcrBox {
    x: number;
    y: number;
    width: number;
    height: number;
    text: string;
}
export interface OcrLine extends OcrBox {
    words?: OcrBox[];
}
/**
 * The text one OCR pass over a larger area found inside `rect`: whole lines
 * whose box lies in it, and of the lines crossing its edge only the words
 * whose centre is inside.
 */
export declare function ocrTextIn(lines: readonly OcrLine[], rect: {
    x: number;
    y: number;
    width: number;
    height: number;
}): string;
/** The steering message after the user demonstrated a step (an image block follows it when the model has vision). */
export declare function demoMessage(actions: readonly string[], vision: boolean, size?: {
    width: number;
    height: number;
}): string;
/** What the agent reads after the user answered a show_user choice. */
export declare function pickResult(answer: {
    index: number;
    note: string;
}, labels: readonly string[], choices: readonly string[], ms: number): string;
export {};
