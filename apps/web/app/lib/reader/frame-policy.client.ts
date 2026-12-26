// What the page's security policy asks of the frames Readium builds for a book: the nonce on their scripts, and Trusted Types.
import type { EpubNavigator, IInjectableRule } from "@readium/navigator";
import { installTrustedTypes } from "@dustinedwards/site-runtime/trusted-types";

/**
 * The reader page's CSP nonce (workers/security-headers.ts). Readium loads its helper scripts into blob: frames that
 * inherit the page's policy, which allows no blob: script, so each is given this nonce; an EPUB's inline scripts never
 * carry it. The browser hides the nonce attribute but keeps the `nonce` property, which is read here.
 */
export function pageNonce(): string | undefined {
  return document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce || undefined;
}

/**
 * Puts the nonce on Readium's built-in script injectables before the first frame is built. They are not configurable, so
 * this reaches `_readiumRulesPromise` (a private field of @readium/navigator); a Readium rename is logged and fails the e2e reader spec.
 */
export async function nonceReadiumInjectables(nav: EpubNavigator): Promise<void> {
  const nonce = pageNonce();
  if (!nonce) return;
  const rulesPromise = (nav as unknown as { _readiumRulesPromise?: Promise<IInjectableRule[]> })
    ._readiumRulesPromise;
  if (!rulesPromise) {
    console.error(
      "[reader] Readium's built-in injectables were not found; frame scripts will be blocked by the CSP",
    );
    return;
  }
  for (const rule of await rulesPromise) {
    for (const injectable of [...(rule.prepend ?? []), ...(rule.append ?? [])]) {
      if (injectable.as === "script") injectable.attributes = { ...injectable.attributes, nonce };
    }
  }
}

/**
 * For a book in the Chrome extension, whose page policy takes no nonce and runs only files of the extension's own package: Readium's
 * built-in frame scripts are left out. A frame there runs no script at all, so there is none of the book's to hold back, and Readium's
 * own frame code, which the page runs, brings the selector generator itself. Reaches the same private field.
 */
export async function dropReadiumScripts(nav: EpubNavigator): Promise<void> {
  const rulesPromise = (nav as unknown as { _readiumRulesPromise?: Promise<IInjectableRule[]> })
    ._readiumRulesPromise;
  if (!rulesPromise) throw new Error("Readium's built-in injectables were not found");
  for (const rule of await rulesPromise) {
    rule.prepend = rule.prepend?.filter((injectable) => injectable.as !== "script");
    rule.append = rule.append?.filter((injectable) => injectable.as !== "script");
  }
}

/** The one markup Readium writes inside a book frame (@readium/navigator-html-injectables), matched whole so nothing else rides along. */
const READIUM_DECORATION =
  /^<div data-readium="true" class="readium-[\w-]+" style="[^"<>]*"><\/div>$/;

const FRAME_POLICY_KEY = "foxing:reader-frame-policy";

/**
 * The script Readium puts first in every book frame so it has a Trusted Types default policy before Readium's frame code
 * runs: a blob: frame inherits the page's CSP (require-trusted-types-for) but not its policies, and would refuse Readium's
 * highlight styles and decoration boxes. Carries the page's nonce, like Readium's own frame scripts.
 */
export function readerFramePolicy(nonce: string | undefined): IInjectableRule {
  const page = window as unknown as Record<string, (frame: Window) => void>;
  page[FRAME_POLICY_KEY] = (frame) => {
    installTrustedTypes({ target: frame, allowHtml: (html) => READIUM_DECORATION.test(html) });
  };
  const source = `window.parent[${JSON.stringify(FRAME_POLICY_KEY)}]?.(window);`;
  return {
    resources: [/.*/],
    prepend: [
      {
        id: "foxing-trusted-types",
        as: "script",
        target: "head",
        blob: new Blob([source], { type: "text/javascript" }),
        ...(nonce ? { attributes: { nonce } } : {}),
      },
    ],
  };
}
