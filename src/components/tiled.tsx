type Box = [x: number, y: number, width: number, height: number];
/** Repeats a drawing (<g id={of}> in defs) over a box. An SVG pattern is turned into a huge picture when printed,
    4 MB on every certificate; this stays lines, so a whole graduation prints. Cells hidden under the hole are left out. */
export function Tiled({ of, clip, size: [w, h], from: [x0, y0], box: [x, y, bw, bh], to, hole }: { of: string; clip: string; size: [number, number]; from: [number, number]; box: Box; to?: string; hole?: Box }) {
  const cells: [number, number][] = []; const start = (a: number, b: number, n: number) => b + Math.floor((a - b) / n + 1e-6) * n;
  for (let j = start(y, y0, h); j < y + bh - 1e-6; j += h) for (let i = start(x, x0, w); i < x + bw - 1e-6; i += w) if (!hole || i < hole[0] || j < hole[1] || i + w > hole[0] + hole[2] || j + h > hole[1] + hole[3]) cells.push([Math.round(i * 100) / 100, Math.round(j * 100) / 100]);
  return <g transform={to}><clipPath id={clip}><rect x={x} y={y} width={bw} height={bh} /></clipPath><g clipPath={`url(#${clip})`}>{cells.map(([i, j]) => <use key={`${i} ${j}`} href={`#${of}`} x={i} y={j} />)}</g></g>;
}
