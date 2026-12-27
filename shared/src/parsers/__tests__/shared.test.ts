import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  buildClueIndex,
  computeBackspaceAction,
  createEmptyCell,
  getAdjacentClue,
  getNextCellAfterType,
  parseIpuz,
  parseNytJson,
  parsePuzzleFile,
  parsePuz,
  stepGridArrow,
} from "../../index.js";

const PUZZLES_DIR = path.resolve(import.meta.dirname, "../../../../puzzles");

function buildTestPuzBuffer(): Uint8Array {
  // 3x3 simple grid:
  // C A T
  // A . O
  // R E P (with cell 0 rebus "CH" and cell 2 circled)
  const width = 3;
  const height = 3;
  const solution = "CATA.OREP";
  const state = "C---.----";
  const strings = [
    "Mini Test",
    "Tester",
    "(c) 2026",
    "Feline",
    "Representative",
    "Sedan",
    "Spinning toy",
    "Sample note here",
  ];
  const strBytes = Buffer.from(strings.join("\0") + "\0", "latin1");

  // Extra sections: GEXT (circle on cell 2) + GRBS (rebus 1 on cell 0) + RTBL (" 0:CH;")
  const gextData = Uint8Array.from([0, 0, 0x80, 0, 0, 0, 0, 0, 0]);
  const grbsData = Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 0, 0]);
  const rtblData = Buffer.from(" 0:CH;", "latin1");

  function makeSection(name: string, payload: Uint8Array): Buffer {
    const buf = Buffer.alloc(8 + payload.length + 1);
    buf.write(name, 0, 4, "latin1");
    buf.writeUInt16LE(payload.length, 4);
    buf.writeUInt16LE(0, 6); // checksum ignored by parser
    buf.set(payload, 8);
    buf[8 + payload.length] = 0;
    return buf;
  }

  const header = Buffer.alloc(0x34);
  header.write("ACROSS&DOWN\0", 2, 12, "latin1");
  header[0x2c] = width;
  header[0x2d] = height;
  header.writeUInt16LE(4, 0x2e); // 4 clues
  header.writeUInt16LE(0, 0x32); // unscrambled

  return Buffer.concat([
    header,
    Buffer.from(solution, "latin1"),
    Buffer.from(state, "latin1"),
    strBytes,
    makeSection("GEXT", gextData),
    makeSection("GRBS", grbsData),
    makeSection("RTBL", rtblData),
  ]);
}

function buildSyntheticNytV6Payload() {
  // 5x5 mini layout with black squares at (0,0) and (4,4),
  // circled cell at (0,2), shaded cell at (2,2), formatted <sub> clue, and relatives
  const gridAnswers = [
    null, "S", "T", "A", "R",
    "S",  "P", "O", "R", "E",
    "P",  "A", "N", "E", "S",
    "A",  "R", "E", "N", "T",
    "M",  "E", "S", "A", null,
  ];
  const labels = new Map<number, string>([
    [1, "1"], [2, "2"], [3, "3"], [4, "4"],
    [5, "5"], [10, "6"], [15, "7"], [20, "8"],
  ]);

  const cells = gridAnswers.map((answer, idx) => {
    if (!answer) return {};
    const type = idx === 2 ? 2 : idx === 12 ? 3 : 1;
    const label = labels.get(idx);
    return {
      answer,
      clues: [0],
      type,
      ...(label ? { label } : {}),
    };
  });

  return {
    id: 99001,
    title: "Synthetic V6",
    publicationDate: "2026-01-01",
    constructors: ["Test Author"],
    notes: [{ text: "Bonus note" }],
    body: [
      {
        dimensions: { width: 5, height: 5 },
        cells,
        clues: [
          {
            label: "1",
            direction: "Across",
            cells: [1, 2, 3, 4],
            text: [{ plain: "Night-sky twinkler", formatted: "H<sub>2</sub>O twinkler" }],
            relatives: [1],
          },
          {
            label: "5",
            direction: "Across",
            cells: [5, 6, 7, 8, 9],
            text: [{ plain: "Fern seed" }],
          },
          {
            label: "1",
            direction: "Down",
            cells: [1, 6, 11, 16, 21],
            text: [{ plain: "Extra tire" }],
          },
        ],
      },
    ],
  };
}

