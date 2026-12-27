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
  shapeEl: SVGElement | null;
}

export interface BatchSyncResult {
  ok: boolean;
  error?: string;
  totalDiffs: number;
  verifiedCount: number;
  failedCount: number;
  alreadyMatched: number;
  totalCells: number;
}

/** Locate the NYT SVG cells container. */
export function findCellsGroup(): SVGGElement | null {
  return (
    document.querySelector<SVGGElement>('svg g[data-group="cells"]') ??
    document.querySelector<SVGGElement>('[data-group="cells"]') ??
    document.querySelector<SVGGElement>("svg g.cells") ??
    document.querySelector<SVGGElement>('svg g[class*="cells" i]')
  );
}

function parseCellIdAttr(el: Element): number | null {
  const m = el.id.match(/^cell-id-(\d+)$/);
  return m ? Number.parseInt(m[1]!, 10) : null;
}

/**
 * Extract only visible text from an SVG `<text>` element, ignoring nested
 * screen-reader `<text class="xwd__cell--hidden">…</text>` nodes (which otherwise
 * cause `"A"` to be read back as `"AA"`).
 */
function getVisibleSvgText(el: Element): string {
  let out = "";
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE) {
      out += node.nodeValue ?? "";
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const child = node as Element;
      const cls = (child.getAttribute("class") ?? "").toLowerCase();
      if (cls.includes("hidden")) continue;
      out += getVisibleSvgText(child);
    }
  }
  return out.trim();
}

/**
 * Collect individual cell `<g>` elements inside the NYT cells container,
 * avoiding row wrapper `<g>` elements (which caused 1×11 fallback grids and missed writes).
 */
function collectCellGroups(container: SVGGElement): SVGGElement[] {
  // Priority 1: Explicit NYT xwd__cell class
  const xwdCells = Array.from(
    container.querySelectorAll<SVGGElement>('g.xwd__cell, g[class*="xwd__cell" i]')
  );
  if (xwdCells.length >= 9) {
    const allHaveCellId = xwdCells.every((g) => parseCellIdAttr(g) !== null);
    if (allHaveCellId) {
      return xwdCells.sort(
        (a, b) => (parseCellIdAttr(a) ?? 0) - (parseCellIdAttr(b) ?? 0)
      );
    }
    return xwdCells;
  }

  // Priority 2: Explicit numeric data-index attributes
  const indexedCells = Array.from(
    container.querySelectorAll<SVGGElement>("g[data-index]")
  );
  if (indexedCells.length >= 9) {
    return indexedCells.sort((a, b) => {
      const ai = Number.parseInt(a.getAttribute("data-index") ?? "0", 10);
      const bi = Number.parseInt(b.getAttribute("data-index") ?? "0", 10);
      return ai - bi;
    });
  }

  // Priority 3: cell-id-N attributes
  const cellIdEls = Array.from(
    container.querySelectorAll<SVGElement>('[id^="cell-id-"]')
  );
  if (cellIdEls.length >= 9) {
    const parseCellId = (el: Element) => {
      const m = el.id.match(/^cell-id-(\d+)$/);
      return m ? Number.parseInt(m[1]!, 10) : 0;
    };
    const seen = new Set<SVGGElement>();
    const mapped: Array<{ idx: number; g: SVGGElement }> = [];
    for (const el of cellIdEls) {
      const g =
        el.tagName.toLowerCase() === "g"
          ? (el as SVGGElement)
          : el.closest<SVGGElement>("g");
      if (g && container.contains(g) && !seen.has(g)) {
        seen.add(g);
        mapped.push({ idx: parseCellId(el), g });
      }
    }
    if (mapped.length >= 9) {
      return mapped.sort((a, b) => a.idx - b.idx).map((m) => m.g);
    }
  }

  // Priority 4: Leaf <g> elements with no nested <g> that contain a <rect> or <path>
  const leafGroups = Array.from(container.querySelectorAll<SVGGElement>("g")).filter(
    (g) => !g.querySelector("g") && Boolean(g.querySelector("rect, path"))
  );
  if (leafGroups.length >= 9) return leafGroups;

  // Priority 5: Direct <g> children fallback
  return Array.from(container.children).filter(
    (el): el is SVGGElement => el.tagName.toLowerCase() === "g"
  );
}

