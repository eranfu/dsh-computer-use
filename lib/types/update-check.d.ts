/**
 * Concurrent plugin update check probing both npmjs and npmmirror so users in
 * mainland China and overseas both get fast, reliable latest-version feedback.
 */
export interface UpdateCheckResult {
    current: string;
    latest?: string;
    hasUpdate: boolean;
    source?: 'npmjs' | 'npmmirror';
    error?: string;
}
/** Compare two semver strings (major.minor.patch); returns >0 when `a > b`. */
export declare function compareSemver(a: string, b: string): number;
/** Race npmjs & npmmirror concurrently and return the highest valid version found. */
export declare function checkForUpdate(current: string, fetchImpl?: typeof fetch, timeoutMs?: number): Promise<UpdateCheckResult>;
