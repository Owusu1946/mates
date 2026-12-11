export type CometSample = { x: number; y: number; halfWidth: number };

const END_CAP_STEPS = 6;

function pathPoint(x: number, y: number) {
  return `${x.toFixed(1)} ${y.toFixed(1)}`;
}

function sampleNormals(samples: CometSample[]) {
  const normalX: number[] = [];
  const normalY: number[] = [];
  for (let index = 0; index < samples.length; index++) {
    const previous = samples[Math.max(index - 1, 0)];
    const next = samples[Math.min(index + 1, samples.length - 1)];
    const tangentX = next.x - previous.x;
    const tangentY = next.y - previous.y;
    const tangentLength = Math.hypot(tangentX, tangentY) || 1;
    normalX.push(-tangentY / tangentLength);
    normalY.push(tangentX / tangentLength);
  }
  return { normalX, normalY };
}

// Sample the semicircle: an SVG arc's sweep flag would flip as the comet turns.
function endCap(sample: CometSample, normalX: number, normalY: number, outward: 1 | -1) {
  const tangentX = normalY;
  const tangentY = -normalX;
  const points: string[] = [];
  for (let step = 1; step < END_CAP_STEPS; step++) {
    const angle = (step / END_CAP_STEPS) * Math.PI;
    const normalAmount = outward * Math.cos(angle);
    const tangentAmount = outward * Math.sin(angle);
    points.push(pathPoint(
      sample.x + (normalX * normalAmount + tangentX * tangentAmount) * sample.halfWidth,
      sample.y + (normalY * normalAmount + tangentY * tangentAmount) * sample.halfWidth,
    ));
  }
  return points;
}

// SVG cannot taper strokes; sample a filled outline for the comet head and tail.
export function cometPath(samples: CometSample[], capHead: boolean, capTail: boolean) {
  if (samples.length < 2) return "";
  const { normalX, normalY } = sampleNormals(samples);
  const leftEdge: string[] = [];
  const rightEdge: string[] = [];
  for (let index = 0; index < samples.length; index++) {
    const sample = samples[index];
    leftEdge.push(pathPoint(sample.x + normalX[index] * sample.halfWidth, sample.y + normalY[index] * sample.halfWidth));
    rightEdge.push(pathPoint(sample.x - normalX[index] * sample.halfWidth, sample.y - normalY[index] * sample.halfWidth));
  }

  const lastIndex = samples.length - 1;
  const outline = [rightEdge[0]];
  if (capHead) outline.push(...endCap(samples[0], normalX[0], normalY[0], -1));
  outline.push(...leftEdge);
  if (capTail) outline.push(...endCap(samples[lastIndex], normalX[lastIndex], normalY[lastIndex], 1));
  for (let index = lastIndex; index > 0; index--) outline.push(rightEdge[index]);
  return `M${outline.join("L")}Z`;
}
