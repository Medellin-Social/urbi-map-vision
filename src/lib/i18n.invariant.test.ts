import { describe, it, expect } from "vitest";
import { translateString } from "./i18n";
import { PHRASES } from "./i18n-phrases";

// Collision guard: translating an English value must be a no-op. If a short ES key
// matches inside another entry's English output ("Local" inside "local events",
// "Hola" inside an email, "Publicar" inside "/publicar"), it fails here — the exact
// class of bug i18n has hit repeatedly. WHOLE_NODE_ONLY keys are exempt (their EN
// value is never a standalone node equal to the key).
const EXEMPT_EN = new Set(["Retail space", "Hi"]); // "Local"->..., "Hola"->"Hi"

describe("i18n no-retranslation invariant", () => {
  it("translateString(en) === en for every dict entry", () => {
    const bad: string[] = [];
    for (const [, en] of PHRASES) {
      if (EXEMPT_EN.has(en)) continue;
      const out = translateString(en);
      if (out !== en) bad.push(`"${en}"  ->  "${out}"`);
    }
    expect(bad).toEqual([]);
  }, 120_000);
});
