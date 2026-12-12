/**
 * A decorative campus drawing for the sign-in page, in the same line style as the live
 * campus twin. It shows no data, so it never pretends to be live.
 */
export function Blueprint() {
  const grid = [];
  for (let x = 0; x <= 600; x += 30) grid.push(<line key={`x${x}`} x1={x} y1={0} x2={x} y2={600} />);
  for (let y = 0; y <= 600; y += 30) grid.push(<line key={`y${y}`} x1={0} y1={y} x2={600} y2={y} />);
  return (
    <svg viewBox="0 0 600 600" aria-hidden focusable="false" direction="ltr" style={{ width: "100%", height: "100%", direction: "ltr" }}>
      <g stroke="rgb(255 255 255 / 0.06)" strokeWidth="1">{grid}</g>
      <g fill="none" stroke="rgb(196 214 236 / 0.55)" strokeWidth="1.25">
        {/* paths between buildings */}
        <path d="M40 470 C 180 430, 320 470, 560 400" strokeDasharray="2 6" strokeLinecap="round" />
        <path d="M300 80 L300 560" strokeDasharray="2 6" strokeLinecap="round" />
        {/* footprints */}
        <rect x="70" y="120" width="190" height="96" />
        <rect x="70" y="120" width="190" height="96" transform="translate(6 6)" strokeOpacity="0.35" />
        <rect x="340" y="110" width="170" height="130" />
        <rect x="360" y="130" width="60" height="40" strokeOpacity="0.5" />
        <rect x="430" y="130" width="60" height="40" strokeOpacity="0.5" />
        <rect x="90" y="270" width="120" height="150" />
        <rect x="250" y="290" width="150" height="90" />
        <rect x="440" y="290" width="90" height="120" />
        <circle cx="325" cy="335" r="12" />
      </g>
      <g fill="rgb(196 214 236 / 0.85)" fontSize="11" fontFamily="var(--font)" letterSpacing="0.04em">
        <text x="78" y="140">ENG</text>
        <text x="348" y="258">LIB</text>
        <text x="98" y="290">SCI</text>
        <text x="258" y="310">STU</text>
        <text x="448" y="310">ADM</text>
      </g>
      {/* north arrow and scale bar, as on an architectural plan */}
      <g stroke="rgb(196 214 236 / 0.7)" fill="none" strokeWidth="1.25">
        <path d="M540 520 L552 548 L540 540 L528 548 Z" />
        <line x1="40" y1="548" x2="160" y2="548" />
        <line x1="40" y1="542" x2="40" y2="554" />
        <line x1="100" y1="544" x2="100" y2="552" />
        <line x1="160" y1="542" x2="160" y2="554" />
      </g>
      <g fill="rgb(196 214 236 / 0.7)" fontSize="10" fontFamily="var(--font)">
        <text x="536" y="512">N</text>
        <text x="40" y="572">0</text>
        <text x="148" y="572">100 m</text>
      </g>
    </svg>
  );
}
