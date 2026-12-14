/** Blend two `#RRGGBB` colours: 0 gives the first, 1 the second. For highlights and shadows drawn from a palette colour. */
export function mix(a: string, b: string, amount: number): string {
  const parse = (hex: string): [number, number, number] => {
    const value = hex.replace('#', '');
    return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)];
  };
  const [ar, ag, ab] = parse(a);
  const [br, bg, bb] = parse(b);
  const t = Math.max(0, Math.min(1, amount));
  const channel = (x: number, y: number) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${channel(ar, br)}${channel(ag, bg)}${channel(ab, bb)}`.toUpperCase();
}
export const lighten = (color: string, amount: number): string => mix(color, '#FFFFFF', amount);
export const darken = (color: string, amount: number): string => mix(color, '#000000', amount);
