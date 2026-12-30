import { fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { allTrails, getTrail } from '../../utils/trails';
import TrailCard from './TrailCard';

jest.mock('react-native-worklets', () =>
  jest.requireActual('react-native-worklets/src/mock')
);
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest')
);
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);

const renderCard = (id: string, onClose = () => {}) =>
  render(
    <TrailCard
      trail={getTrail(id)!}
      onClose={onClose}
      onHeightChange={() => {}}
      onExplore={() => {}}
    />,
    { wrapper: GestureHandlerRootView }
  );

test('shows what a trail is like and how long it is', async () => {
  const onClose = jest.fn();
  const { description, details, profile } = getTrail('alpine-express')!;
  const { length, climb } = details!;
  await renderCard('alpine-express', onClose);

  expect(screen.getByText('Alpine Express')).toBeTruthy();
  expect(screen.getByText(description)).toBeTruthy();
  expect(screen.getByLabelText(`Length: ${length} m`)).toBeTruthy();
  expect(screen.getByLabelText(`Climb: ${climb} m`)).toBeTruthy();
  expect(screen.getByText(`Bottom, ${Math.round(profile!.at(0)!)}m`)).toBeTruthy();
  expect(screen.getByText(`Top, ${Math.round(profile!.at(-1)!)}m`)).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('every snowshoe trail has a length and a hill to show', () => {
  const snowshoeTrails = allTrails.features.filter(({ properties }) => !properties.isDotted);
  const incomplete = snowshoeTrails.filter(({ properties: { details, profile } }) => !details || !profile);
  expect(incomplete.map(({ properties }) => properties.id)).toEqual([]);
});

test('says that ski trails are for skiers, without a length or a hill', async () => {
  await renderCard(allTrails.features.find(({ properties }) => properties.isDotted)!.properties.id);
  expect(screen.getByText(/for cross-country skiers/)).toBeTruthy();
  expect(screen.queryByText('Length')).toBeNull();
  expect(screen.queryByLabelText(/^Elevation/)).toBeNull();
});
