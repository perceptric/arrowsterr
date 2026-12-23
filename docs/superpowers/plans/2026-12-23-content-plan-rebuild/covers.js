// Hairline covers for pieces with no featured image: [name, thin lines, one highlighted line].
const n0 = (x) => Math.round(x * 10) / 10;
const pl = (pts, close) => 'M' + pts.map(([x, y]) => n0(x) + ' ' + n0(y)).join('L') + (close ? 'z' : '');
const rng = (a, b, s) => { const o = []; for (let x = a; x <= b + 1e-9; x += s) o.push(x); return o; };
const ring = (x, y, r) => `M${n0(x - r)} ${n0(y)}a${n0(r)} ${n0(r)} 0 1 0 ${n0(2 * r)} 0a${n0(r)} ${n0(r)} 0 1 0 ${n0(-2 * r)} 0z`;
const oval = (x, y, a, b, t) => pl(rng(0, 350, 10).map((d) => { const r = d * Math.PI / 180, u = a * Math.cos(r), v = b * Math.sin(r); return [x + u * Math.cos(t) - v * Math.sin(t), y + u * Math.sin(t) + v * Math.cos(t)]; }), true);
const curve = (f) => pl(rng(-4, 244, 4).map((x) => [x, f(x)]));
const pol = (x, y, r, k, t) => pl(Array.from({ length: k }, (_, i) => [x + r * Math.cos(t + i * 2 * Math.PI / k), y + r * Math.sin(t + i * 2 * Math.PI / k)]), true);
const all = (xs, f) => xs.map(f).join('');
const HAIR = (() => {
  const blob = (r) => pl(rng(0, 354, 6).map((d) => { const a = d * Math.PI / 180, q = r * (1 + 0.16 * Math.sin(3 * a + 0.6) + 0.09 * Math.sin(5 * a + r / 30)); return [124 + q * 1.35 * Math.cos(a), 50 + q * Math.sin(a)]; }), true);
  const wave = (i) => curve((x) => 50 + (i - 7) * 8 + (3 + 5 * Math.sin(i / 2.4)) * Math.sin(x / 19 + i / 3));
  const ribbon = (i) => curve((x) => 50 + 9 * Math.sin(x / 30) + (i - 8) * 5.4 * Math.cos((x - 120) / 44));
  const hill = (i) => curve((x) => 22 + i * 8 - 26 * Math.exp(-(((x - 120 - 34 * Math.sin(i * 1.7)) / 17) ** 2)) * (0.45 + 0.4 * Math.abs(Math.sin(i * 2.3))) - 10 * Math.exp(-(((x - 60 - i * 13) / 20) ** 2)));
  const twist = (i) => pol(120, 50, 10 + i * 9, 4, Math.PI / 4 + i * 0.09);
  const stair = (o) => pl(rng(-8, 20, 1).flatMap((k) => [[k * 18 + o, 118 - k * 12 + o], [k * 18 + 18 + o, 118 - k * 12 + o]]));
  const scale = (x, y) => all([6, 12, 18], (r) => `M${x - r} ${y}a${r} ${r} 0 0 1 ${2 * r} 0`);
  const node = (i, j) => [i * 30 + 9 * Math.sin(i * 5 + j * 3), j * 25 + 7 * Math.cos(i * 3 + j * 7)];
  const petal = (x, y, f) => f ? `M${x} ${y}a24 24 0 0 1 24 24a24 24 0 0 1-24-24z` : `M${x + 24} ${y}a24 24 0 0 1-24 24a24 24 0 0 1 24-24z`;
  const h3 = Math.sqrt(3);
  return [
    ['Orbits', all(rng(8, 136, 8), (r) => ring(120, 50, r)), ring(120, 50, 24) + ring(137, 33, 3)],
    ['Waves', all(rng(0, 14, 1), wave), wave(7)],
    ['Contours', all(rng(7, 105, 7), blob), blob(21)],
    ['Sunrise', all(rng(10, 60, 10), (r) => `M${120 - r} 76a${r} ${r} 0 0 1 ${2 * r} 0`) + all(rng(9, 171, 9), (d) => { const a = d * Math.PI / 180; return pl([[120 - 66 * Math.cos(a), 76 - 66 * Math.sin(a)], [120 - 170 * Math.cos(a), 76 - 170 * Math.sin(a)]]); }) + 'M-4 84H244M-4 92H244', 'M90 76a30 30 0 0 1 60 0M-4 76H244'],
    ['Rays', all(rng(0, 355, 7.5), (d) => { const a = d * Math.PI / 180, s = d % 15 ? 34 : 16; return pl([[120 + s * Math.cos(a), 50 + s * Math.sin(a)], [120 + 150 * Math.cos(a), 50 + 150 * Math.sin(a)]]); }), ring(120, 50, 10)],
    ['Horizon', all(rng(-16, 16, 1), (i) => pl([[120 + i * 6, 46], [120 + i * 40, 104]])) + all([50, 55, 62, 71, 83, 98], (y) => `M-4 ${y}H244`), ring(120, 28, 13) + 'M-4 46H244'],
    ['Globe', all([13, 26], (a) => oval(120, 50, a, 40, 0)) + all([-28, -14, 14, 28], (d) => { const w = Math.sqrt(1600 - d * d); return pl([[120 - w, 50 + d], [120 + w, 50 + d]]); }) + 'M120 10V90M-4 50H80M160 50H244' + all([52, 64, 78, 94, 112], (r) => ring(120, 50, r)), ring(120, 50, 40) + 'M80 50H160'],
    ['Scales', all(rng(0, 6, 1), (j) => all(rng(-1, 7, 1), (i) => scale(i * 36 + (j % 2 ? 18 : 0) + 12, j * 18 + 4))), scale(120, 58)],
    ['Echo', all(rng(7, 126, 7), (r) => ring(94, 50, r) + ring(146, 50, r)), ring(94, 50, 28) + ring(146, 50, 28)],
    ['Cubes', all(rng(-7, 7, 1), (i) => `M${n0(120 + i * 10 * h3)} -4V104`) + all(rng(-7, 7, 1), (i) => pl([[-4, 50 + i * 20 - 124 / h3], [244, 50 + i * 20 + 124 / h3]]) + pl([[-4, 50 + i * 20 + 124 / h3], [244, 50 + i * 20 - 124 / h3]])), pol(120, 50, 20, 6, Math.PI / 6) + pl([[120, 50], [120, 70]]) + pl([[120, 50], [120 - 10 * h3, 40]]) + pl([[120, 50], [120 + 10 * h3, 40]])],
    ['Twist', all(rng(0, 18, 1), twist), twist(2)],
    ['Bloom', all(rng(0, 11, 1), (i) => oval(120, 50, 92, 24, i * Math.PI / 12)), oval(120, 50, 92, 24, 0) + ring(120, 50, 24)],
    ['Steps', all(rng(-16, 16, 1), (i) => stair(i * 6)), stair(0)],
    ['Ribbon', all(rng(0, 16, 1), ribbon), ribbon(0) + ribbon(16)],
    ['Links', all(rng(-1, 8, 1), (i) => all(rng(0, 4, 1), (j) => pl([node(i, j), node(i + 1, j)]) + pl([node(i, j), node(i, j + 1)]) + ((i + j) % 2 ? pl([node(i, j), node(i + 1, j + 1)]) : '') + ring(...node(i, j), 2))), pl([node(3, 1), node(4, 1), node(4, 2), node(5, 3)]) + ring(...node(4, 2), 4)],
    ['Hills', all(rng(0, 10, 1), hill), hill(4)],
    ['Honeycomb', all(rng(-1, 12, 1), (i) => all(rng(-1, 6, 1), (j) => pol(120 + (i - 6) * 21, 50 + (j - 3) * 14 * h3 + (i % 2 ? 7 * h3 : 0), 14, 6, 0))), pol(120, 50, 14, 6, 0) + pol(141, 50 + 7 * h3 - 14 * h3, 14, 6, 0)],
    ['Pleats', all(rng(-1, 3, 1), (k) => all(rng(0, 11, 1), (i) => `M${n0(k * 80 + 40 - 40 * Math.cos(i * Math.PI / 12))} -4V104`)), 'M120 -4V104M80 -4V104M160 -4V104'],
    ['Plates', all(rng(0, 14, 1), (i) => ring(i * 18 - 6, 50, 34)), ring(120, 50, 34)],
    ['Petals', all(rng(0, 10, 1), (i) => all(rng(0, 4, 1), (j) => petal(i * 24, j * 24 + 2, (i + j) % 2 === 1))), petal(96, 26, true) + petal(120, 26, false) + petal(96, 50, false) + petal(120, 50, true)]
  ];
})();