describe("NYT puzzle JSON parser", () => {
  it("parses a synthetic NYT v6 JSON payload with circles, shading, formatted clues, relatives, and notes", () => {
    const parsed = parseNytJson(buildSyntheticNytV6Payload());
    assert.equal(parsed.meta.source, "nyt-json");
    assert.equal(parsed.meta.id, "nyt-99001");
    assert.equal(parsed.meta.title, "Synthetic V6");
    assert.equal(parsed.meta.author, "Test Author");
    assert.equal(parsed.meta.date, "2026-01-01");
    assert.equal(parsed.meta.note, "Bonus note");
    assert.equal(parsed.meta.width, 5);
    assert.equal(parsed.meta.height, 5);
    assert.equal(parsed.meta.grid.length, 25);
    assert.equal(parsed.meta.hasSolutions, true);
    assert.equal(parsed.meta.grid[0]?.isBlack, true);
    assert.equal(parsed.meta.grid[2]?.circled, true);
    assert.equal(parsed.meta.grid[12]?.shaded, true);
    assert.ok(
      parsed.meta.clues.across.some((c) => c.text.includes("<sub>"))
    );
    assert.ok(
      parsed.meta.clues.across.some((c) => (c.relatedClues?.length ?? 0) > 0)
    );
    for (const clue of [...parsed.meta.clues.across, ...parsed.meta.clues.down]) {
      assert.ok(clue.cells.length > 0);
      for (const cellIdx of clue.cells) {
        assert.equal(parsed.meta.grid[cellIdx]?.isBlack, false);
      }
    }
  });

  it("parses local nyt-1.json, nyt-2.json, and nyt-3.json when present", () => {
    const files = ["nyt-1.json", "nyt-2.json", "nyt-3.json"];
    if (!files.every((f) => fs.existsSync(path.join(PUZZLES_DIR, f)))) {
      return;
    }
    const seenIds = new Set<string>();

    for (const file of files) {
      const fullPath = path.join(PUZZLES_DIR, file);
      const bytes = fs.readFileSync(fullPath);
      const parsed = parsePuzzleFile(bytes, file);

      assert.equal(parsed.meta.source, "nyt-json");
      assert.ok(!seenIds.has(parsed.meta.id), `Duplicate ID for ${file}: ${parsed.meta.id}`);
      seenIds.add(parsed.meta.id);
      assert.equal(parsed.meta.grid.length, parsed.meta.width * parsed.meta.height);
      assert.ok(parsed.meta.hasSolutions);
      assert.ok(parsed.meta.clues.across.length > 0);
      assert.ok(parsed.meta.clues.down.length > 0);

      // Verify every clue points to valid non-black cells
      for (const clue of [...parsed.meta.clues.across, ...parsed.meta.clues.down]) {
        assert.ok(clue.cells.length > 0);
        for (const cellIdx of clue.cells) {
          assert.equal(parsed.meta.grid[cellIdx]?.isBlack, false);
        }
      }
    }

    // Specific checks on nyt-2 (11x10, circles, formatted clue, relatives)
    const nyt2 = parseNytJson(
      JSON.parse(fs.readFileSync(path.join(PUZZLES_DIR, "nyt-2.json"), "utf8"))
    );
    assert.equal(nyt2.meta.width, 11);
    assert.equal(nyt2.meta.height, 10);
    assert.equal(nyt2.meta.title, "Earn Your Stripes");
    const circledCount = nyt2.meta.grid.filter((c) => c.circled).length;
    assert.equal(circledCount, 5);
    assert.ok(
      [...nyt2.meta.clues.across, ...nyt2.meta.clues.down].some((c) =>
        c.text.includes("<sub>")
      )
    );
    assert.ok(
      [...nyt2.meta.clues.across, ...nyt2.meta.clues.down].some(
        (c) => (c.relatedClues?.length ?? 0) > 0
      )
    );

    // Specific checks on nyt-3 (21x21 Sunday)
    const nyt3 = parseNytJson(
      JSON.parse(fs.readFileSync(path.join(PUZZLES_DIR, "nyt-3.json"), "utf8"))
    );
    assert.equal(nyt3.meta.width, 21);
    assert.equal(nyt3.meta.height, 21);
    assert.equal(nyt3.meta.title, "Holiday Bonus");
    assert.equal(nyt3.meta.grid.length, 441);
  });
});

