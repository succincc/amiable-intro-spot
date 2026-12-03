/**
 * picktaken.mjs: whether a search-and-pick list shows the line that was just chosen (Assurance, agent EXE).
 *
 * Greenhouse rehearsal 47014667255 (3 Dec, main 7a07639, Submit off): on 7 of 9 forms reached the phone's country
 * list logged `clicked "United States +1" -> did not take` and `wanted a 13-letter answer -> empty`, while not one
 * of the 18 stops named the list and two forms were complete: the line HAD been chosen. The list draws a country in
 * two parts, its name and its code, each in an element of its own, so the widget reads "United States" and "+1" on
 * two lines; the check looked for "united states +1" in the widget's text as written and did not find it. Judged
 * not taken, the choice was not noted for the read-back (which then cannot choose it again if the page lets go of
 * it), the log said the list was empty, and Down and Enter were pressed at a list that already held its answer.
 *
 * Here: the widget's words and the line's words are compared with their spacing made one; and a widget that shows
 * only part of the line it took (a react-select's own value element holding the name alone, an intl-tel-input's
 * flag with the dial code alone) is read by that part, where the part is the line's own name or its own code.
 * Never the reverse: a widget that shows something else has not taken the line.
 */

/** Words with their spacing made one, lower case. */
export const flatText = (t) => String(t ?? "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Whether what a widget shows is the line that was chosen. `widget` is everything the widget's frame shows,
 * `value` what its own value element shows (or ""), `dial` an intl-tel-input's selected dial code (or ""). Pure.
 */
export function showsLine(line, { widget = "", value = "", dial = "" } = {}) {
  const want = flatText(line);
  if (!want) return false;
  if (flatText(widget).includes(want)) return true;
  // The same words with no space between the parts ("United States+1": two inline parts, the gap drawn by style).
  const tight = (t) => flatText(t).replace(/\s+/g, "");
  if (tight(widget).includes(tight(want)) && tight(want).length >= 3) return true;
  const v = flatText(value);
  // The value element holds the line's own beginning (its name) or the whole of it; two characters are no name.
  if (v.length >= 3 && (want === v || want.startsWith(`${v} `) || v.startsWith(want))) return true;
  // A phone widget's flag shows the dial code alone: the line's own last word.
  const d = flatText(dial);
  if (/^\+\d{1,4}$/.test(d) && (want.endsWith(` ${d}`) || want.endsWith(`(${d})`))) return true;
  return false;
}

/**
 * Runs in the page, on the list's own search box: what the widget shows, for showsLine. The frame is the box's
 * own (a multiselect's container where there is one, else two levels up, as the applier read it before).
 */
export function widgetShown(nd) {
  const box = nd.closest('[data-automation-id="multiselectInputContainer"]') ?? nd.parentElement;
  const scope = box?.parentElement ?? box;
  const val = scope?.querySelector?.('[class*="single-value" i], [class*="singleValue" i], [class*="multi-value" i], [class*="multiValue" i]');
  const iti = nd.closest(".iti") ?? scope?.closest?.(".iti") ?? null;
  return {
    widget: scope?.innerText ?? "",
    value: val ? val.innerText ?? "" : "",
    dial: iti ? iti.querySelector(".iti__selected-dial-code")?.innerText ?? "" : "",
  };
}
