/**
 * Screenshot retention inside a conversation.
 *
 * DeepSeek Harness resends every image still in the history with each model
 * request (up to its per-request budget), so a long computer-use task pays for
 * dozens of stale screenshots on every step, and none of their files can ever
 * be deleted. The Host's own image offload (`@deepseek-ai/dsh-compaction-image-offload`)
 * only kicks in once a request is rejected as over budget.
 *
 * Before each step this plugin records the same durable `image/offload`
 * decision for its own screenshots older than the newest `keep`: the model
 * then sees a one-line placeholder in their place, provider caching restarts
 * only at that (recent) point, and the screenshot files are no longer read
 * for requests, so `ScreenshotCache` may delete them. User images and images
 * from other tools are never touched.
 */
/** The attachment name every screenshot of this plugin carries. */
export declare const SCREENSHOT_NAME = "screenshot.jpg";
interface BlockLike {
    type?: unknown;
    offloaded?: unknown;
    attachment?: {
        attachmentId?: unknown;
        name?: unknown;
    };
}
interface EventLike {
    type?: unknown;
    data?: unknown;
}
/** The parts of a Host Session this module uses (all optional: older hosts lack some). */
export interface RetentionSession {
    surface?: {
        nodes?: Iterable<number>;
    };
    eventAt?(seq: number): EventLike;
    deriveEventMessage?(event: EventLike): {
        content?: readonly BlockLike[];
    };
    append?(type: string, data: unknown): unknown;
}
export interface OffloadTarget {
    seq: number;
    imageIndexes: number[];
}
/**
 * The image/offload targets that leave only the newest `keep` of this plugin's
 * retained screenshots. Image indexes count every top-level image block of the
 * message, offloaded ones included, exactly as the Host's projection does.
 */
export declare function planOffload(session: RetentionSession, keep: number): {
    targets: OffloadTarget[];
    attachmentIds: string[];
};
/**
 * Offload this plugin's screenshots older than the newest `keep` in `session`.
 * Returns the attachment ids offloaded (empty when nothing changed). Never throws.
 */
export declare function offloadOldScreenshots(session: RetentionSession | undefined, keep: number, log?: (message: string) => void): string[];
export {};
