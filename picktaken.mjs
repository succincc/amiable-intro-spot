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
 * `value` what its own value element shows (or ""), `dial` an intl-tel-input's selected dial code and `dialName`
 * what its flag says of the country (or ""). Pure.
 */
export function showsLine(line, { widget = "", value = "", dial = "", dialName = "" } = {}) {
  const want = flatText(line);
  if (!want) return false;
  if (flatText(widget).includes(want)) return true;
  // The same words with no space between the parts ("United States+1": two inline parts, the gap drawn by style).
  const tight = (t) => flatText(t).replace(/\s+/g, "");
  if (tight(widget).includes(tight(want)) && tight(want).length >= 3) return true;
  const CODE = /^\(?\+\d{1,4}\)?$/;
  const v = flatText(value);
  // The value element holds the whole line, or the line without its code (its name alone), or the line and a code
  // after it. Never a longer name that only begins the same ("United States" for "United States Minor Outlying
  // Islands +1"): what is left over must be a dial code and nothing else.
  if (v.length >= 3) {
    if (want === v) return true;
    if (want.startsWith(`${v} `) && CODE.test(want.slice(v.length).trim())) return true;
    if (v.startsWith(`${want} `) && CODE.test(v.slice(want.length).trim())) return true;
  }
  // A phone widget's flag shows the dial code alone, and many countries share one (+1): read as this line only
  // where the flag also names the line's own country (its title or its spoken label).
  // The name must end there ("United States: +1"), never go on ("United States Minor Outlying Islands: +1").
  const d = flatText(dial);
  const name = want.replace(/\s*\(?\+\d{1,4}\)?$/, "").trim();
  if (/^\+\d{1,4}$/.test(d) && (want.endsWith(` ${d}`) || want.endsWith(`(${d})`)) && name.length >= 3 && new RegExp(`(^|[^a-z])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(?:[:(+,]|$)`).test(flatText(dialName))) return true;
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
    dialName: (() => {
      const flag = iti ? iti.querySelector(".iti__selected-country, .iti__selected-flag") : null;
      return flag ? `${flag.getAttribute("title") ?? ""} ${flag.getAttribute("aria-label") ?? ""} ${flag.querySelector(".iti__a11y-text")?.textContent ?? ""}` : "";
    })(),
  };
}
