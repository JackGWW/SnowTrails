/**
 * Draws the hill that shows while the map loads (src/components/loading/contours.json). It is made
 * up, not the real hill: the first line follows the outline of the snowshoe on the splash screen,
 * and further out they loosen into a hill with a smaller knoll above it. Run it again after
 * changing it, or after changing assets/logo/splashLogo.svg:
 *
 *   node scripts/build_loading_contours.mjs
 *
 * Coordinates are in points from the middle of the screen, on a 390 x 844 phone.
 */
import fs from 'node:fs';
import path from 'node:path';

const OUTPUT = path.resolve(import.meta.dirname, '../src/components/loading/contours.json');

/** How far down the hill each line is, from the snowshoe out. The gaps grow, so it flattens out. */
const LEVELS = [15, 51, 95, 147, 210, 286];

/** Where the outline is in splashLogo.svg, which is shown 180 points wide. */
const LOGO = { scale: (1.3 * 180) / 1024, angle: (24 * Math.PI) / 180, top: -19 };
/** The outline's right side from the toe to the tail, as Bézier curves. The left mirrors it. */
const LOGO_CURVES = [
  [
    [0, -392],
    [104, -392],
    [182, -300],
    [182, -176],
  ],
  [
    [182, -176],
    [182, -16],
    [44, 160],
    [44, 386],
  ],
  [
    [44, 386],
    [44, 410.3],
    [24.3, 430],
    [0, 430],
  ],
];
const POINTS_PER_CURVE = 60;

const CELL = 7;
const GRID = { x: -756, y: -842, columns: 226, rows: 246 };
/** Roughly the distance between the points of a finished line. Longer is smoother. */
const POINT_SPACING = 30;
const MIN_LINE_POINTS = 12;

