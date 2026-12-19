import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const indexHtml = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
const designLibraryHtml = await readFile(new URL("../public/design-library.html", import.meta.url), "utf8");
const designSystemDocs = await readFile(new URL("../docs/v4-rebuild/09-design-system.md", import.meta.url), "utf8");
const designTokens = await readFile(new URL("../public/design-tokens.css", import.meta.url), "utf8");
const productionStyles = await readFile(new URL("../public/styles.css", import.meta.url), "utf8");
const componentStyles = await readFile(new URL("../public/design-library.css", import.meta.url), "utf8");

test("production UI loads V4 tokens before shared primitives and page composition", () => {
  const tokenIndex = indexHtml.indexOf("/design-tokens.css");
  const primitiveIndex = indexHtml.indexOf("/design-library.css");
  const compositionIndex = indexHtml.indexOf("/styles.css");
  assert.ok(tokenIndex >= 0 && tokenIndex < primitiveIndex && primitiveIndex < compositionIndex);
  assert.match(productionStyles, /--ns-(?:surface|text|space|font)-/u);
  assert.match(componentStyles, /--ns-(?:surface|text|space|font)-/u);
  const version = /- Version:\s+(\S+)/u.exec(designSystemDocs)?.[1];
  assert.ok(version, "design system document declares its version");
  assert.match(designLibraryHtml, new RegExp(`V4 SYSTEM ${version}\\b`, "u"));
  assert.match(designLibraryHtml, new RegExp(`Design system v${version}\\b`, "u"));
});

test("ChatGPT account connection lives in platform settings with a composer model picker", () => {
  const settingsStart = indexHtml.indexOf('<dialog class="platform-settings"');
  const settingsEnd = indexHtml.indexOf("</dialog>", settingsStart);
  const composerStart = indexHtml.indexOf('<form class="composer"');
  const composerEnd = indexHtml.indexOf("</form>", composerStart);
  assert.ok(settingsStart >= 0 && settingsEnd > settingsStart, "platform settings dialog exists");
  assert.ok(composerStart > settingsEnd && composerEnd > composerStart, "composer follows platform settings");
  const settingsMarkup = indexHtml.slice(settingsStart, settingsEnd);
  const composerMarkup = indexHtml.slice(composerStart, composerEnd);
  assert.match(indexHtml, /id="platform-settings-open"/u);
  assert.match(settingsMarkup, /id="connect-chatgpt"/u);
  assert.match(settingsMarkup, /id="disconnect-chatgpt"/u);
  assert.match(settingsMarkup, /id="check-chatgpt-model"/u);
  assert.match(settingsMarkup, /id="chatgpt-model-check-status"/u);
  assert.doesNotMatch(composerMarkup, /id="(?:connect|disconnect)-chatgpt"/u);
  assert.match(composerMarkup, /<select id="advisor-model"/u);
  assert.match(composerMarkup, /AI 可能會出錯/u);
  assert.doesNotMatch(indexHtml, /id="(?:model-consent|chatgpt-consent-setting)"/u);
});

test("production typography uses the responsive V4 font tokens", () => {
  assert.match(designTokens, /--ns-text-2xs:\s*0\.625rem/u);
  assert.match(designTokens, /--ns-text-display:\s*clamp\(/u);
  for (const stylesheet of [productionStyles, componentStyles]) {
    assert.doesNotMatch(stylesheet, /\bfont-size:\s*[^;}]*\b\d+(?:\.\d+)?px/u);
    assert.doesNotMatch(stylesheet, /\bfont:\s*[^;}]*\b\d+(?:\.\d+)?px/u);
    assert.doesNotMatch(stylesheet, /\bfont-family:\s*(?:Georgia|Arial|Helvetica|Times New Roman)\b/u);
  }
});

test("production layout uses spacing tokens for the shared compact scale", () => {
  for (const [name, value] of [["100", "8px"], ["125", "10px"], ["150", "12px"], ["175", "14px"], ["200", "16px"], ["225", "18px"]]) {
    assert.match(designTokens, new RegExp(`--ns-space-${name}:\\s*${value}`, "u"));
  }
  for (const stylesheet of [productionStyles, componentStyles]) {
    assert.doesNotMatch(stylesheet, /\b(?:margin(?:-[a-z]+)?|padding(?:-[a-z]+)?|gap|row-gap|column-gap)\s*:\s*[^;{}]*(?<![\w.])(?:8|10|12|14|16|18|20|24|32|40|48)px\b/u);
  }
});

test("production and library colors use the V4 palette and semantic tokens", () => {
  assert.match(designTokens, /--ns-text-inverse-muted:\s*#[\da-f]{6}/iu);
  for (const stylesheet of [productionStyles, componentStyles]) {
    assert.doesNotMatch(stylesheet, /#[\da-f]{3,8}\b/iu);
    assert.doesNotMatch(stylesheet, /\brgba?\s*\(/iu);
    assert.doesNotMatch(stylesheet, /\b(?:color|background(?:-color)?):\s*(?:white|black)\b/iu);
  }
});

test("semantic text and status colors meet 4.5:1 contrast against their surfaces", () => {
  const token = (name, depth = 0) => {
    assert.ok(depth < 8, `token reference cycle at ${name}`);
    const value = new RegExp(`${name}:\\s*([^;]+);`, "u").exec(designTokens)?.[1]?.trim();
    assert.ok(value, `design token ${name} is declared`);
    const reference = /^var\((--ns-[\w-]+)\)$/u.exec(value);
    return reference ? token(reference[1], depth + 1) : value;
  };
  const luminance = (value) => {
    const hex = /^#([\da-f]{6})$/iu.exec(value)?.[1];
    assert.ok(hex, `contrast token resolves to a six-digit hex color: ${value}`);
    const [red, green, blue] = [0, 2, 4].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
      .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  };
  const contrast = (foreground, background) => {
    const first = luminance(token(foreground));
    const second = luminance(token(background));
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
  };
  const pairs = [
    ["--ns-text-primary", "--ns-surface-app"],
    ["--ns-text-primary", "--ns-surface-raised"],
    ["--ns-text-secondary", "--ns-surface-app"],
    ["--ns-text-secondary", "--ns-surface-raised"],
    ["--ns-text-muted", "--ns-surface-app"],
    ["--ns-text-muted", "--ns-surface-raised"],
    ["--ns-text-faint", "--ns-surface-raised"],
    ["--ns-text-inverse", "--ns-surface-inverse"],
    ["--ns-text-inverse-muted", "--ns-surface-inverse"],
    ["--ns-action-primary-text", "--ns-action-primary"],
    ["--ns-action-secondary", "--ns-surface-raised"],
    ["--ns-action-accent", "--ns-surface-raised"],
    ["--ns-status-saved-text", "--ns-status-saved-bg"],
    ["--ns-status-pending-text", "--ns-status-pending-bg"],
    ["--ns-status-unknown-text", "--ns-status-unknown-bg"],
    ["--ns-status-error-text", "--ns-status-error-bg"],
    ["--ns-status-info-text", "--ns-status-info-bg"],
    ["--ns-status-success-text", "--ns-status-success-bg"],
  ];
  for (const [foreground, background] of pairs) {
    assert.ok(contrast(foreground, background) >= 4.5, `${foreground} on ${background} must reach WCAG AA normal-text contrast`);
  }
});