function parseCellGroup(g: SVGGElement, index: number): DomCellSnapshot {
  const rectEl = g.querySelector<SVGRectElement>('rect[id^="cell-id-"], rect');
  const shapeEl = g.querySelector<SVGElement>(
    'rect[id^="cell-id-"], rect, path.cell, path'
  );
  const shapeClass = shapeEl?.getAttribute("class") ?? "";
  const gClass = g.getAttribute("class") ?? "";
  const combinedClass = `${shapeClass} ${gClass}`.toLowerCase();
  const shapeFill = (shapeEl?.getAttribute("fill") ?? "").trim().toLowerCase();

  const isBlack =
    combinedClass.includes("block") ||
    combinedClass.includes("black") ||
    shapeFill === "black" ||
    shapeFill === "#000" ||
    shapeFill === "#000000" ||
    shapeFill === "rgb(0, 0, 0)";

  const texts = Array.from(g.querySelectorAll("text"));
  let number: number | undefined;
  let value = "";
  let pencil = combinedClass.includes("pencil");

  for (const t of texts) {
    const tClass = (t.getAttribute("class") ?? "").toLowerCase();
    if (tClass.includes("hidden")) continue;
    const anchor = (t.getAttribute("text-anchor") ?? "").toLowerCase();
    const content = getVisibleSvgText(t);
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
      shapeFill.includes("dcdcdc") ||
      shapeFill.includes("d3d3d3") ||
      shapeFill.includes("e6e6e6"));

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
    shapeEl,
  };
}

/** Read all cells currently rendered in the live NYT SVG grid. */
export function readDomCells(): DomCellSnapshot[] {
  const container = findCellsGroup();
  if (!container) return [];
  return collectCellGroups(container).map((g, i) => parseCellGroup(g, i));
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

  // Infer width & height from unique SVG rect x/y or path M<x> <y> coordinates
  const xs = new Set<string>();
  const ys = new Set<string>();
  for (const c of domCells) {
    let x = c.rectEl?.getAttribute("x") ?? null;
    let y = c.rectEl?.getAttribute("y") ?? null;
    if ((!x || !y) && c.shapeEl?.tagName.toLowerCase() === "path") {
      const d = c.shapeEl.getAttribute("d") ?? "";
      const m = d.match(/[Mm]\s*(-?\d+(?:\.\d+)?)[,\s]+(-?\d+(?:\.\d+)?)/);
      if (m) {
        x = m[1]!;
        y = m[2]!;
      }
    }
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

const TYPE_KEY_EVENT = "crossword-lan-type-key";

function getKeyCode(key: string): number {
  if (key === "Backspace") return 8;
  if (key === "Enter") return 13;
  if (key === "Escape") return 27;
  if (key.length === 1) return key.toUpperCase().charCodeAt(0);
  return 0;
}

function dispatchKey(target: EventTarget, key: string, code?: string): void {
  const keyCode = getKeyCode(key);
  const init: KeyboardEventInit & { keyCode: number; which: number; charCode: number } = {
    key,
    code: code ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key),
    keyCode,
    which: keyCode,
    charCode: key.length === 1 ? key.charCodeAt(0) : 0,
    bubbles: true,
    cancelable: true,
    composed: true,
    view: window,
  };
  target.dispatchEvent(new KeyboardEvent("keydown", init));
  if (key.length === 1) {
    target.dispatchEvent(new KeyboardEvent("keypress", init));
  }
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

function dispatchMainWorldKey(
  key: string,
  code: string,
  keyCode: number,
  useReactProps: boolean
): void {
  window.dispatchEvent(
    new CustomEvent(TYPE_KEY_EVENT, {
      detail: JSON.stringify({ key, code, keyCode, useReactProps }),
    })
  );
}

function focusCellGroup(target: DomCellSnapshot): void {
  const focusable = target.groupEl.closest<SVGElement>("[tabindex]") ?? target.groupEl;
  (focusable as unknown as { focus?: () => void }).focus?.();
}

function clickSvgCell(el: Element): void {
  const rect = el.getBoundingClientRect();
  const cx = rect.width > 0 ? rect.left + rect.width / 2 : 0;
  const cy = rect.height > 0 ? rect.top + rect.height / 2 : 0;
  const baseMouse: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: cx,
    clientY: cy,
    button: 0,
  };
  try {
    el.dispatchEvent(
      new PointerEvent("pointerdown", { ...baseMouse, pointerId: 1, pointerType: "mouse" })
    );
  } catch {
    // ignore if PointerEvent unavailable
  }
  el.dispatchEvent(new MouseEvent("mousedown", baseMouse));
  try {
    el.dispatchEvent(
      new PointerEvent("pointerup", { ...baseMouse, pointerId: 1, pointerType: "mouse" })
    );
  } catch {
    // ignore if PointerEvent unavailable
  }
  el.dispatchEvent(new MouseEvent("mouseup", baseMouse));
  el.dispatchEvent(new MouseEvent("click", baseMouse));
}

function findBoardInput(): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(
    '[class*="xwd__board"] input, input[class*="rebus" i], input[aria-label*="rebus" i]'
  );
}

