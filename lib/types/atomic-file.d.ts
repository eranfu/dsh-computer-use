/**
 * Write `file` through a temp file and a rename. On Windows the rename fails
 * while another process (a second DSH, an antivirus scan) has the target open,
 * so it is retried briefly; the temp file never outlives the call.
 */
export declare function writeFileAtomic(file: string, data: string): Promise<void>;
/** Remove `<file>.<pid>.tmp` leftovers older than a minute (from writes that died midway). */
export declare function sweepTempFiles(file: string): Promise<void>;