function bezierAt(points, t) {
  const weights = [(1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3];
  return [0, 1].map((axis) =>
    weights.reduce((sum, weight, i) => sum + weight * points[i][axis], 0)
  );
}

function getLogoOutline() {
  const right = LOGO_CURVES.flatMap((curve) =>
    Array.from({ length: POINTS_PER_CURVE }, (_, i) => bezierAt(curve, i / POINTS_PER_CURVE))
  );
  const left = right.slice(1).map(([x, y]) => [-x, y]);
  const cos = Math.cos(LOGO.angle) * LOGO.scale;
  const sin = Math.sin(LOGO.angle) * LOGO.scale;
  return [...right, [0, 430], ...left.reverse()].map(([x, y]) => [
    x * cos - (y + LOGO.top) * sin,
    x * sin + (y + LOGO.top) * cos,
  ]);
}

const outline = getLogoOutline();

/** How far outside the snowshoe a point is, or a negative number inside it. */
function distanceFromLogo(x, y) {
  let distance = Infinity;
  let isInside = false;
  outline.forEach(([ax, ay], i) => {
    const [bx, by] = outline[(i + 1) % outline.length];
    const [dx, dy] = [bx - ax, by - ay];
    const t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
    const along = Math.min(1, Math.max(0, t));
    distance = Math.min(distance, Math.hypot(x - ax - along * dx, y - ay - along * dy));
    if (ay > y !== by > y && x < (dx * (y - ay)) / dy + ax) isInside = !isInside;
  });
  return isInside ? -distance : distance;
}

/** How far down the hill a point is. */
function depthAt(x, y) {
  const distance = distanceFromLogo(x, y);
  const angle = Math.atan2(y, x);
  const shape =
    -0.2 * Math.cos(angle - 2.35) +
    0.13 * Math.cos(2 * angle - 1) +
    0.09 * Math.cos(3 * angle + 0.7) +
    0.03 * Math.cos(5 * angle + 0.2);
  // Close to the snowshoe the lines keep its shape.
  const amount = Math.min(1, Math.max(0, (distance - 14) / 150));
  const summit = distance / (1 + amount * shape);

  const knollAngle = Math.atan2(y + 312, x - 120);
  const knoll =
    (Math.hypot(x - 120, y + 312) / (1 + 0.1 * Math.cos(2 * knollAngle - 0.8))) * 1.1 + 170;
  // A smooth minimum, so that the two run into each other without a crease.
  const softness = 38;
  return -softness * Math.log(Math.exp(-summit / softness) + Math.exp(-knoll / softness));
}

const depths = Array.from({ length: GRID.rows }, (_, row) =>
  Array.from({ length: GRID.columns }, (_, column) =>
    depthAt(GRID.x + column * CELL, GRID.y + row * CELL)
  )
);

const keyOf = ([x, y]) => `${x.toFixed(3)},${y.toFixed(3)}`;

/** Traces the closed lines at one level, with marching squares. */
function traceLines(level) {
  const depthOf = ([column, row]) => depths[row][column];
  const crossing = (a, b) => {
    const t = (level - depthOf(a)) / (depthOf(b) - depthOf(a));
    return [GRID.x + (a[0] + (b[0] - a[0]) * t) * CELL, GRID.y + (a[1] + (b[1] - a[1]) * t) * CELL];
  };

  const segments = [];
  for (let row = 0; row < GRID.rows - 1; row++) {
    for (let column = 0; column < GRID.columns - 1; column++) {
      const corners = [
        [column, row],
        [column + 1, row],
        [column + 1, row + 1],
        [column, row + 1],
      ];
      const crossings = [];
      corners.forEach((corner, i) => {
        const next = corners[(i + 1) % 4];
        if (depthOf(corner) > level === depthOf(next) > level) return;
        // Always from the same end, so that both cells on an edge get exactly the same point.
        const isForwards = corner[0] + corner[1] < next[0] + next[1];
        crossings.push(isForwards ? crossing(corner, next) : crossing(next, corner));
      });
      for (let i = 0; i + 1 < crossings.length; i += 2) {
        segments.push([crossings[i], crossings[i + 1]]);
      }
    }
  }

  const byPoint = Map.groupBy(
    segments.flatMap((segment) => segment.map((point) => ({ segment, key: keyOf(point) }))),
    ({ key }) => key
  );
  const used = new Set();
  const lines = [];
  for (const first of segments) {
    if (used.has(first)) continue;
    used.add(first);
    const line = [...first];
    for (;;) {
      const end = keyOf(line.at(-1));
      const next = byPoint.get(end).find(({ segment }) => !used.has(segment))?.segment;
      if (!next) break;
      used.add(next);
      line.push(keyOf(next[0]) === end ? next[1] : next[0]);
    }
    if (keyOf(line[0]) !== keyOf(line.at(-1))) throw new Error(`Level ${level} leaves the grid`);
    if (line.length > MIN_LINE_POINTS) lines.push(line.slice(0, -1));
  }
  return lines;
}

/** Evenly spaced points along a closed line. */
function resample(line) {
  const lengths = line.map((point, i) => {
    const next = line[(i + 1) % line.length];
    return Math.hypot(next[0] - point[0], next[1] - point[1]);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  const count = Math.max(MIN_LINE_POINTS, Math.round(total / POINT_SPACING));
  const points = [];
  let walked = 0;
  line.forEach((point, i) => {
    const next = line[(i + 1) % line.length];
    while (points.length < count && (points.length * total) / count <= walked + lengths[i]) {
      const t = lengths[i] ? ((points.length * total) / count - walked) / lengths[i] : 0;
      points.push([point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]);
    }
    walked += lengths[i];
  });
  return points;
}

const format = (point) => point.map((value) => Number(value.toFixed(1))).join(' ');
const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** A smooth closed curve that uses the points as handles. */
function toPath(points) {
  const curves = points.map((point, i) => {
    const next = points[(i + 1) % points.length];
    return `Q${format(point)} ${format(middle(point, next))}`;
  });
  return `M${format(middle(points.at(-1), points[0]))}${curves.join('')}Z`;
}

const contours = LEVELS.map((level) => {
  const lines = traceLines(level).map(resample);
  const xs = lines.flat().map(([x]) => x);
  const ys = lines.flat().map(([, y]) => y);
  return {
    path: lines.map(toPath).join(''),
    left: Math.floor(Math.min(...xs)),
    top: Math.floor(Math.min(...ys)),
    right: Math.ceil(Math.max(...xs)),
    bottom: Math.ceil(Math.max(...ys)),
  };
});

fs.writeFileSync(OUTPUT, `${JSON.stringify(contours, null, 1)}\n`);
console.log(`Wrote ${contours.length} lines to ${path.relative(process.cwd(), OUTPUT)}`);
