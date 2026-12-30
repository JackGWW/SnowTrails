import Svg, { Path } from 'react-native-svg';
import { colors } from '../../theme';
import type { RouteLevel } from '../../utils/trailNetwork';

/** The shapes that ski hills use, so that the colour isn't all there is to go by. */
const MARKS: Record<RouteLevel, { path: string; color: string }> = {
  easier: { path: 'M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0 -12Z', color: colors.green },
  moderate: { path: 'M2.5 2.5H13.5V13.5H2.5Z', color: colors.blue },
  hard: { path: 'M8 .8L15.2 8L8 15.2L.8 8Z', color: colors.ink },
};

export default function LevelMark({ level, color }: { level: RouteLevel; color?: string }) {
  return (
    <Svg width={13} height={13} viewBox="0 0 16 16">
      <Path d={MARKS[level].path} fill={color ?? MARKS[level].color} />
    </Svg>
  );
}