function isVisibleButton(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") {
    return false;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    style.opacity !== "0"
  );
}

/**
 * Safely click NYT's start/resume overlay button ("Play", "Continue", "Resume", etc.)
 * without clicking unrelated toolbar or navigation controls.
 */
export function tryClickNytPlayButton(): boolean {
  const allowedModalTexts = new Set([
    "play",
    "continue",
    "resume",
    "ok",
    "got it",
    "start",
  ]);
  const strictPlayTexts = new Set(["play", "continue", "resume"]);

  const tryClick = (btn: HTMLButtonElement | null | undefined): boolean => {
    if (!btn || !isVisibleButton(btn)) return false;
    btn.click();
    btn.blur();
    return true;
  };

  // Pass 1: Known NYT splash/modal buttons with exact safe text
  const modalBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      'button.pz-moment__button, [class*="xwd__modal"] button, [class*="pz-moment"] button, [role="dialog"] button'
    )
  );
  for (const btn of modalBtns) {
    const label = (btn.textContent ?? "").trim().toLowerCase();
    if (allowedModalTexts.has(label) && tryClick(btn)) {
      return true;
    }
  }

  // Pass 2: Explicit Play/Resume/Continue aria-labels
  const ariaBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="Play" i], button[aria-label="Resume" i], button[aria-label="Continue" i]'
    )
  );
  for (const btn of ariaBtns) {
    if (tryClick(btn)) return true;
  }

  // Pass 3: Visible Play/Continue/Resume buttons inside start/moment/overlay/modal wrappers
  const overlayBtns = Array.from(
    document.querySelectorAll<HTMLButtonElement>(
      '[class*="start" i] button, [class*="moment" i] button, [class*="overlay" i] button, [class*="modal" i] button'
    )
  );
  for (const btn of overlayBtns) {
    const label = (btn.textContent ?? "").trim().toLowerCase();
    if (strictPlayTexts.has(label) && tryClick(btn)) {
      return true;
    }
  }

  return false;
}

export class NytWriteQueue {
  private dirty = new Map<number, { value: string; pencil: boolean }>();
  private echoSuppression = new Map<
    number,
    { value: string; pencil: boolean; expiresAt: number }
  >();
  private draining = false;
  private workingStrategy: 1 | 2 | 3 | 4 | null = null;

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

