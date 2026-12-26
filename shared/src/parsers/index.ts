import type { ParsedPuzzle } from "../protocol.js";
import { isIpuzObject, parseIpuz } from "./ipuz.js";
import { isNytJsonObject, parseNytJson } from "./nyt.js";
import { isPuzBuffer, parsePuz } from "./puz.js";

export { parseIpuz, isIpuzObject } from "./ipuz.js";
export { parseNytJson, isNytJsonObject } from "./nyt.js";
export { parsePuz, isPuzBuffer } from "./puz.js";
export { buildPuzzleFromSpec, numberGrid } from "./helpers.js";

/**
 * Auto-detect and parse `.puz` binary, `.ipuz` JSON, or NYT v6 JSON uploads.
 */
export function parsePuzzleFile(
  bytes: Uint8Array,
  filename = "puzzle"
): ParsedPuzzle {
  const baseTitle = filename.replace(/\.(puz|ipuz|json)$/i, "").trim() || "Imported Puzzle";

  if (isPuzBuffer(bytes)) {
    return parsePuz(bytes, baseTitle);
  }

  // Otherwise try UTF-8 JSON (.ipuz or NYT JSON)
  const text = new TextDecoder("utf-8").decode(bytes).trim();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(
      `Unsupported puzzle file "${filename}". Please upload a valid .puz, .ipuz, or NYT JSON file.`
    );
  }

  if (isNytJsonObject(json)) {
    return parseNytJson(json, baseTitle, "nyt-json");
  }
  if (isIpuzObject(json)) {
    return parseIpuz(json, baseTitle);
  }

  throw new Error(
    `Unrecognized JSON format in "${filename}". Expected .ipuz or NYT v6 puzzle JSON.`
  );
}
