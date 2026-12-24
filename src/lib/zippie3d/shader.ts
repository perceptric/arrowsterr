// Zippie in 3D, as one small WebGL program. Every pixel walks forward from the eye until it meets him; what he's made
// of is a handful of rounded solids (map). No models, textures or libraries to load.

import { BELLY, BODY, CHEEK, EYE, EYE_SIZE, frontAt, GROUND, MOUTH, PUPIL, ROUND, SPARK, THIN, TIE, WIDE } from "./shape.ts";

const f = (n: number) => n.toFixed(3);
const v2 = (p: readonly [number, number]) => `vec2(${f(p[0])}, ${f(p[1])})`;
const rgb = (hex: string) => `vec3(${[1, 3, 5].map((i) => f(parseInt(hex.slice(i, i + 2), 16) / 255)).join(", ")})`;

/** How many units of his box the picture is tall, and the unit in its middle. */
export const VIEW = { tall: 152, y: 2 };

export const VERTEX = `attribute vec2 at; void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

export const FRAGMENT = `
precision highp float;
uniform vec2 size;     // the picture, in pixels
uniform vec2 turn;     // left and right, up and down, in radians
uniform vec2 look;     // where his pupils are
uniform float blink;   // 1 is open
uniform float up;      // how high he is off the ground
uniform float squash;  // how much he gives when he lands
uniform float whirl;   // his spark's turn
uniform float smile;   // 0 is his usual smile, 1 is a wide one

const float FAR = 460.0;

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float outline(vec2 p) {
  vec2 v[6];
  ${BODY.map((p, i) => `v[${i}] = ${v2(p)};`).join(" ")}
  float near = 1e6, side = 1.0;
  vec2 b = v[5];
  for (int i = 0; i < 6; i++) {
    vec2 a = v[i], e = b - a, w = p - a;
    vec2 q = w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0);
    near = min(near, dot(q, q));
    bool c1 = p.y >= a.y, c2 = p.y < b.y, c3 = e.x * w.y > e.y * w.x;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) side = -side;
    b = a;
  }
  return side * sqrt(near);
}

// A flat shape pushed out to a plate, with round edges.
float push(float flat2, float half_, float r) {
  vec2 w = vec2(flat2, half_);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - r;
}

float bodyAt(vec3 p) {
  vec2 w = vec2(p.x, p.y - ${f(WIDE[1])}) / vec2(${f(WIDE[0])}, ${f(WIDE[2])});
  return push(outline(p.xy), abs(p.z) - ${f(THIN)} - ${f(BELLY)} * exp(-dot(w, w)), ${f(ROUND)}) * 0.88;
}

float eyeAt(vec3 p) {
  vec3 r = vec3(${v2(EYE_SIZE)}, 4.6);
  r.y *= max(blink, 0.12);
  vec3 q = vec3(abs(p.x), p.yz) - vec3(${v2(EYE)}, ${f(frontAt(EYE) - 1.6)});
  float k = length(q / r);
  return k * (k - 1.0) / max(length(q / (r * r)), 1e-4);
}

vec2 tieAt(vec3 p) {
  vec3 q = (p - vec3(${v2(TIE)}, ${f(frontAt(TIE) + 1.4)})) / 1.16;
  q.x = abs(q.x);
  // Each side of the bow is a wedge that opens away from the knot.
  float wedge = max(max(q.x - 9.4, -q.x), dot(vec2(-0.44, 0.9), vec2(q.x, abs(q.y))) - 0.25);
  float bow = push(wedge, abs(q.z) - 0.5 - q.x * 0.12, 1.3) * 0.9;
  vec3 k = abs(q) - vec3(1.5, 1.6, 1.8);
  float knot = length(max(k, 0.0)) + min(max(k.x, max(k.y, k.z)), 0.0) - 1.4;
  return vec2(bow, knot) * 1.16;
}

float sparkAt(vec3 p) {
  vec3 q = p - vec3(${v2(SPARK)}, 0.0);
  float far = length(q) - 13.0;
  if (far > 6.0) return far;
  q.xz = rot(whirl) * q.xz;
  vec2 a = abs(q.xy);
  // Four round bites out of a square leave a star with four points.
  float d = max(8.9 - length(a - 9.9), max(a.x, a.y) - 9.6);
  return push(d, abs(q.z) - 0.4 + min(d, 0.0) * 0.75, 1.1) * 0.8;
}

float map(vec3 p) {
  p.y -= up;
  p.y = (p.y + 48.0) * (1.0 + squash) - 48.0;
  p.xz *= 1.0 - squash * 0.5;
  vec2 t = tieAt(p);
  return min(min(bodyAt(p), eyeAt(p)), min(min(t.x, t.y), sparkAt(p)));
}

vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.12, -0.12);
  return normalize(e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx));
}

