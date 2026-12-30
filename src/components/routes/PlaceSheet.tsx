import { Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';
import { places, routes } from '../../utils/trailNetwork';
import { SheetHeader, SheetModal } from '../ui';

interface Props {
  isOpen: boolean;
  selectedId: string;
  onSelect: (placeId: string) => void;
  onClose: () => void;
}

/** Where to start from. */
export default function PlaceSheet({ isOpen, selectedId, onSelect, onClose }: Props) {
  return (
    <SheetModal visible={isOpen} onClose={onClose}>
      <SheetHeader title="Starting from" onClose={onClose} />
      <View style={styles.places}>
        {places.map(({ id, name }, i) => {
          const count = routes.filter(({ placeId }) => placeId === id).length;
          return (
            <Pressable
              key={id}
              onPress={() => onSelect(id)}
              accessibilityRole="button"
              accessibilityLabel={`${name}, ${count} routes`}
              accessibilityState={{ selected: id === selectedId }}
              style={({ pressed }) => [
                styles.place,
                i > 0 && styles.divider,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.name}>{name}</Text>
              <Text style={styles.count}>{count} routes</Text>
              <View style={styles.tick}>
                {id === selectedId && <Ionicons name="checkmark" size={22} color={colors.blue} />}
              </View>
            </Pressable>
          );
        })}
      </View>
    </SheetModal>
  );
}

const styles = StyleSheet.create({
  places: {
    marginTop: 8,
  },
  place: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  pressed: {
    backgroundColor: colors.frost,
  },
  name: {
    flex: 1,
    fontSize: 17,
    fontWeight: '600',
    color: colors.ink,
  },
  count: {
    fontSize: 16,
    color: colors.slate,
  },
  tick: {
    width: 22,
  },
});
