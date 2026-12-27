import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { buildPuzzleFromSpec } from "@crossword-lan/shared";
import { isLoopbackAddress } from "./network.js";
import { PuzzleLibrary } from "./puzzles.js";
import { RoomManager } from "./room.js";

function makeTinyPuzzle() {
  return buildPuzzleFromSpec({
    id: "test-3x3",
    title: "Tiny Test",
    source: "sample",
    rows: ["CAT", "A#O", "REP"],
    acrossClues: { 1: "Feline", 3: "Agent" },
    downClues: { 1: "Sedan", 2: "Spinning toy" },
  });
}

describe("RoomManager", () => {
  it("keeps solutions off snapshots, tracks assists/words, detects almostThere & solved, and persists to disk", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crossword-lan-test-"));
    const stateFile = path.join(tmpDir, "state.json");
    const puzzle = makeTinyPuzzle();

    const room = new RoomManager(puzzle, stateFile);
    const snap0 = room.getSnapshot();
    assert.equal("solutions" in snap0.puzzle, false);
    assert.equal(snap0.solved, false);

    const alex = room.joinPlayer({ name: "Alex", initials: "AL" });
    const sam = room.joinPlayer({ name: "Sam", initials: "SM" });
    assert.notEqual(alex.color, sam.color);

    // Sam focuses 1-Down (cells 0, 3, 6)
    room.setCursor(sam.id, 3, "down");

    // Alex fills 1-Across (C, A, T) — cell 0 crosses Sam's active word -> assist!
    room.setCell(0, "C", false, alex.id);
    room.setCell(1, "A", false, alex.id);
    room.setCell(2, "T", false, alex.id);

    const alexStats = room.getSortedStats().find((s) => s.playerId === alex.id)!;
    assert.equal(alexStats.cellsFilled, 3);
    assert.equal(alexStats.wordsCompleted, 1);
    assert.equal(alexStats.assists, 1);

    // Sam pings 1-Down
    room.createCluePing(sam.id, "down", 1, 0);

    // Fill remaining cells with one wrong letter -> almostThere!
    room.setCell(3, "A", false, sam.id);
    room.setCell(5, "O", false, sam.id);
    room.setCell(6, "R", false, sam.id);
    room.setCell(7, "E", false, sam.id);
    const wrongRes = room.setCell(8, "X", false, sam.id)!;
    assert.equal(wrongRes.solved, false);
    assert.equal(wrongRes.almostThere, true);

    // Erase cell 7 and refill it, then Alex fixes Sam's wrong cell 8 -> solved!
    room.setCell(7, "", false, sam.id);
    room.setCell(7, "E", false, sam.id);
    const winRes = room.setCell(8, "P", false, alex.id)!;
    assert.equal(winRes.solved, true);
    assert.equal(winRes.justSolved, true);
    assert.equal(winRes.almostThere, false);

    const updatedSam = winRes.stats.find((s) => s.playerId === sam.id)!;
    const updatedAlex = winRes.stats.find((s) => s.playerId === alex.id)!;
    assert.equal(updatedSam.erases, 1);
    assert.equal(updatedSam.pingsSent, 1);
    assert.equal(updatedAlex.overwrites, 1);
    assert.equal(updatedAlex.teammateOverwrites, 1);
    assert.equal(updatedAlex.solvedFinalCell, true);
    assert.equal(updatedAlex.finalSquaresOwned, 4);
    assert.equal(updatedSam.finalSquaresOwned, 4);
    // Sam completed 3 words (1D, 2D, 3A): 4*2 + 3*5 - floor(1*0.5) = 23
    // Alex completed 1 word (1A) + 1 assist + 1 fix: 4*2 + 1*5 + 1*4 + 1 = 18
    assert.equal(updatedSam.score, 23);
    assert.equal(updatedAlex.score, 18);
    assert.equal(winRes.stats[0]?.playerId, sam.id);

    // Persist and reload into fresh RoomManager
    room.saveNow();
    const restored = new RoomManager(puzzle, stateFile);
    assert.equal(restored.getSnapshot().solved, true);
    assert.equal(restored.getSnapshot().cells[0]?.value, "C");
    assert.equal(restored.getSnapshot().cells[8]?.value, "P");

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("preserves per-puzzle progress when switching away and back", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "crossword-lan-switch-"));
    const stateFile = path.join(tmpDir, "state.json");
    const puzzleA = makeTinyPuzzle();
    const puzzleB = buildPuzzleFromSpec({
      id: "test-3x3-b",
      title: "Second Tiny",
      source: "sample",
      rows: ["DOG", "O#A", "GEM"],
      acrossClues: { 1: "Pup", 3: "Jewel" },
      downClues: { 1: "Bark", 2: "Opening" },
    });

    const room = new RoomManager(puzzleA, stateFile);
    const alex = room.joinPlayer({ name: "Alex", initials: "AL" });
    room.setCell(0, "C", false, alex.id);
    room.setCell(1, "A", false, alex.id);
    room.tickSecond();

    // Switch to B and make progress
    room.loadPuzzle(puzzleB);
    assert.equal(room.getSnapshot().cells[0]?.value, "");
    room.setCell(0, "D", false, alex.id);

    // Switch back to A — C, A, timer, and stats should all be preserved!
    const snapA = room.loadPuzzle(puzzleA);
    assert.equal(snapA.cells[0]?.value, "C");
    assert.equal(snapA.cells[1]?.value, "A");
    assert.equal(snapA.timerSeconds, 1);
    assert.equal(snapA.stats.find((s) => s.playerId === alex.id)?.cellsFilled, 2);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("loads the puzzles directory cleanly", () => {
    const puzzlesDir = path.resolve(import.meta.dirname, "../../puzzles");
    const lib = new PuzzleLibrary(puzzlesDir);
    const list = lib.listPuzzles();
    assert.ok(list.length >= 1);

    const sampleItem = list.find((p) => p.filename === "sample-mini.ipuz");
    assert.ok(sampleItem);
    assert.equal(sampleItem.width, 5);
    assert.equal(sampleItem.height, 5);
    assert.equal(sampleItem.source, "ipuz");

    const sampleParsed = lib.loadByFilename("sample-mini.ipuz");
    assert.equal(sampleParsed.meta.title, "Sample Mini");

    const defaultPuzzle = lib.loadDefault();
    assert.ok(defaultPuzzle.meta.width > 0);

    const nytFiles = ["nyt-1.json", "nyt-2.json", "nyt-3.json"];
    if (nytFiles.every((f) => fs.existsSync(path.join(puzzlesDir, f)))) {
      assert.ok(list.some((p) => p.width === 15 && p.height === 15));
      assert.ok(list.some((p) => p.width === 11 && p.height === 10));
      assert.ok(list.some((p) => p.width === 21 && p.height === 21));
    }
  });

  it("enforces strict loopback detection for /bridge", () => {
    assert.equal(isLoopbackAddress("127.0.0.1"), true);
    assert.equal(isLoopbackAddress("::1"), true);
    assert.equal(isLoopbackAddress("::ffff:127.0.0.1"), true);
    assert.equal(isLoopbackAddress("192.168.1.42"), false);
    assert.equal(isLoopbackAddress("10.0.0.5"), false);
    assert.equal(isLoopbackAddress(undefined), false);
  });

  it("checks filled squares against solutions, locks correct cells, and clears wrong status on edit", () => {
    const puzzle = makeTinyPuzzle();
    const room = new RoomManager(puzzle, null);
    const alex = room.joinPlayer({ name: "Alex", initials: "AL" });

    // Cell 0 should be "C" (fill correct, in pencil), cell 1 should be "A" (fill wrong "X"), leave cell 2 empty
    room.setCell(0, "C", true, alex.id);
    room.setCell(1, "X", false, alex.id);

    const checkRes = room.checkPuzzle();
    assert.equal(checkRes.checked, true);
    assert.equal(checkRes.correctCount, 1);
    assert.equal(checkRes.wrongCount, 1);

    const snapAfterCheck = room.getSnapshot();
    assert.equal(snapAfterCheck.cells[0]?.status, "checked-ok");
    assert.equal(snapAfterCheck.cells[0]?.pencil, false);
    assert.equal(snapAfterCheck.cells[1]?.status, "checked-wrong");
    assert.equal(snapAfterCheck.cells[2]?.status, "none");

    // Checked-ok cell is locked against player overwrite
    const lockedRes = room.setCell(0, "Z", false, alex.id)!;
    assert.equal(lockedRes.changed, false);
    assert.equal(lockedRes.cell.value, "C");

    // Editing a checked-wrong cell clears its wrong status back to "none"
    const fixRes = room.setCell(1, "A", false, alex.id)!;
    assert.equal(fixRes.changed, true);
    assert.equal(fixRes.cell.value, "A");
    assert.equal(fixRes.cell.status, "none");
  });
});