  public async syncCellsBatch(
    desiredCells: Array<{ value: string; pencil: boolean }>
  ): Promise<BatchSyncResult> {
    this.clear();
    let domCells = readDomCells();
    if (domCells.length === 0 && tryClickNytPlayButton()) {
      for (let waited = 0; waited < 1500; waited += 100) {
        await sleep(100);
        domCells = readDomCells();
        if (domCells.length > 0) break;
      }
    }
    if (domCells.length === 0) {
      return {
        ok: false,
        error:
          "No NYT crossword grid found on this tab. Click Play on NYT first, then try Sync again.",
        totalDiffs: 0,
        verifiedCount: 0,
        failedCount: 0,
        alreadyMatched: 0,
        totalCells: desiredCells.length,
      };
    }

    if (domCells.length !== desiredCells.length) {
      return {
        ok: false,
        error: `Grid size mismatch: NYT tab has ${domCells.length} cells, room has ${desiredCells.length} cells. Make sure the same puzzle is open on NYT.`,
        totalDiffs: 0,
        verifiedCount: 0,
        failedCount: 0,
        alreadyMatched: 0,
        totalCells: desiredCells.length,
      };
    }

    let totalDiffs = 0;
    let verifiedCount = 0;
    let failedCount = 0;
    let alreadyMatched = 0;

    for (let i = 0; i < desiredCells.length; i++) {
      const dom = domCells[i]!;
      const desired = desiredCells[i]!;
      const normValue = normalizeCellValue(desired.value);

      if (dom.isBlack) continue;
      if (dom.status === "checked-ok" || dom.status === "revealed") {
        alreadyMatched++;
        continue;
      }
      if (dom.value === normValue && (!normValue || dom.pencil === desired.pencil)) {
        alreadyMatched++;
        continue;
      }

      totalDiffs++;
      const res = await this.applySingleCell(i, normValue, desired.pencil);
      if (res.skipped) {
        alreadyMatched++;
        totalDiffs--;
        continue;
      }
      if (res.verified) {
        verifiedCount++;
      } else {
        failedCount++;
        if (verifiedCount === 0 && failedCount >= 3) {
          this.workingStrategy = null;
          const activeTag = document.activeElement?.tagName ?? "none";
          const hasSelected = Boolean(
            document.querySelector('[class*="xwd__cell--selected"]')
          );
          return {
            ok: false,
            error: `NYT did not accept keyboard input on the first 3 squares (active=${activeTag}, selected=${hasSelected}). Make sure you clicked Play and dismissed any modal on the NYT tab.`,
            totalDiffs,
            verifiedCount,
            failedCount,
            alreadyMatched,
            totalCells: desiredCells.length,
          };
        }
      }
      await sleep(25);
    }

    return {
      ok: true,
      totalDiffs,
      verifiedCount,
      failedCount,
      alreadyMatched,
      totalCells: desiredCells.length,
    };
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

  private async dispatchRebusToCell(
    target: DomCellSnapshot,
    value: string
  ): Promise<void> {
    const keyTarget = target.shapeEl ?? target.groupEl;
    const rebusBtn = findRebusButton();
    if (rebusBtn) {
      rebusBtn.click();
    } else {
      dispatchKey(keyTarget, "Escape", "Escape");
    }
    await sleep(35);

    const rebusInput = findBoardInput();
    if (rebusInput) {
      setReactInputValue(rebusInput, value);
      await sleep(15);
      dispatchKey(rebusInput, "Enter", "Enter");
    } else {
      dispatchKey(keyTarget, value[0]!);
    }
  }

  private async applySingleCell(
    cellIndex: number,
    value: string,
    pencil: boolean
  ): Promise<{ skipped: boolean; verified: boolean }> {
    const domCells = readDomCells();
    const target = domCells[cellIndex];
    if (!target || target.isBlack) return { skipped: true, verified: false };

    // Skip if NYT DOM already matches desired state
    if (target.value === value && (!value || target.pencil === pencil)) {
      return { skipped: true, verified: true };
    }

    // Record echo suppression keyed by (cellIndex, value, pencil)
    this.echoSuppression.set(cellIndex, {
      value,
      pencil: value ? pencil : false,
      expiresAt: Date.now() + 1800,
    });

    // Blur any unrelated focused toolbar button so it doesn't swallow keystrokes
    if (document.activeElement instanceof HTMLButtonElement) {
      document.activeElement.blur();
    }

    // 1. Focus the cell in NYT's SVG grid (skip clicking if already selected to avoid direction flip)
    const clickTarget = target.shapeEl ?? target.groupEl;
    const isCellSelected = () =>
      target.groupEl.getAttribute("aria-selected") === "true" ||
      clickTarget.classList.contains("xwd__cell--selected") ||
      target.groupEl.classList.contains("xwd__cell--selected");
    if (!isCellSelected()) {
      clickSvgCell(clickTarget);
      await sleep(20);
    }
    focusCellGroup(target);

    // 2. Match pencil mode if writing a letter
    if (value) {
      const pencilBtn = findPencilButton();
      if (pencilBtn && isNytPencilActive(pencilBtn) !== pencil) {
        pencilBtn.click();
        await sleep(15);
        pencilBtn.blur();
        focusCellGroup(target);
      }
    }

    // 3. Rebus input
    if (value.length > 1) {
      await this.dispatchRebusToCell(target, value);
      await sleep(25);
      const after = readDomCells()[cellIndex];
      return { skipped: false, verified: after?.value === value };
    }

    // 4. Single-char or Backspace: try cached working strategy first, else 1 -> 2 -> 3 -> 4
    const key = value || "Backspace";
    const code = value ? `Key${value.toUpperCase()}` : "Backspace";
    const keyCode = getKeyCode(key);
    const allStrategies: Array<1 | 2 | 3 | 4> = [1, 2, 3, 4];
    const order: Array<1 | 2 | 3 | 4> = this.workingStrategy
      ? [this.workingStrategy, ...allStrategies.filter((s) => s !== this.workingStrategy)]
      : allStrategies;

    for (let idx = 0; idx < order.length; idx++) {
      const strategy = order[idx]!;
      if (idx > 0) {
        if (!isCellSelected()) {
          clickSvgCell(clickTarget);
          await sleep(20);
        }
        focusCellGroup(target);
      }

      if (strategy === 1) {
        dispatchKey(clickTarget, key, code);
      } else if (strategy === 2) {
        const lowerKey = value ? value.toLowerCase() : "Backspace";
        dispatchKey(document.activeElement ?? target.groupEl, lowerKey, code);
      } else if (strategy === 3) {
        dispatchMainWorldKey(key, code, keyCode, false);
      } else {
        dispatchMainWorldKey(key, code, keyCode, true);
      }

      await sleep(25);
      const after = readDomCells()[cellIndex];
      if (after?.value === value) {
        this.workingStrategy = strategy;
        return { skipped: false, verified: true };
      }
    }

    return { skipped: false, verified: false };
  }
}