// What the solid at p is painted with, and how shiny it is.
vec4 paint(vec3 p, float soft) {
  p.y -= up;
  p.y = (p.y + 48.0) * (1.0 + squash) - 48.0;
  p.xz *= 1.0 - squash * 0.5;
  float body = bodyAt(p), eye = eyeAt(p), spark = sparkAt(p);
  vec2 t = tieAt(p);
  float least = min(min(body, eye), min(min(t.x, t.y), spark));
  if (least == spark) return vec4(mix(${rgb("#F7A90C")}, ${rgb("#FFDD7A")}, smoothstep(-8.0, 8.0, p.y - ${f(SPARK[1])})), 0.7);
  if (least == t.x) return vec4(${rgb("#FFC53D")}, 0.45);
  if (least == t.y) return vec4(${rgb("#F5A70A")}, 0.45);
  vec3 dark = ${rgb("#0B1B3F")};
  if (least == eye) {
    vec2 q = vec2(p.x - sign(p.x) * ${f(EYE[0])}, (p.y - ${f(EYE[1])}) / max(blink, 0.12)) - look;
    float pupil = 1.0 - smoothstep(-soft, soft, length(q + vec2(0.0, 1.0)) - ${f(PUPIL)});
    float shine = 1.0 - smoothstep(-soft, soft, length(q - vec2(1.7, 1.0)) - 1.6);
    return vec4(mix(mix(vec3(1.0), dark, pupil), vec3(1.0), shine), 1.0);
  }
  vec3 c = mix(${rgb("#0A48BC")}, ${rgb("#3F80F6")}, smoothstep(-38.0, 42.0, p.y));
  if (p.z > 0.0) {
    vec2 k = (vec2(abs(p.x), p.y) - ${v2(CHEEK)}) / vec2(4.8, 2.9);
    c = mix(c, ${rgb("#FF8FA3")}, 0.62 * (1.0 - smoothstep(0.55, 1.15, length(k))));
    vec2 m = p.xy - ${v2(MOUTH)};
    float bend = m.x * m.x * 0.083 - 2.5;
    float line = abs(m.y - bend) / sqrt(1.0 + m.x * m.x * 0.0276) - 1.25;
    float calm = max(line, abs(m.x) - 5.8);
    float wide = max(max(m.y - 1.0, (m.x * m.x * 0.13 - 6.4) - m.y), abs(m.x) - 7.5);
    c = mix(c, dark, 1.0 - smoothstep(-soft, soft, mix(calm, wide, smile)));
  }
  return vec4(c, 0.5);
}

void main() {
  float unit = ${f(VIEW.tall)} / size.y;
  vec2 at = (gl_FragCoord.xy - 0.5 * size) * unit + vec2(0.0, ${f(VIEW.y)});
  mat2 yaw = rot(-turn.x), pitch = rot(turn.y);
  vec3 from = vec3(0.0, ${f(VIEW.y)}, FAR), dir = normalize(vec3(at, 0.0) - from);
  from.yz = pitch * from.yz; dir.yz = pitch * dir.yz;
  from.xz = yaw * from.xz; dir.xz = yaw * dir.xz;

  float t = FAR - 78.0, near = 1e6;
  bool met = false;
  for (int i = 0; i < 72; i++) {
    float d = map(from + dir * t);
    near = min(near, d);
    if (d < 0.05) { met = true; break; }
    t += d;
    if (t > FAR + 78.0) break;
  }

  // The shadow he stands on gets smaller and lighter as he leaves the ground.
  vec2 g = (at - ${v2(GROUND)}) / (vec2(37.0, 5.4) * (1.0 - up * 0.012));
  vec4 color = vec4(0.043, 0.106, 0.247, 0.17 * (1.0 - up * 0.02) * (1.0 - smoothstep(0.15, 1.0, length(g))));
  color.rgb *= color.a;

  float cover = met ? 1.0 : 1.0 - smoothstep(0.0, unit * 1.2, near);
  if (cover > 0.0) {
    vec3 p = from + dir * min(t, FAR + 78.0);
    if (!met) { t = FAR; p = from + dir * t; }
    vec3 n = normalAt(p);
    vec4 m = paint(p, unit * 0.9);
    // The lights stay put while he turns.
    vec3 key = normalize(vec3(-0.5, 0.75, 0.75)), fill = normalize(vec3(0.8, 0.1, 0.5));
    key.yz = pitch * key.yz; key.xz = yaw * key.xz;
    fill.yz = pitch * fill.yz; fill.xz = yaw * fill.xz;
    float lit = max(dot(n, key) * 0.6 + 0.4, 0.0);
    float side = max(dot(n, fill), 0.0);
    // Close corners, such as under his bow tie, get less light.
    float open_ = clamp(0.4 + map(p + n * 4.0) / 6.5, 0.0, 1.0);
    vec3 c = m.rgb * (0.5 + 0.62 * lit + 0.14 * side) * mix(0.72, 1.0, open_);
    float rim = pow(1.0 - max(dot(n, -dir), 0.0), 3.0);
    c += vec3(0.42, 0.6, 1.0) * rim * 0.32 * (0.35 + lit);
    vec3 h = normalize(key - dir);
    float s = max(dot(n, h), 0.0);
    c += m.a * (0.5 * pow(s, 70.0) + 0.16 * pow(s, 12.0));
    c = clamp(c, 0.0, 1.0);
    color = vec4(c, 1.0) * cover + color * (1.0 - cover);
  }
  gl_FragColor = color;
}`;
