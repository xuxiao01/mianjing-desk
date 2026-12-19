// The statistics rings have a flat palette independent of the gradient allocation editor.
export const statsColors = [
  '#516bcd',
  '#249f92',
  '#e79052',
  '#996dc4',
  '#c36179',
  '#769449',
  '#3989af',
  '#ae8254',
];

const outer = 118;
const inner = 69;
export const ringWidth = outer - inner;
export const ringRadius = (outer + inner) / 2;

function point(radius: number, radians: number) {
  return [radius * Math.sin(radians), -radius * Math.cos(radians)].join(' ');
}

export function statsSector(start: number, end: number) {
  // Equal linear spacing at both edges. Scale the cut and corner down for tiny shares.
  const innerLength = (end - start) * inner;
  const gap = Math.min(1.2, innerLength / 6);
  const corner = Math.min(1.3, (innerLength - 2 * gap) / 3);
  const a = start + gap / outer;
  const b = end - gap / outer;
  const c = start + gap / inner;
  const d = end - gap / inner;
  const ro = corner / outer;
  const ri = corner / inner;
  return [
    'M',
    point(outer, a + ro),
    'A',
    outer,
    outer,
    0,
    Number(b - a - 2 * ro > Math.PI),
    1,
    point(outer, b - ro),
    'Q',
    point(outer, b),
    point(outer - corner, b),
    'L',
    point(inner + corner, d),
    'Q',
    point(inner, d),
    point(inner, d - ri),
    'A',
    inner,
    inner,
    0,
    Number(d - c - 2 * ri > Math.PI),
    0,
    point(inner, c + ri),
    'Q',
    point(inner, c),
    point(inner + corner, c),
    'L',
    point(outer - corner, a),
    'Q',
    point(outer, a),
    point(outer, a + ro),
    'Z',
  ].join(' ');
}
