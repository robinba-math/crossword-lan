import {
  type CellState,
  type CellStatus,
  type Clue,
  type GridCellMeta,
  type ParsedPuzzle,
  normalizeCellValue,
  numberGrid,
} from "@crossword-lan/shared";

export interface DomCellSnapshot {
  index: number;
  isBlack: boolean;
  value: string;
  pencil: boolean;
  status: CellStatus;
  number?: number;
  circled?: boolean;
  shaded?: boolean;
  groupEl: SVGGElement;
  rectEl: SVGRectElement | null;
}

/** Locate the NYT SVG cells container (`g[data-group="cells"]`). */
export function findCellsGroup(): SVGGElement | null {
  return (
    document.querySelector<SVGGElement>('svg g[data-group="cells"]') ??
    document.querySelector<SVGGElement>('[data-group="cells"]')
  );
}

function parseCellGroup(g: SVGGElement, index: number): DomCellSnapshot {
  const rectEl = g.querySelector<SVGRectElement>("rect");
  const rectClass = rectEl?.getAttribute("class") ?? "";
  const gClass = g.getAttribute("class") ?? "";
  const combinedClass = `${rectClass} ${gClass}`.toLowerCase();
  const rectFill = (rectEl?.getAttribute("fill") ?? "").toLowerCase();

  const isBlack =
    combinedClass.includes("block") ||
    combinedClass.includes("black") ||
    rectFill === "black" ||
    rectFill === "#000" ||
    rectFill === "#000000" ||
    rectFill === "rgb(0, 0, 0)";

  const texts = Array.from(g.querySelectorAll("text"));
  let number: number | undefined;
  let value = "";
  let pencil = combinedClass.includes("pencil") || combinedClass.includes("guess");

  for (const t of texts) {
    const tClass = (t.getAttribute("class") ?? "").toLowerCase();
    const anchor = (t.getAttribute("text-anchor") ?? "").toLowerCase();
    const content = (t.textContent ?? "").trim();
    if (!content) continue;

    if (
      anchor === "start" ||
      tClass.includes("label") ||
      tClass.includes("number")
    ) {
      const n = Number.parseInt(content, 10);
      if (!Number.isNaN(n)) number = n;
    } else if (
      anchor === "middle" ||
      tClass.includes("guess") ||
      tClass.includes("letter")
    ) {
      value = normalizeCellValue(content);
      if (tClass.includes("pencil")) pencil = true;
    } else if (/^\d+$/.test(content) && number === undefined) {
      number = Number.parseInt(content, 10);
    } else if (!value) {
      value = normalizeCellValue(content);
    }
  }

  let status: CellStatus = "none";
  if (combinedClass.includes("revealed")) status = "revealed";
  else if (combinedClass.includes("confirmed") || combinedClass.includes("correct"))
    status = "checked-ok";
  else if (combinedClass.includes("incorrect") || combinedClass.includes("wrong"))
    status = "checked-wrong";

  const circled = Boolean(
    g.querySelector("circle") ||
      g.querySelector('path[d*="a" i]')
  );
  const shaded =
    !isBlack &&
    (combinedClass.includes("shaded") ||
      rectFill.includes("dcdcdc") ||
      rectFill.includes("d3d3d3") ||
      rectFill.includes("e6e6e6"));

  return {
    index,
    isBlack,
    value: isBlack ? "" : value,
    pencil: isBlack ? false : pencil,
    status: isBlack ? "none" : status,
    ...(number !== undefined ? { number } : {}),
    ...(circled ? { circled: true } : {}),
    ...(shaded ? { shaded: true } : {}),
    groupEl: g,
    rectEl,
  };
}

/** Read all cells currently rendered in the live NYT SVG grid. */
export function readDomCells(): DomCellSnapshot[] {
  const container = findCellsGroup();
  if (!container) return [];
  const groups = Array.from(container.children).filter(
    (el): el is SVGGElement => el.tagName.toLowerCase() === "g"
  );
  return groups.map((g, i) => parseCellGroup(g, i));
}

/** Extract current pre-filled cell state array from the live NYT DOM. */
export function readDomInitialCells(expectedLength: number): Array<Partial<CellState> | null> | undefined {
  const domCells = readDomCells();
  if (domCells.length !== expectedLength) return undefined;
  let anyFilled = false;
  const out = domCells.map((c) => {
    if (c.isBlack || (!c.value && c.status === "none")) return null;
    anyFilled = true;
    return { value: c.value, pencil: c.pencil, status: c.status };
  });
  return anyFilled ? out : undefined;
}

