import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import fs from "node:fs";

import { LiquidScene } from "./liquid-scene";

describe("the glass-tide background (owner, 5 Dec 2026)", () => {
  const html = renderToString(<LiquidScene />);
  const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf8");

  it("is decoration only: hidden from assistive technology, no image to download, no script", () => {
    expect(html).toMatch(/^<div class="ap-scene" aria-hidden="true">/);
    expect(html.match(/class="ap-tide /g)?.length).toBe(2);
    expect(html).not.toMatch(/<img|<script|<image|href=/);
  });

  it("moves by transform alone, never takes a click, and stands still for a person who asked for less motion", () => {
    const scene = css.slice(css.indexOf(".ap-scene {"), css.indexOf("/* The call-to-action surface"));
    for (const k of ["ap-drift-1", "ap-drift-2", "ap-tide-back", "ap-tide-front", "ap-sweep"]) {
      const body = scene.slice(scene.indexOf(`@keyframes ${k}`), scene.indexOf("}\n}", scene.indexOf(`@keyframes ${k}`)));
      expect([k, /transform:/.test(body), /(left|top|width|height|opacity|background)\s*:/.test(body)]).toEqual([k, true, false]);
    }
    expect(scene).toMatch(/pointer-events:\s*none/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)[\s\S]*animation-duration: 0\.01ms !important/);
  });
});
