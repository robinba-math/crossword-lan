import React from "react";

const TAG_REGEX = /<(em|i|sub|sup|b|strong)>([\s\S]*?)<\/\1>/gi;

let decoderEl: HTMLTextAreaElement | null = null;

function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;

  if (typeof document !== "undefined") {
    if (!decoderEl) {
      decoderEl = document.createElement("textarea");
    }
    decoderEl.innerHTML = text;
    return decoderEl.value;
  }

  return text
    .replace(/&#(\d+);?/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10))
    )
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, "\u00a0")
    .replace(/&mdash;/g, "\u2014")
    .replace(/&ndash;/g, "\u2013")
    .replace(/&hellip;/g, "\u2026")
    .replace(/&ldquo;/g, "\u201c")
    .replace(/&rdquo;/g, "\u201d")
    .replace(/&lsquo;/g, "\u2018")
    .replace(/&rsquo;/g, "\u2019")
    .replace(/&amp;/g, "&");
}

/**
 * Safely renders minimal crossword inline markup (<em>, <i>, <sub>, <sup>, <b>)
 * into React nodes without using dangerouslySetInnerHTML.
 */
export function renderFormattedClue(raw: string): React.ReactNode {
  if (!raw.includes("<")) {
    return decodeEntities(raw);
  }

  const nodes: React.ReactNode[] = [];
  let lastIdx = 0;
  let key = 0;
  TAG_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = TAG_REGEX.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(decodeEntities(raw.slice(lastIdx, match.index)));
    }
    const tag = match[1]!.toLowerCase();
    const inner = decodeEntities(match[2]!);
    if (tag === "em" || tag === "i") {
      nodes.push(React.createElement("em", { key: key++, className: "italic" }, inner));
    } else if (tag === "sub") {
      nodes.push(React.createElement("sub", { key: key++ }, inner));
    } else if (tag === "sup") {
      nodes.push(React.createElement("sup", { key: key++ }, inner));
    } else if (tag === "b" || tag === "strong") {
      nodes.push(React.createElement("strong", { key: key++, className: "font-semibold" }, inner));
    } else {
      nodes.push(inner);
    }
    lastIdx = match.index + match[0].length;
  }

  if (lastIdx < raw.length) {
    // Strip any unrecognized stray angle-bracket tags cleanly
    nodes.push(decodeEntities(raw.slice(lastIdx).replace(/<[^>]+>/g, "")));
  }

  return nodes;
}
