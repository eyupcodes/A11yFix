/**
 * Baseline report loading shared by the `scan` and `crawl` commands.
 */

import { readFile } from 'node:fs/promises';

import type { CliIo } from './types.js';

/**
 * Reads and JSON-parses a baseline report before any browser work starts, so a
 * mistyped path or corrupt file fails immediately instead of after a full scan.
 *
 * @param path Baseline report path from `--baseline`.
 * @param io Standard I/O used to report failures.
 * @returns The parsed JSON, or `null` after writing an `INVALID_BASELINE` error.
 */
export async function loadBaselineJson(
  path: string,
  io: CliIo,
): Promise<{ readonly json: unknown } | null> {
  let content: string;
  try {
    content = await readFile(path, 'utf-8');
  } catch {
    io.stderr(
      `Error [INVALID_BASELINE]: Baseline file not found or inaccessible: "${path}".`,
    );
    return null;
  }

  try {
    return { json: JSON.parse(content) as unknown };
  } catch {
    io.stderr(
      `Error [INVALID_BASELINE]: Baseline file is not valid JSON: "${path}".`,
    );
    return null;
  }
}