/**
 * Fallback Tier-3 DOM scraper when NYT JSON isn't available (e.g. unusual special puzzle routes).
 */
export function scrapePuzzleFromDom(): ParsedPuzzle | null {
  const domCells = readDomCells();
  if (domCells.length < 9) return null;

  // Infer width & height from unique SVG rect x / y coordinates
  const xs = new Set<string>();
  const ys = new Set<string>();
  for (const c of domCells) {
    const x = c.rectEl?.getAttribute("x");
    const y = c.rectEl?.getAttribute("y");
    if (x) xs.add(Number.parseFloat(x).toFixed(1));
    if (y) ys.add(Number.parseFloat(y).toFixed(1));
  }

  let width = xs.size;
  let height = ys.size;
  if (width * height !== domCells.length) {
    const sq = Math.round(Math.sqrt(domCells.length));
    if (sq * sq === domCells.length) {
      width = sq;
      height = sq;
    } else {
      return null;
    }
  }

  const grid: GridCellMeta[] = domCells.map((c) => ({
    isBlack: c.isBlack,
    ...(c.number !== undefined ? { number: c.number } : {}),
    ...(c.circled ? { circled: true } : {}),
    ...(c.shaded ? { shaded: true } : {}),
  }));

  const { acrossStarts, downStarts } = numberGrid(width, height, grid);

  // Scrape rendered Across & Down clue lists
  const clueMap = { across: new Map<number, string>(), down: new Map<number, string>() };
  const listSections = Array.from(
    document.querySelectorAll('[class*="ClueList"], section[aria-label], div[class*="clue-list"]')
  );

  for (const section of listSections) {
    const heading = (
      section.querySelector("h2, h3, [class*='title']")?.textContent ??
      section.getAttribute("aria-label") ??
      ""
    ).toLowerCase();
    const dir = heading.includes("down")
      ? "down"
      : heading.includes("across")
        ? "across"
        : null;
    if (!dir) continue;

    const items = Array.from(section.querySelectorAll("li"));
    for (const li of items) {
      const spans = Array.from(li.querySelectorAll("span"));
      let num: number | null = null;
      let text = "";
      if (spans.length >= 2) {
        num = Number.parseInt((spans[0]!.textContent ?? "").trim(), 10);
        text = (spans[1]!.textContent ?? "").trim();
      } else {
        const raw = (li.textContent ?? "").trim();
        const m = raw.match(/^(\d+)\s+(.+)$/);
        if (m) {
          num = Number.parseInt(m[1]!, 10);
          text = m[2]!.trim();
        }
      }
      if (num !== null && !Number.isNaN(num) && text) {
        clueMap[dir].set(num, text);
      }
    }
  }

  const across: Clue[] = acrossStarts.map((s) => ({
    number: s.number,
    direction: "across",
    text: clueMap.across.get(s.number) ?? `Clue ${s.number} Across`,
    cells: s.cells,
  }));
  const down: Clue[] = downStarts.map((s) => ({
    number: s.number,
    direction: "down",
    text: clueMap.down.get(s.number) ?? `Clue ${s.number} Down`,
    cells: s.cells,
  }));

  const titleEl = document.querySelector(
    '[class*="PuzzleHeader"] h1, [class*="pz-game-title"], h1'
  );
  const title = (titleEl?.textContent ?? "").trim() || `NYT ${width}×${height}`;
  const initialCells = readDomInitialCells(domCells.length);

  return {
    meta: {
      id: `nyt-dom-${width}x${height}-${Date.now().toString(36)}`,
      title,
      width,
      height,
      source: "nyt-bridge",
      hasSolutions: false,
      grid,
      clues: { across, down },
    },
    ...(initialCells ? { initialCells } : {}),
  };
}

// --- Coalesced, serialized write-back queue (Server -> NYT DOM) ---

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findPencilButton(): HTMLButtonElement | null {
  return (
    document.querySelector<HTMLButtonElement>('button[aria-label*="Pencil" i]') ??
    document.querySelector<HTMLButtonElement>('button[class*="pencil" i]')
  );
}

