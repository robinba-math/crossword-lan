// Runs in the page MAIN world at document_start to passively capture NYT's v6 puzzle JSON
// response as the page loads, and shares it across the isolated-world boundary via CustomEvents.

(() => {
  const PUZZLE_URL_RE = /\/svc\/crosswords\/v\d+\/puzzle\/.+\.json(\?|$)/i;
  const PAYLOAD_EVENT = "crossword-lan-nyt-payload";
  const REQUEST_EVENT = "crossword-lan-request-payload";

  const w = window as unknown as Record<string, unknown>;
  if (w.__crosswordLanHookInstalled) return;
  w.__crosswordLanHookInstalled = true;

  let latestPayload: { url: string; data: unknown; capturedAt: number } | null = null;

  const dispatchPayload = () => {
    if (!latestPayload) return;
    try {
      // Serialize to JSON string so CustomEvent.detail cleanly crosses MAIN <-> ISOLATED worlds in both Chrome and Firefox
      window.dispatchEvent(
        new CustomEvent(PAYLOAD_EVENT, {
          detail: JSON.stringify(latestPayload),
        })
      );
    } catch {
      // Ignore serialization errors
    }
  };

  window.addEventListener(REQUEST_EVENT, () => {
    dispatchPayload();
  });

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (...args: Parameters<typeof fetch>) {
      const response = await origFetch.apply(this, args);
      try {
        const reqUrl =
          typeof args[0] === "string"
            ? args[0]
            : args[0] instanceof Request
              ? args[0].url
              : String(args[0]);
        if (PUZZLE_URL_RE.test(reqUrl) && response.ok) {
          response
            .clone()
            .json()
            .then((json) => {
              latestPayload = { url: reqUrl, data: json, capturedAt: Date.now() };
              dispatchPayload();
            })
            .catch(() => {});
        }
      } catch {
        // Never interfere with NYT's own fetch
      }
      return response;
    };
  }
})();
