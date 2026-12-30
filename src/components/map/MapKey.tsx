import { useRef, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import Svg, { Line } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { allTrails } from '../../utils/trails';
import { SheetHeader, SheetModal, SteepMark } from '../ui';

const TAP_WINDOW_MS = 800;

const trailColors = [...new Set(allTrails.features.map(({ properties }) => properties.color))];
const skiTrailColor = allTrails.features.find(({ properties }) => properties.isDotted)?.properties
  .color;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenPaperMap: () => void;
  /** A hidden gesture on the title, used for testing. */
  onTripleTap: () => void;
}

/** What the lines and symbols on the map mean. */
export default function MapKey({ isOpen, onClose, onOpenPaperMap, onTripleTap }: Props) {
  const taps = useRef({ count: 0, lastTime: 0 });

  const handleTitlePress = () => {
    const now = Date.now();
    const { count, lastTime } = taps.current;
    const newCount = now - lastTime <= TAP_WINDOW_MS ? count + 1 : 1;
    taps.current = { count: newCount % 3, lastTime: now };
    if (newCount < 3) return;
    onClose();
    onTripleTap();
  };

  return (
    <SheetModal visible={isOpen} onClose={onClose}>
      <SheetHeader title="Map key" onClose={onClose} onTitlePress={handleTitlePress} />

      <View style={styles.rows}>
        <Row label="Steep">
          <SteepMark isVerySteep={false} size={26} />
        </Row>
        <Row label="Very steep">
          <SteepMark isVerySteep size={26} />
        </Row>
        <Row label="Snowshoe trails">
          <View style={styles.trailColors}>
            {trailColors.map((color) => (
              <View key={color} style={[styles.trailColor, { backgroundColor: color }]} />
            ))}
          </View>
        </Row>
        <Row label="Cross-country ski trail">
          <Svg width={80} height={6}>
            <Line
              x1={0}
              x2={80}
              y1={3}
              y2={3}
              stroke={skiTrailColor}
              strokeWidth={4}
              strokeDasharray="9 7"
            />
          </Svg>
        </Row>
        <Row label="Your recorded route">
          <View style={styles.route} />
        </Row>
        <Row label="Lookout bench">
          <Image source={require('../../../assets/trailMarkers/bench.png')} style={styles.bench} />
        </Row>
      </View>

      <Pressable
        onPress={onOpenPaperMap}
        accessibilityRole="button"
        accessibilityLabel="Paper trail map"
        style={({ pressed }) => [styles.paperMap, pressed && styles.pressed]}
      >
        <Image source={require('../../../assets/trailMap.png')} style={styles.paperPicture} />
        <Text style={styles.paperText} maxFontSizeMultiplier={1.3}>
          Paper trail map
        </Text>
        <Ionicons name="chevron-forward" size={22} color={colors.slate} />
      </Pressable>
    </SheetModal>
  );
}

interface RowProps {
  label: string;
  children: ReactNode;
}

function Row({ label, children }: RowProps) {
  return (
    <View style={styles.row}>
      <View style={styles.symbol}>{children}</View>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  rows: {
    marginTop: 12,
  },
  row: {
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  symbol: {
    width: 84,
    alignItems: 'center',
  },
  label: {
    flex: 1,
    fontSize: 16,
    color: colors.ink,
  },
  trailColors: {
    width: 80,
    height: 6,
    flexDirection: 'row',
    borderRadius: 3,
    overflow: 'hidden',
  },
  trailColor: {
    flex: 1,
  },
  route: {
    width: 80,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.blue,
  },
  bench: {
    width: 30,
    height: 30,
  },
  paperMap: {
    minHeight: 76,
    marginTop: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.frost,
  },
  pressed: {
    backgroundColor: colors.frostPressed,
  },
  paperPicture: {
    width: 84,
    height: 53,
    borderRadius: 8,
  },
  paperText: {
    flex: 1,
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.ink,
  },
});
