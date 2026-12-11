import type { AreaShape, GeoPoint } from '@cockpit/protocol';

export function areaCentre(area: AreaShape): GeoPoint {
  if (area.shape === 'circle') return area.center;
  const n = area.points.length;
  return {
    lat: area.points.reduce((s, p) => s + p.lat, 0) / n,
    lon: area.points.reduce((s, p) => s + p.lon, 0) / n,
  };
}
