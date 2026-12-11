/** Rules about what one user sees. */
export const countNamed = (people: { name: string }[], name: string) => people.filter((p) => p.name === name).length;

export const countText = (items: { text: string }[], token: string) => items.filter((i) => i.text.includes(token)).length;

export interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function overlaps(boxes: Box[]): string[] {
  const found: string[] = [];
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      const width = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const height = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (width > 2 && height > 2) found.push(`${a.name} overlaps ${b.name}`);
    }),
  );
  return found;
}
