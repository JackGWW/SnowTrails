/** Whether dark marks show up better than white ones on a #rrggbb colour. */
export function isLightColor(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  // White has a contrast of less than 3 to 1 with anything lighter than this.
  return luminance > 0.3;
}
