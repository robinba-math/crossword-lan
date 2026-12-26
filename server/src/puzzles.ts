import fs from "node:fs";
import path from "node:path";
import { type ParsedPuzzle, type PuzzleSource, parsePuzzleFile } from "@crossword-lan/shared";

export interface CatalogPuzzleItem {
  filename: string;
  id: string;
  title: string;
  author?: string;
  date?: string;
  width: number;
  height: number;
  source: PuzzleSource;
}

const SUPPORTED_EXTS = new Set([".json", ".ipuz", ".puz"]);

export class PuzzleLibrary {
  constructor(public readonly puzzlesDir: string) {}

  listPuzzles(): CatalogPuzzleItem[] {
    if (!fs.existsSync(this.puzzlesDir)) return [];

    const files = fs
      .readdirSync(this.puzzlesDir)
      .filter((f) => SUPPORTED_EXTS.has(path.extname(f).toLowerCase()))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const items: CatalogPuzzleItem[] = [];
    for (const filename of files) {
      try {
        const parsed = this.loadByFilename(filename);
        items.push({
          filename,
          id: parsed.meta.id,
          title: parsed.meta.title,
          ...(parsed.meta.author ? { author: parsed.meta.author } : {}),
          ...(parsed.meta.date ? { date: parsed.meta.date } : {}),
          width: parsed.meta.width,
          height: parsed.meta.height,
          source: parsed.meta.source,
        });
      } catch (err) {
        console.warn(`[puzzles] Skipping unreadable file "${filename}":`, (err as Error).message);
      }
    }
    return items;
  }

  loadByFilename(filename: string): ParsedPuzzle {
    // Prevent path traversal
    const safeName = path.basename(filename);
    const fullPath = path.join(this.puzzlesDir, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Puzzle file not found: ${safeName}`);
    }
    const bytes = fs.readFileSync(fullPath);
    return parsePuzzleFile(bytes, safeName);
  }

  loadDefault(): ParsedPuzzle {
    const items = this.listPuzzles();
    if (items.length > 0) {
      return this.loadByFilename(items[0]!.filename);
    }
    throw new Error(
      `No puzzles found in ${this.puzzlesDir}. Drop a .puz, .ipuz, or NYT .json file there.`
    );
  }
}
