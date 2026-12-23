import { fireEvent, render, screen } from '@testing-library/react-native';
import { allTrails, describeSteepness, getTrail } from '../../utils/trails';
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
  render(<TrailCard trail={getTrail(id)!} onClose={onClose} onHeightChange={() => {}} />);

test('shows how long and steep a trail is', async () => {
  const onClose = jest.fn();
  const { steepSections, details, profile } = getTrail('alpine-express')!;
  const { length, climb } = details!;
  await renderCard('alpine-express', onClose);

  expect(screen.getByText('Alpine Express')).toBeTruthy();
  expect(steepSections.length).toBeGreaterThan(0);
  expect(screen.getByText(describeSteepness(steepSections))).toBeTruthy();
  expect(screen.getByLabelText(`Length: ${length} m`)).toBeTruthy();
  expect(screen.getByLabelText(`Climb: ${climb} m`)).toBeTruthy();
  expect(screen.getByText(`Bottom, ${Math.round(profile!.at(0)!)} m`)).toBeTruthy();
  expect(screen.getByText(`Top, ${Math.round(profile!.at(-1)!)} m`)).toBeTruthy();

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('leaves out the length of a trail that hides it, but not its hill', async () => {
  await renderCard('blue-trail');
  expect(screen.getByText(/^Steep for \d+ m, up to \d+%$/)).toBeTruthy();
  expect(screen.queryByText('Length')).toBeNull();
  expect(screen.getByText(/^Top, \d+ m$/)).toBeTruthy();
});

test('says when nothing is steep', async () => {
  await renderCard('deer-run');
  expect(screen.getByText('No steep sections')).toBeTruthy();
});

test('says that ski trails are for skiers instead of how steep they are', async () => {
  await renderCard(allTrails.features.find(({ properties }) => properties.isDotted)!.properties.id);
  expect(screen.getByText('Marked for skiers')).toBeTruthy();
  expect(screen.queryByLabelText(/^Elevation/)).toBeNull();
});
