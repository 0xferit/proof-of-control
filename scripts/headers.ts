import { readFileSync } from "node:fs";

export const HEADERS_FILE = "public/_headers";
const ALL_PATHS_SELECTOR = "/*";
const HEADER_LINE = /^\s+([A-Za-z-]+):\s*(.+)$/;

/** Parses `_headers` rules; refuses any rule but `/*`, because preview applies headers everywhere. */
export function parseHeaders(rules: string): Record<string, string> {
  const headers: Record<string, string> = {};
  let insideAllPathsRule = false;
  for (const line of rules.split("\n")) {
    const match = HEADER_LINE.exec(line);
    if (line === ALL_PATHS_SELECTOR) {
      insideAllPathsRule = true;
    } else if (insideAllPathsRule && match?.[1] && match[2]) {
      headers[match[1]] = match[2].trim();
    } else if (line.trim() !== "") {
      throw new Error(
        `${HEADERS_FILE}: preview applies only the ${ALL_PATHS_SELECTOR} rule, found ${line}`,
      );
    }
  }
  return headers;
}

/** Reads the headers production serves from the project rooted at `root` (a directory URL). */
export function readServedHeaders(root: URL): Record<string, string> {
  return parseHeaders(readFileSync(new URL(HEADERS_FILE, root), "utf8"));
}