describe("puz and ipuz parsers", () => {
  it("parses binary .puz including GEXT circles, GRBS/RTBL rebus, and pre-filled state", () => {
    const buf = buildTestPuzBuffer();
    const parsed = parsePuz(buf);
    assert.equal(parsed.meta.width, 3);
    assert.equal(parsed.meta.height, 3);
    assert.equal(parsed.meta.title, "Mini Test");
    assert.equal(parsed.meta.author, "Tester");
    assert.equal(parsed.meta.note, "Sample note here");
    assert.equal(parsed.meta.grid[4]?.isBlack, true);
    assert.equal(parsed.meta.grid[2]?.circled, true);
    assert.equal(parsed.solutions?.[0], "CH"); // rebus override!
    assert.equal(parsed.initialCells?.[0]?.value, "C");
    assert.equal(parsed.meta.clues.across.length, 2);
    assert.equal(parsed.meta.clues.down.length, 2);
  });

  it("parses .ipuz JSON with bars, circles, shading, and rebus", () => {
    const ipuzDoc = {
      version: "http://ipuz.org/v2",
      kind: ["http://ipuz.org/crossword#1"],
      title: "Sample iPuz",
      dimensions: { width: 3, height: 3 },
      puzzle: [
        [{ cell: 1, style: { shapebg: "circle" } }, 0, { cell: 2, style: { color: "dddddd" } }],
        [0, "#", 0],
        [3, 0, 0],
      ],
      solution: [
        ["SUN", "A", "T"],
        ["A", "#", "O"],
        ["R", "E", "P"],
      ],
      clues: {
        Across: [
          [1, "Daytime star + AT"],
          [3, "Gym unit"],
        ],
        Down: [
          [1, "Vehicle"],
          [2, "Summit"],
        ],
      },
    };
    const parsed = parseIpuz(ipuzDoc);
    assert.equal(parsed.meta.source, "ipuz");
    assert.equal(parsed.meta.grid[0]?.circled, true);
    assert.equal(parsed.meta.grid[2]?.shaded, true);
    assert.equal(parsed.solutions?.[0], "SUN");
    assert.equal(parsed.meta.clues.across[0]?.cells.length, 3);
  });
});

