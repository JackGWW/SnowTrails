import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Text } from 'react-native';
import { RouteGuide } from '../../services/RouteGuide';
import { STANDING_STILL, startAt } from '../../utils/progress';
import { getSuggestedRoute } from '../../utils/trailNetwork';
import FollowingFigures from './FollowingFigures';

jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest')
);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);

const getLine = () => {
  const guide = new RouteGuide({
    isRecording: () => false,
    getRecordingStart: () => null,
    track: jest.fn(),
    storage: { get: () => null, set: () => {} },
    offRoute: { notify: () => {}, clear: () => {} },
  });
  guide.followRoute(
    { route: getSuggestedRoute('enchanted-forest-loop')!, isReversed: false },
    startAt(2000, STANDING_STILL)
  );
  return guide.getState().line!;
};

test('goes between what is done and what is still to go', async () => {
  jest.useFakeTimers({ now: new Date(2026, 0, 10, 14, 0) });
  await render(
    <FollowingFigures
      line={getLine()}
      stats={[{ label: 'Distance', value: '2.0', unit: 'km' }]}
      onExplore={() => {}}
      renderStatus={(isLeftShown) => <Text>{isLeftShown ? 'Still to go' : 'Recording'}</Text>}
    />,
    { wrapper: GestureHandlerRootView }
  );
  expect(screen.getByText('Recording')).toBeOnTheScreen();
  expect(screen.getByLabelText('Distance: 2.0 km')).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^To go/)).toBeNull();

  await act(
    async () =>
      void (await fireEvent.press(screen.getByRole('button', { name: 'Show what is still to go' })))
  );
  expect(screen.getByText('Still to go')).toBeOnTheScreen();
  expect(screen.getByLabelText('To go: 2.3 km')).toBeOnTheScreen();
  expect(screen.getByLabelText('Time left: 50min')).toBeOnTheScreen();
  expect(screen.getByLabelText('Back by: 2:50')).toBeOnTheScreen();
  jest.useRealTimers();
});
