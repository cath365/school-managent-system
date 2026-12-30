/* The school bus, drawn: from above for the map (it turns the way the bus drives, so its front is up here), from the side for the cards. */
export const BUS_TOP = `<svg viewBox="0 0 44 92" aria-hidden="true">
<defs><linearGradient id="bt-body" x1="0" x2="1"><stop offset="0" stop-color="#e9a100"/><stop offset=".18" stop-color="#ffc62b"/><stop offset=".5" stop-color="#ffd95e"/><stop offset=".82" stop-color="#ffc62b"/><stop offset="1" stop-color="#e09600"/></linearGradient>
<linearGradient id="bt-glass" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#5b7c99"/><stop offset="1" stop-color="#1c2b3a"/></linearGradient></defs>
<g fill="#1d2430"><rect x="2.5" y="13" width="5" height="13" rx="2"/><rect x="36.500" y="13" width="5" height="13" rx="2"/><rect x="2.500" y="66" width="5" height="14" rx="2"/><rect x="36.500" y="66" width="5" height="14" rx="2"/></g>
<path d="M4.500 24.500 1 21.500M39.500 24.500 43 21.500" stroke="#1d2430" stroke-width="2.400" stroke-linecap="round"/>
<path d="M10.500 6Q11.500 2 17 2h10q5.500 0 6.500 4l1.500 14h3a2 2 0 0 1 2 2v62a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V22a2 2 0 0 1 2-2h3z" fill="url(#bt-body)" stroke="#8a5a00" stroke-width="1"/>
<path d="M16 4.500h12l1.500 13h-15z" fill="#ffe28a" opacity=".75"/><path d="M22 4.500v13" stroke="#d99a00" stroke-width="1"/>
<path d="M12 3.800l3.500-.8M32 3.800l-3.500-.8" stroke="#fff" stroke-width="2.600" stroke-linecap="round"/>
<path d="M7 22.500q15-4.500 30 0l-2.200 7q-12.800-2.500-25.600 0z" fill="url(#bt-glass)"/><path d="M10 24q5-1.500 9-1.700l-1.500 4.600q-3.500.2-6.500.8z" fill="#fff" opacity=".35"/>
<rect x="8" y="32" width="28" height="50" rx="3" fill="#ffd34a" stroke="#d99a00" stroke-width=".8"/>
<path d="M12.500 34v46M31.500 34v46" stroke="#e7ae1c" stroke-width="1"/>
<rect x="15.500" y="38" width="13" height="9" rx="1.800" fill="#fff6d6" stroke="#d99a00" stroke-width=".8"/><rect x="15.500" y="66" width="13" height="9" rx="1.800" fill="#fff6d6" stroke="#d99a00" stroke-width=".8"/>
<path d="M4.600 34v46M39.400 34v46" stroke="#1d2430" stroke-width="1.800"/>
<path d="M22 51.500l5 5.500h-3v5h-4v-5h-3z" fill="#1d2430" opacity=".75"/>
<rect x="9" y="84" width="26" height="2.600" rx="1.300" fill="#1c2b3a"/><path d="M6.500 87.500h4M33.500 87.500h4" stroke="#e5342b" stroke-width="2.600" stroke-linecap="round"/>
</svg>`;
export function BusSide({ size = 54 }: { size?: number }) {
  return <svg className="bus-side" viewBox="0 0 96 52" width={size} height={(size * 52) / 96} aria-hidden="true">
    <path d="M6 8a5 5 0 0 1 5-5h58a5 5 0 0 1 5 4l3 13 11 3a5 5 0 0 1 4 5v11a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3z" fill="#ffc62b" stroke="#a86f00" strokeWidth="1.2" />
    <g fill="#2b4257"><rect x="11" y="9" width="11" height="10" rx="1.6" /><rect x="25" y="9" width="11" height="10" rx="1.6" /><rect x="39" y="9" width="11" height="10" rx="1.6" /><rect x="53" y="9" width="8" height="10" rx="1.6" /><path d="M64.500 9h4.300a2 2 0 0 1 2 1.500L73 19h-8.500z" /></g>
    <g fill="#fff" opacity=".35"><path d="M13 18l5-8h3l-5 8zM27 18l5-8h3l-5 8zM41 18l5-8h3l-5 8z" /></g>
    <path d="M6 25h84M6 31h84" stroke="#1d2430" strokeWidth="1.8" /><rect x="63" y="21" width="9" height="20" rx="1.4" fill="none" stroke="#a86f00" strokeWidth="1.200" />
    <circle cx="90" cy="33" r="2.200" fill="#fff3c4" stroke="#a86f00" strokeWidth=".6" /><rect x="5.200" y="33" width="2.600" height="5" rx="1" fill="#e5342b" />
    <g><circle cx="23" cy="42" r="7.500" fill="#1d2430" /><circle cx="23" cy="42" r="3.200" fill="#cfd6de" /><circle cx="78" cy="42" r="7.500" fill="#1d2430" /><circle cx="78" cy="42" r="3.200" fill="#cfd6de" /></g>
  </svg>;
}
