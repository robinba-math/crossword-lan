// Runs in the page MAIN world at document_start to passively capture NYT's v6 puzzle JSON
// response as the page loads, and shares it across the isolated-world boundary via CustomEvents.

(() => {
  const PUZZLE_URL_RE = /\/svc\/crosswords\/v\d+\/puzzle\/.+\.json(\?|$)/i;
  const PAYLOAD_EVENT = "crossword-lan-nyt-payload";
  const REQUEST_EVENT = "crossword-lan-request-payload";
  const TYPE_KEY_EVENT = "crossword-lan-type-key";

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

  // MAIN-world keyboard & React onKeyDown dispatcher for syncing room edits back to NYT
  window.addEventListener(TYPE_KEY_EVENT, (evt: Event) => {
    try {
      const custom = evt as CustomEvent<string>;
      if (typeof custom.detail !== "string") return;
      const payload = JSON.parse(custom.detail) as {
        key: string;
        code: string;
        keyCode: number;
        useReactProps?: boolean;
      };
      const key = String(payload.key ?? "");
      if (!key) return;
      const keyCode = Number(payload.keyCode ?? 0);
      const code = String(payload.code ?? (key.length === 1 ? `Key${key.toUpperCase()}` : key));
      const charCode = key.length === 1 ? key.charCodeAt(0) : 0;

      const selected = document.querySelector<Element>('[class*="xwd__cell--selected"]');
      const target: Element =
        selected ??
        (document.activeElement && document.activeElement !== document.body
          ? document.activeElement
          : document.body);

      const focusable = target.closest?.("[tabindex]") as (Element & { focus?: () => void }) | null;
      focusable?.focus?.();

      const init: KeyboardEventInit & { keyCode: number; which: number; charCode: number } = {
        key,
        code,
        keyCode,
        which: keyCode,
        charCode,
        bubbles: true,
        cancelable: true,
        composed: true,
        view: window,
      };

      if (!payload.useReactProps) {
        target.dispatchEvent(new KeyboardEvent("keydown", init));
        if (key.length === 1) {
          target.dispatchEvent(new KeyboardEvent("keypress", init));
        }
        target.dispatchEvent(new KeyboardEvent("keyup", init));
        return;
      }

      // Walk up ancestors for React __reactProps$.onKeyDown
      let curr: Element | null = target;
      for (let depth = 0; depth < 12 && curr && curr !== document.body; depth++) {
        const record = curr as unknown as Record<string, unknown>;
        const propsKey = Object.keys(record).find((k) => k.startsWith("__reactProps$"));
        if (propsKey) {
          const props = record[propsKey] as Record<string, unknown> | undefined;
          if (props && typeof props.onKeyDown === "function") {
            const onKeyDown = props.onKeyDown as (e: Record<string, unknown>) => void;
            onKeyDown({
              key,
              code,
              keyCode,
              which: keyCode,
              charCode,
              shiftKey: false,
              ctrlKey: false,
              altKey: false,
              metaKey: false,
              target,
              currentTarget: curr,
              preventDefault() {},
              stopPropagation() {},
              persist() {},
              isDefaultPrevented: () => false,
              isPropagationStopped: () => false,
              nativeEvent: new KeyboardEvent("keydown", init),
            });
            return;
          }
        }
        curr = curr.parentElement;
      }
    } catch {
      // Never throw into NYT page
    }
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

  // Also capture XMLHttpRequest responses in case NYT fetches puzzle JSON via XHR
  const xhrProto = window.XMLHttpRequest?.prototype;
  if (xhrProto && typeof xhrProto.open === "function" && typeof xhrProto.send === "function") {
    const xhrUrls = new WeakMap<XMLHttpRequest, string>();
    const origOpen = xhrProto.open;
    const origSend = xhrProto.send;

    xhrProto.open = function (
      this: XMLHttpRequest,
      method: string,
      url: string | URL,
      ...rest: unknown[]
    ) {
      try {
        xhrUrls.set(this, String(url));
      } catch {
        // Never interfere with NYT's XHR
      }
      return origOpen.apply(this, [method, url, ...rest] as Parameters<typeof origOpen>);
    };

    xhrProto.send = function (
      this: XMLHttpRequest,
      body?: Document | XMLHttpRequestBodyInit | null
    ) {
      try {
        const reqUrl = xhrUrls.get(this) ?? "";
        if (PUZZLE_URL_RE.test(reqUrl)) {
          this.addEventListener("load", () => {
            try {
              if (this.status >= 200 && this.status < 300) {
                const json =
                  this.responseType === "json"
                    ? this.response
                    : typeof this.responseText === "string" && this.responseText
                      ? JSON.parse(this.responseText)
                      : null;
                if (json) {
                  latestPayload = { url: reqUrl, data: json, capturedAt: Date.now() };
                  dispatchPayload();
                }
              }
            } catch {
              // Ignore malformed JSON responses
            }
          });
        }
      } catch {
        // Never interfere with NYT's XHR
      }
      return origSend.call(this, body);
    };
  }
})();
