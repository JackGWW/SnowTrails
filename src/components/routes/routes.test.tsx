import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { distanceBetween } from '../../utils/geo';
import { getSuggestedRoute } from '../../utils/trailNetwork';
import { buildWalk, getPointAt } from '../../utils/walk';
import RouteSheet from './RouteSheet';
import RoutesScreen from './RoutesScreen';

jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest')
);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);

const press = (name: string | RegExp) =>
  act(async () => void (await fireEvent.press(screen.getByRole('button', { name }))));
const getRows = () =>
  screen
    .getAllByRole('button', { name: /km$/ })
    .map(({ props }) => String(props.accessibilityLabel));

describe('the list of routes', () => {
  const onOpen = jest.fn();
  beforeEach(async () => {
    onOpen.mockClear();
    await render(<RoutesScreen onOpen={onOpen} />);
  });

  test('starts with the shortest from Alpine', async () => {
    const rows = getRows();
    expect(rows).toHaveLength(14);
    expect(rows[0]).toBe('Shortcut Loop. Moderate, 40min, 1.7km');
    await press(/^Shortcut Loop/);
    expect(onOpen).toHaveBeenCalledWith(getSuggestedRoute('shortcut-loop'));
  });

  test('says how long the routes are above each part of the list', async () => {
    const getHeadings = () =>
      screen.getAllByRole('header').map((heading) => heading.props.children as string);
    expect(getHeadings()).toEqual(['Routes', 'Under an hour', '1 to 2 hours', 'Over 2 hours']);
    await press('Moderate');
    await press('Starting from Alpine. Change');
    await press('Craigleith, 5 routes');
    expect(getHeadings()).toEqual(['Routes', '1 to 2 hours']);
  });

  test('shows only one level, until it is tapped again', async () => {
    await press('Easier');
    expect(getRows().every((row) => row.includes('. Easier, '))).toBe(true);
    await press('Easier');
    expect(getRows()).toHaveLength(14);
  });

  test('clears a level that the next place has no choice of', async () => {
    await press('Easier');
    await press('Starting from Alpine. Change');
    await press('Georgian Peaks, 4 routes');
    expect(getRows()).toHaveLength(4);
    expect(screen.queryByRole('button', { name: 'Easier' })).toBeNull();
  });

  test('keeps a level that the next place has as well', async () => {
    await press('Hard');
    await press('Starting from Alpine. Change');
    await press('Craigleith, 5 routes');
    expect(getRows()).toEqual(['South Ascent Loop. Hard, 1h 40min, 4.4km']);
  });
});

describe('one route', () => {
  const handlers = {
    onBack: jest.fn(),
    onReverse: jest.fn(),
    onStart: jest.fn(),
    onShow: jest.fn(),
    onExplore: jest.fn(),
  };
  const renderRoute = (
    id: string,
    { isReversed = false, canStart = false } = {}
  ) =>
    render(
      <RouteSheet
        choice={{ route: getSuggestedRoute(id)!, isReversed }}
        canStart={canStart}
        {...handlers}
      />,
      { wrapper: GestureHandlerRootView }
    );

  test('can only be shown on the map from away from the trails', async () => {
    await renderRoute('enchanted-forest-loop');
    expect(screen.getByRole('header')).toHaveTextContent('Enchanted Forest Loop');
    expect(screen.queryByRole('button', { name: 'Start this route' })).toBeNull();
    await press('Show on map');
    expect(handlers.onShow).toHaveBeenCalled();
  });

  test('can be started from anywhere on the trails', async () => {
    await renderRoute('enchanted-forest-loop', { canStart: true });
    expect(screen.queryByRole('button', { name: 'Show on map' })).toBeNull();
    await press('Start this route');
    expect(handlers.onStart).toHaveBeenCalled();
  });

  test('shows where on the map a place on the chart is', async () => {
    await renderRoute('northside-and-back');
    await fireEvent(screen.getByLabelText(/^Elevation/), 'layout', {
      nativeEvent: { layout: { width: 300 } },
    });
    expect(screen.queryByTestId('explored-dot')).toBeNull();
    await act(async () =>
      fireGestureHandler(getByGestureTestId('elevation-chart'), [
        { x: 20 },
        { x: 150 },
      ])
    );
    const walk = buildWalk(getSuggestedRoute('northside-and-back')!.steps);
    const [spot] = handlers.onExplore.mock.lastCall!;
    expect(distanceBetween(spot, getPointAt(walk, walk.length / 2))).toBeLessThan(5);
    expect(screen.getByTestId('explored-dot')).toBeOnTheScreen();
  });

  test('can only be turned round if that makes a difference', async () => {
    await renderRoute('northside-and-back');
    expect(screen.queryByRole('button', { name: 'Other way round' })).toBeNull();
  });

  test('swaps its name, climb and trails when turned round', async () => {
    await renderRoute('blue-up-orange-down', { isReversed: true });
    expect(screen.getByRole('header')).toHaveTextContent('Orange Up, Blue Down');
    expect(screen.getAllByText(/^(Orange|Blue) Trail$/)[0]).toHaveTextContent('Orange Trail');
  });
});
