import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isNytCrosswordUrl, resolveNytPuzzleApiUrls } from "./nytUrl.ts";

describe("NYT URL resolver", () => {
  it("resolves daily, mini, bonus, special, and numeric URLs", () => {
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/daily/2026/12/25"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/daily/2026-12-25.json"]
    );
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/daily/2026/1/5"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/daily/2026-01-05.json"]
    );
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/daily"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/daily.json"]
    );
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/mini/2026/12/25"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/mini/2026-12-25.json"]
    );
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/midi"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/midi.json"]
    );
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/midi/2026/12/26"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/midi/2026-12-26.json"]
    );
    assert.deepEqual(
      resolveNytPuzzleApiUrls("https://www.nytimes.com/crosswords/game/bonus/2026/12"),
      ["https://www.nytimes.com/svc/crosswords/v6/puzzle/bonus/2026-12.json"]
    );
    assert.equal(isNytCrosswordUrl("https://www.nytimes.com/crosswords/game/daily"), true);
    assert.equal(isNytCrosswordUrl("https://www.nytimes.com/crosswords/game/midi"), true);
    assert.equal(isNytCrosswordUrl("https://www.nytimes.com/games/wordle"), false);
  });
});
