import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as esbuild from "esbuild";

const extRoot = import.meta.dirname;
const distRoot = path.join(extRoot, "dist");
const chromeOut = path.join(distRoot, "chrome");
const firefoxOut = path.join(distRoot, "firefox");

/**
 * Pure Node PNG generator so Chrome/Firefox MV3 manifests have crisp icons
 * without external image dependencies. Draws a classic 3x3 mini crossword grid icon.
 */
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function generateCrosswordIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const pad = Math.max(1, Math.round(size * 0.08));
  const inner = size - pad * 2;
  const cell = inner / 3;
  const border = Math.max(1, Math.round(size * 0.04));

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const inBox = x >= pad && x < size - pad && y >= pad && y < size - pad;
      let r = 20, g = 20, b = 19, a = 255;

      if (!inBox) {
        // Rounded dark ink outer frame
        const dx = Math.max(pad - x, x - (size - pad - 1), 0);
        const dy = Math.max(pad - y, y - (size - pad - 1), 0);
        if (dx * dx + dy * dy > pad * pad * 1.4) {
          a = 0;
        }
      } else {
        const lx = x - pad;
        const ly = y - pad;
        const col = Math.min(2, Math.floor(lx / cell));
        const row = Math.min(2, Math.floor(ly / cell));
        const cx = lx - col * cell;
        const cy = ly - row * cell;
        const isGridLine =
          cx < border || cy < border || lx >= inner - border || ly >= inner - border;

        if (isGridLine) {
          r = 20; g = 20; b = 19;
        } else if ((row === 0 && col === 0) || (row === 2 && col === 2)) {
          // Black squares
          r = 24; g = 24; b = 27;
        } else if (row === 1 && col === 1) {
          // Active sunshine yellow center square
          r = 253; g = 224; b = 71;
        } else if (row === 1) {
          // Active word sky blue squares
          r = 186; g = 230; b = 253;
        } else {
          // Crisp white squares
          r = 255; g = 255; b = 255;
        }
      }

      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function makeBaseManifest() {
  return {
    manifest_version: 3,
    name: "Crossword LAN — NYT Bridge",
    version: "0.1.0",
    description:
      "Send an open NYT Crossword to your local Wi-Fi multiplayer room (and optionally mirror team edits back).",
    permissions: ["storage", "alarms"],
    host_permissions: [
      "https://www.nytimes.com/*",
      "http://127.0.0.1/*",
      "http://localhost/*",
    ],
    icons: {
      16: "icons/icon16.png",
      48: "icons/icon48.png",
      128: "icons/icon128.png",
    },
    action: {
      default_title: "Crossword LAN Bridge",
      default_popup: "popup.html",
      default_icon: {
        16: "icons/icon16.png",
        48: "icons/icon48.png",
      },
    },
    content_scripts: [
      {
        matches: ["https://www.nytimes.com/crosswords/game/*"],
        js: ["pageHook.js"],
        run_at: "document_start",
        world: "MAIN",
      },
      {
        matches: ["https://www.nytimes.com/crosswords/game/*"],
        js: ["content.js"],
        run_at: "document_idle",
      },
    ],
  };
}

async function buildTarget(targetDir, browser) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(targetDir, "icons"), { recursive: true });

  // Generate icons
  for (const size of [16, 48, 128]) {
    fs.writeFileSync(
      path.join(targetDir, "icons", `icon${size}.png`),
      generateCrosswordIconPng(size)
    );
  }

  // Copy popup HTML + CSS
  fs.copyFileSync(
    path.join(extRoot, "src", "popup.html"),
    path.join(targetDir, "popup.html")
  );
  fs.copyFileSync(
    path.join(extRoot, "src", "popup.css"),
    path.join(targetDir, "popup.css")
  );

  const commonOpts = {
    bundle: true,
    sourcemap: false,
    target: ["chrome120", "firefox128"],
    logLevel: "warning",
  };

  await Promise.all([
    esbuild.build({
      ...commonOpts,
      entryPoints: [path.join(extRoot, "src", "pageHook.ts")],
      outfile: path.join(targetDir, "pageHook.js"),
      format: "iife",
    }),
    esbuild.build({
      ...commonOpts,
      entryPoints: [path.join(extRoot, "src", "content.ts")],
      outfile: path.join(targetDir, "content.js"),
      format: "iife",
    }),
    esbuild.build({
      ...commonOpts,
      entryPoints: [path.join(extRoot, "src", "popup.ts")],
      outfile: path.join(targetDir, "popup.js"),
      format: "iife",
    }),
    esbuild.build({
      ...commonOpts,
      entryPoints: [path.join(extRoot, "src", "background.ts")],
      outfile: path.join(targetDir, "background.js"),
      format: browser === "chrome" ? "esm" : "iife",
    }),
  ]);

  const manifest = makeBaseManifest();
  if (browser === "chrome") {
    manifest.background = {
      service_worker: "background.js",
      type: "module",
    };
  } else {
    manifest.background = {
      scripts: ["background.js"],
    };
    manifest.browser_specific_settings = {
      gecko: {
        id: "crossword-lan-bridge@local",
        strict_min_version: "128.0",
      },
    };
  }

  fs.writeFileSync(
    path.join(targetDir, "manifest.json"),
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8"
  );
}

await Promise.all([
  buildTarget(chromeOut, "chrome"),
  buildTarget(firefoxOut, "firefox"),
]);

console.log("[extension] Built Chrome MV3 -> extension/dist/chrome");
console.log("[extension] Built Firefox MV3 -> extension/dist/firefox");
