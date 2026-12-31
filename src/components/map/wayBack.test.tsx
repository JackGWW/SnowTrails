import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RouteGuide, type GuideState, type Line } from '../../services/RouteGuide';
import { getSuggestedRoute } from '../../utils/trailNetwork';
import { buildWalk, getBearingAt, getPointAt } from '../../utils/walk';
import TurnBanner from './TurnBanner';
import WayBackPanel from './WayBackPanel';

jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest')
);
jest.mock('react-native-worklets', () => jest.requireActual('react-native-worklets/src/mock'));
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);

let mockGuideState: Partial<GuideState> = {};
jest.mock('../../hooks/useGuide', () => ({
  useGuide: (select: (state: Partial<GuideState>) => unknown) => select(mockGuideState),
}));

const press = (name: string | RegExp) =>
  act(async () => void (await fireEvent.press(screen.getByRole('button', { name }))));

type BackLine = Extract<Line, { kind: 'back' }>;

/** Someone partway round a loop from Alpine who asks for the way back. */
function goBack(): BackLine {
  const guide = new RouteGuide({
    isRecording: () => false,
    getRecordingStart: () => null,
    track: jest.fn(),
    storage: { get: () => null, set: () => {} },
    offRoute: { notify: () => {}, clear: () => {} },
  });
  const walk = buildWalk(getSuggestedRoute('enchanted-forest-loop')!.steps);
  guide.handlePosition(getPointAt(walk, 2000));
  expect(guide.goBack()).toBe('shown');
  return guide.getState().line as BackLine;
}

describe('the way back panel', () => {
  const onPick = jest.fn();
  const line = goBack();
  beforeEach(async () => {
    onPick.mockClear();
    await render(
      <WayBackPanel line={line} onPick={onPick} onClose={jest.fn()} onHeightChange={() => {}} />
    );
  });

  test('says where it goes, and offers the other places with their times', () => {
    expect(screen.getByText(`Back to ${line.to.name}`)).toBeOnTheScreen();
    const names = line.options.map(({ destination }) => destination.name);
    for (const name of names) {
      expect(screen.getByRole('button', { name: new RegExp(`^${name}, \\d`) })).toBeOnTheScreen();
    }
    expect(names).toHaveLength(4);
  });

  test('goes to another place in one tap, but not again to the same one', async () => {
    const other = line.options.find(({ destination }) => destination.id !== line.to.id)!;
    await press(new RegExp(`^${other.destination.name}, `));
    expect(onPick).toHaveBeenCalledWith(other.destination, false);
    onPick.mockClear();
    await press(new RegExp(`^${line.to.name}, `));
    expect(onPick).not.toHaveBeenCalled();
  });
});

test('the banner names the next trail, and can be closed', async () => {
  const onStop = jest.fn();
  mockGuideState = { position: null, heading: null };
  await render(<TurnBanner line={goBack()} onStop={onStop} topOffset={0} />);
  expect(screen.getByText(/(Trail|Route|path|Switchback|Forest)/)).toBeOnTheScreen();
  await press('Stop showing the way back');
  expect(onStop).toHaveBeenCalled();
});

test('the banner says where the trail is while they are not on it', async () => {
  const line = goBack();
  const start = getPointAt(line.walk, 0);
  // North of it, facing north.
  const position = { ...start, latitude: start.latitude + 60 / 111195 };
  mockGuideState = { position, heading: { bearing: 0, isRough: false } };
  const banner = <TurnBanner line={line} onStop={jest.fn()} topOffset={0} />;
  const { rerender } = await render(banner);
  expect(screen.getByText('The trail is behind you')).toBeOnTheScreen();
  expect(screen.getByText('60m away')).toBeOnTheScreen();

  mockGuideState = {
    position: start,
    heading: { bearing: getBearingAt(line.walk, 0) + 180, isRough: false },
  };
  await rerender(<TurnBanner line={line} onStop={jest.fn()} topOffset={0} />);
  expect(screen.getByText('Turn round and follow')).toBeOnTheScreen();
});

test('the panel says that it is not a path to the nearest trail', async () => {
  const line = goBack();
  const props = { onPick: jest.fn(), onClose: jest.fn(), onHeightChange: () => {} };
  const { rerender } = await render(<WayBackPanel line={line} {...props} />);
  expect(screen.queryByText(/not a path/)).toBeNull();
  const away = { ...line, isAway: true, progress: { ...line.progress, offset: 180 } };
  await rerender(<WayBackPanel line={away} {...props} />);
  expect(screen.getByText(/^First it’s 180m straight to .+ not a path/)).toBeOnTheScreen();
});