describe("Crossword navigation helpers", () => {
  it("skips filled squares when typing, steps back cleanly on backspace, and jumps black cells on arrows", () => {
    const samplePath = path.join(PUZZLES_DIR, "sample-mini.ipuz");
    const sample = parseIpuz(JSON.parse(fs.readFileSync(samplePath, "utf8")));
    const meta = sample.meta;
    const idx = buildClueIndex(meta);
    const cells = meta.grid.map(() => createEmptyCell());
    const firstClue = meta.clues.across[0]!;

    // Pre-fill second cell of 1-Across (simulating teammate crossing letter)
    cells[firstClue.cells[0]!]!.value = "N";
    cells[firstClue.cells[1]!]!.value = "I";

    // Typing on an empty cell 0 should skip cell 1 (already filled) and land on cell 2!
    const next = getNextCellAfterType(meta, idx, cells, firstClue.cells[0]!, "across", true);
    assert.equal(next.cellIndex, firstClue.cells[2]);

    // Overwriting an already-filled cell 0 should advance sequentially to cell 1!
    const overwriteNext = getNextCellAfterType(meta, idx, cells, firstClue.cells[0]!, "across", false);
    assert.equal(overwriteNext.cellIndex, firstClue.cells[1]);

    // Backspace on empty cell 2 should step back to cell 1 and clear cell 1
    const bs = computeBackspaceAction(idx, cells, firstClue.cells[2]!, "across");
    assert.equal(bs.nextCell, firstClue.cells[1]);
    assert.equal(bs.clearCell, firstClue.cells[1]);

    // Backspace on filled cell 1 should clear cell 1 and stay
    const bsFilled = computeBackspaceAction(idx, cells, firstClue.cells[1]!, "across");
    assert.equal(bsFilled.nextCell, firstClue.cells[1]);
    assert.equal(bsFilled.clearCell, firstClue.cells[1]);

    // Adjacent clue skips filled clues when unfilled clues exist
    const secondClue = meta.clues.across[1]!;
    for (const c of secondClue.cells) cells[c]!.value = "X";
    const skippedClue = getAdjacentClue(meta, idx, cells, firstClue.cells[0]!, "across", 1, true);
    assert.ok(skippedClue);
    assert.notEqual(skippedClue.clue.number, firstClue.number);
    assert.notEqual(skippedClue.clue.number, secondClue.number);

    // When ALL clues are filled, skipFilledClues falls back to immediate next clue (not startIdx)
    for (const c of cells) c.value = "A";
    const allFilledNext = getAdjacentClue(meta, idx, cells, firstClue.cells[0]!, "across", 1, true);
    assert.ok(allFilledNext);
    assert.equal(allFilledNext.clue.number, secondClue.number);
    assert.equal(allFilledNext.direction, "across");

    // Arrow key flips perpendicular first, then steps
    const arrowDown = stepGridArrow(meta, idx, firstClue.cells[0]!, "across", "ArrowDown");
    assert.equal(arrowDown.cellIndex, firstClue.cells[0]);
    assert.equal(arrowDown.direction, "down");

    // --- Auto-jump to next unfilled clue upon completing a clue ---
    const freshCells = meta.grid.map(() => createEmptyCell());
    const c1 = meta.clues.across[0]!;
    const c2 = meta.clues.across[1]!;
    const c3 = meta.clues.across[2]!;

    // Case 1: filling a cell when an earlier cell in the same clue is still empty wraps inside the clue first
    freshCells[c1.cells[1]!]!.value = "T";
    freshCells[c1.cells[2]!]!.value = "A";
    freshCells[c1.cells[3]!]!.value = "R";
    const wrapInClue = getNextCellAfterType(meta, idx, freshCells, c1.cells[3]!, "across", true);
    assert.equal(wrapInClue.cellIndex, c1.cells[0]);
    assert.equal(wrapInClue.direction, "across");
    assert.equal(Boolean(wrapInClue.jumpedClue), false);

    // Case 2: completing the final empty cell (even mid-word with crossings after it) skips filled c2 and jumps to c3
    freshCells[c1.cells[0]!]!.value = "S";
    for (const c of c2.cells) freshCells[c]!.value = "Z";
    const jumped = getNextCellAfterType(meta, idx, freshCells, c1.cells[0]!, "across", true);
    assert.equal(jumped.jumpedClue, true);
    assert.equal(jumped.direction, c3.direction);
    assert.equal(jumped.clue?.number, c3.number);
    assert.equal(jumped.cellIndex, c3.cells[0]);

    // Case 3: overwriting a filled cell mid-word still advances sequentially without jumping away
    const midOverwrite = getNextCellAfterType(meta, idx, freshCells, c1.cells[1]!, "across", false);
    assert.equal(midOverwrite.cellIndex, c1.cells[2]);
    assert.equal(Boolean(midOverwrite.jumpedClue), false);

    // Case 4: completing a clue when the entire grid is full stays on currentCell
    for (const c of freshCells) c.value = "A";
    const stayPut = getNextCellAfterType(meta, idx, freshCells, c1.cells[3]!, "across", true);
    assert.equal(stayPut.cellIndex, c1.cells[3]);
    assert.equal(Boolean(stayPut.jumpedClue), false);
  });
});