function isNytPencilActive(btn: HTMLButtonElement | null): boolean {
  if (!btn) return false;
  if (btn.getAttribute("aria-pressed") === "true") return true;
  const cls = (btn.getAttribute("class") ?? "").toLowerCase();
  return cls.includes("active") || cls.includes("selected") || cls.includes("checked");
}

function findRebusButton(): HTMLButtonElement | null {
  return (
    document.querySelector<HTMLButtonElement>('button[aria-label*="Rebus" i]') ??
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => (b.textContent ?? "").trim().toLowerCase() === "rebus"
    ) ??
    null
  );
}

function setReactInputValue(input: HTMLInputElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value"
  )?.set;
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function dispatchKey(target: EventTarget, key: string, code?: string): void {
  const init: KeyboardEventInit = {
    key,
    code: code ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key),
    bubbles: true,
    cancelable: true,
  };
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

export class NytWriteQueue {
  private dirty = new Map<number, { value: string; pencil: boolean }>();
  private echoSuppression = new Map<
    number,
    { value: string; pencil: boolean; expiresAt: number }
  >();
  private draining = false;

  public enqueue(cellIndex: number, value: string, pencil: boolean): void {
    this.dirty.set(cellIndex, { value: normalizeCellValue(value), pencil });
    if (!this.draining) {
      void this.drain();
    }
  }

  public clear(): void {
    this.dirty.clear();
  }

  public isSuppressedEcho(cellIndex: number, value: string, pencil: boolean): boolean {
    const entry = this.echoSuppression.get(cellIndex);
    if (!entry) return false;
    if (Date.now() > entry.expiresAt) {
      this.echoSuppression.delete(cellIndex);
      return false;
    }
    return entry.value === value && entry.pencil === pencil;
  }

  private async drain(): Promise<void> {
    this.draining = true;
    try {
      while (this.dirty.size > 0) {
        const nextEntry = this.dirty.entries().next().value;
        if (!nextEntry) break;
        const [cellIndex, desired] = nextEntry;
        this.dirty.delete(cellIndex);

        await this.applySingleCell(cellIndex, desired.value, desired.pencil);
        await sleep(35);
      }
    } finally {
      this.draining = false;
    }
  }

  private async applySingleCell(
    cellIndex: number,
    value: string,
    pencil: boolean
  ): Promise<void> {
    const domCells = readDomCells();
    const target = domCells[cellIndex];
    if (!target || target.isBlack) return;

    // Skip if NYT DOM already matches desired state
    if (target.value === value && (!value || target.pencil === pencil)) {
      return;
    }

    // Record echo suppression keyed by (cellIndex, value, pencil)
    this.echoSuppression.set(cellIndex, {
      value,
      pencil: value ? pencil : false,
      expiresAt: Date.now() + 1800,
    });

    // 1. Focus the cell in NYT's SVG grid
    const clickTarget = target.rectEl ?? target.groupEl;
    clickTarget.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    clickTarget.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true }));
    clickTarget.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await sleep(20);

    // 2. Match pencil mode if writing a letter
    if (value) {
      const pencilBtn = findPencilButton();
      if (pencilBtn && isNytPencilActive(pencilBtn) !== pencil) {
        pencilBtn.click();
        await sleep(15);
      }
    }

    // 3. Apply clear, single letter, or React-safe Rebus input
    if (!value) {
      dispatchKey(document.activeElement ?? document.body, "Backspace", "Backspace");
      return;
    }

    if (value.length === 1) {
      dispatchKey(document.activeElement ?? document.body, value);
      return;
    }

    // Multi-char rebus
    const rebusBtn = findRebusButton();
    if (rebusBtn) {
      rebusBtn.click();
    } else {
      dispatchKey(document.activeElement ?? document.body, "Escape", "Escape");
    }
    await sleep(35);

    const rebusInput = document.querySelector<HTMLInputElement>(
      'input[class*="rebus" i], input[aria-label*="rebus" i], [class*="xwd__board"] input'
    );
    if (rebusInput) {
      setReactInputValue(rebusInput, value);
      await sleep(15);
      dispatchKey(rebusInput, "Enter", "Enter");
    } else {
      // Fallback: type first letter if rebus input wasn't found
      dispatchKey(document.activeElement ?? document.body, value[0]!);
    }
  }
}
