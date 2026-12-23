const toChannels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** A #rrggbb colour part of the way from one to another, where `amount` is from 0 to 1. */
export function mixColors(from: string, to: string, amount: number): string {
  const end = toChannels(to);
  const mixed = toChannels(from).map((channel, i) => {
    const value = Math.round(channel + (end[i]! - channel) * amount);
    return value.toString(16).padStart(2, '0');
  });
  return `#${mixed.join('')}`;
}

/** Whether dark marks show up better than white ones on a #rrggbb colour. */
export function isLightColor(hex: string): boolean {
  const [r, g, b] = toChannels(hex).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  // White has a contrast of less than 3 to 1 with anything lighter than this.
  return luminance > 0.3;
}
