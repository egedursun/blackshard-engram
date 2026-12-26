export type Access = { front: number; doors: number };

export const ACCESS_FRONT = 0.8;
export const ACCESS_SLACK = 0.01;

export const OPEN_FRONT: Access = { front: ACCESS_FRONT, doors: 0 };

export function hinged(doors: number): Access {
  return { front: ACCESS_FRONT, doors };
}

export function accessDepth(a: Access, width: number): number {
  return Math.max(a.front, a.doors > 0 ? width / a.doors : 0);
}
