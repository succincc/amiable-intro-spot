/**
 * The living background (owner, 5 Dec 2026: "more liquid glass, iOS inspired, blue ... a little animated background
 * that doesn't kill the website"). The deep blue gradient, with three soft pools of blue light drifting slowly under
 * the glass. Light on the browser by design:
 *   - the pools move by transform alone (no layout, no repaint of the gradient: the compositor moves them);
 *   - each takes 40 to 60 seconds to cross, so the glass above them changes very little from frame to frame;
 *   - nothing moves for a person who asked for less motion (styles.css, prefers-reduced-motion), and the browser
 *     stops it in a tab nobody is looking at.
 * Purely decorative: hidden from assistive technology, never takes a click.
 */
export function LiquidScene() {
  return (
    <div className="ap-scene" aria-hidden="true">
      <span className="ap-orb ap-orb-1" />
      <span className="ap-orb ap-orb-2" />
      <span className="ap-orb ap-orb-3" />
      <span className="ap-scene-sheen" />
    </div>
  );
}
