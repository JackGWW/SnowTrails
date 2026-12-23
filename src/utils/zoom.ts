/** The scale at which the whole content fits in the viewport, never larger than its own size. */
export function getFitScale(
  contentWidth: number,
  contentHeight: number,
  viewportWidth: number,
  viewportHeight: number
): number {
  if (viewportWidth === 0 || viewportHeight === 0) return 1;
  return Math.min(1, viewportWidth / contentWidth, viewportHeight / contentHeight);
}

/** The scale at which the content covers the whole viewport. */
export function getFillScale(
  contentWidth: number,
  contentHeight: number,
  viewportWidth: number,
  viewportHeight: number
): number {
  if (viewportWidth === 0 || viewportHeight === 0) return 1;
  return Math.max(viewportWidth / contentWidth, viewportHeight / contentHeight);
}

/**
 * Limits how far content can be moved from the centre of the viewport, so that its edge can't be
 * pulled past the viewport's edge. Content smaller than the viewport stays centred.
 */
export function clampOffset(offset: number, contentSize: number, viewportSize: number): number {
  'worklet';
  const limit = Math.max(0, (contentSize - viewportSize) / 2);
  return Math.min(limit, Math.max(-limit, offset));
}
