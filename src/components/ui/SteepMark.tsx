import { G, Path, Svg } from 'react-native-svg';
import { colors } from '../../theme';

const CHEVRON = 'M4 11.5 10 5.5 16 11.5';

/** The chevrons that mark a steep section on the map: two if it is very steep. */
export default function SteepMark({ isVerySteep, size }: { isVerySteep: boolean; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <G
        fill="none"
        stroke={colors.ink}
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Path d={CHEVRON} y={isVerySteep ? -2 : 1.5} />
        {isVerySteep && <Path d={CHEVRON} y={5} />}
      </G>
    </Svg>
  );
}
