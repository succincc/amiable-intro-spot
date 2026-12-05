/**
 * The living background, "glass tide" (owner, 5 Dec 2026: "a smidge lighter of a blue ... a little more animated ...
 * liquid glass ... not just recreate it, make something brand new out of it ... lightweight"). Our own composition:
 * a lighter ocean-blue field with a warm dawn glow in one corner; two sheets of glass rising from the lower left like
 * a tide, each with a bright rim where light catches its edge; pools of light drifting beneath them; and, every so
 * often, a soft band of light gliding across the glass.
 *
 * Light on the browser by design:
 *   - every moving layer moves by transform alone (the compositor moves it; no layout, no repaint of the gradient);
 *   - the sheets take 30 to 40 seconds to sway, the light band crosses once in about twenty, so the glass cards above
 *     them change very little from frame to frame;
 *   - plain inline SVG shapes and CSS gradients: no image to download, no script, no filter;
 *   - nothing moves for a person who asked for less motion (styles.css, prefers-reduced-motion), and the browser stops
 *     it in a tab nobody is looking at.
 * Every layer is faint where text sits, so text on the glass stays AA (measured on the rendered page).
 * Purely decorative: hidden from assistive technology, never takes a click.
 */
const BACK = "M-120 860 C 180 760 380 700 620 560 C 860 420 1060 250 1320 170 C 1480 120 1620 96 1760 90";
const FRONT = "M-140 1040 C 120 930 330 880 560 760 C 800 636 960 500 1180 404 C 1380 318 1560 292 1760 300";

export function LiquidScene() {
  return (
    <div className="ap-scene" aria-hidden="true">
      <span className="ap-dawn" />
      <span className="ap-orb ap-orb-1" />
      <span className="ap-orb ap-orb-2" />
      <svg className="ap-tide ap-tide-back" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <linearGradient id="ap-tide-back-fill" x1="0" y1="1" x2="0.62" y2="0.18">
            <stop offset="0" stopColor="#3f8fe6" stopOpacity="0" />
            <stop offset="0.55" stopColor="#4f97e6" stopOpacity="0.05" />
            <stop offset="1" stopColor="#8cc6ff" stopOpacity="0.09" />
          </linearGradient>
          <linearGradient id="ap-tide-back-rim" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0" stopColor="#bfe4ff" stopOpacity="0" />
            <stop offset="0.45" stopColor="#d9efff" stopOpacity="0.38" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.08" />
          </linearGradient>
        </defs>
        <path d={`${BACK} L 1760 1120 L -120 1120 Z`} fill="url(#ap-tide-back-fill)" />
        <path d={BACK} fill="none" stroke="url(#ap-tide-back-rim)" strokeWidth="1.6" />
      </svg>
      <svg className="ap-tide ap-tide-front" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice" focusable="false">
        <defs>
          <linearGradient id="ap-tide-front-fill" x1="0.1" y1="1" x2="0.7" y2="0.3">
            <stop offset="0" stopColor="#0f3f99" stopOpacity="0.1" />
            <stop offset="0.6" stopColor="#3f88de" stopOpacity="0.06" />
            <stop offset="1" stopColor="#9fd2ff" stopOpacity="0.1" />
          </linearGradient>
          <linearGradient id="ap-tide-front-rim" x1="0" y1="1" x2="1" y2="0.1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="0.35" stopColor="#e8f6ff" stopOpacity="0.55" />
            <stop offset="0.7" stopColor="#9fe0ff" stopOpacity="0.32" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${FRONT} L 1760 1140 L -140 1140 Z`} fill="url(#ap-tide-front-fill)" />
        {/* The glow round the rim, then the rim: light caught along the edge of the glass. */}
        <path d={FRONT} fill="none" stroke="url(#ap-tide-front-rim)" strokeOpacity="0.22" strokeWidth="12" strokeLinecap="round" />
        <path d={FRONT} fill="none" stroke="url(#ap-tide-front-rim)" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <span className="ap-sweep" />
      <span className="ap-scene-sheen" />
    </div>
  );
}
