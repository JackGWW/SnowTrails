/** Blue means "you": your location, your routes and the main action. Trails have their own colours. */
export const colors = {
  blue: '#1467C8',
  bluePressed: '#0F55A8',
  /** The splash screen's background in app.json. The loading screen carries on from it. */
  splash: '#1254A8',
  splashDeep: '#0E4590',
  /** Fresh snow, which the loading screen turns into before it clears. */
  splashSnow: '#DDE9F6',
  ink: '#13293D',
  /** Longer passages of text. */
  body: '#3B4F60',
  /** Labels and other secondary text. */
  slate: '#566878',
  faint: '#8496A5',
  outline: '#A9B8C5',
  line: '#DCE5EC',
  frost: '#EDF3F8',
  frostPressed: '#DCE7F0',
  woods: '#DDE9E6',
  white: '#FFFFFF',
  red: '#CF2F2B',
  /** For small things on `splash` or black, where `red` is too dark to see. */
  redOnDark: '#FF7A73',
  green: '#2E8B57',
  scrim: 'rgba(19, 41, 61, 0.34)',
  /** Drawn around the finger tap in the introduction. */
  tapRing: 'rgba(255, 255, 255, 0.45)',
} as const;

/** National Park, for titles, buttons and figures. Everything else uses the system font. */
export const fonts = {
  bold: 'NationalPark-Bold',
  extraBold: 'NationalPark-ExtraBold',
} as const;

export const shadows = {
  /** Buttons and other small things over the map. */
  floating: '0 1px 2px rgba(19, 41, 61, 0.10), 0 6px 18px rgba(19, 41, 61, 0.14)',
  callout: '0 8px 28px rgba(19, 41, 61, 0.28)',
  sheet: '0 -4px 24px rgba(19, 41, 61, 0.14)',
} as const;

export const SHEET_RADIUS = 22;
/** Space between the edge of the screen and what floats over the map. */
export const SCREEN_MARGIN = 16;
/** Between the status bar and what floats at the top of the screen. */
export const TOP_MARGIN = 12;
/** Above the space that the phone keeps free at the bottom of the screen. */
export const TAB_BAR_HEIGHT = 60;
