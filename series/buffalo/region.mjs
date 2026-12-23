// the four western NY counties around the 716, from their census outlines
import { readJSON } from '../shared/files.mjs';

const COUNTIES = readJSON(new URL('./counties.json', import.meta.url));

// a line drawn out from a point inside a ring crosses its edges an odd number of times
function inRing([x, y], ring) {
  let inside = false;
  for (const [i, [x1, y1]] of ring.entries()) {
    const [x2, y2] = ring.at(i - 1);
    if ((y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
}

// the county a tournament was held in, or null for one online or anywhere else. start.gg's own place, never a name or zip
export function inRegion({ isOnline, lat, lng }) {
  if (isOnline || lat == null || lng == null) return null;
  const isIn = ([outer, ...holes]) => inRing([lng, lat], outer) && !holes.some((hole) => inRing([lng, lat], hole));
  const outlinesOf = ({ type, coordinates }) => (type === 'Polygon' ? [coordinates] : coordinates);
  return COUNTIES.features.find(({ geometry }) => outlinesOf(geometry).some(isIn))?.properties.NAME ?? null;
}
