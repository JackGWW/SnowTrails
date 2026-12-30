import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { RouteGuide, type Line } from '../../services/RouteGuide';
import { getSuggestedRoute } from '../../utils/trailNetwork';
import { buildWalk, getPointAt } from '../../utils/walk';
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
  await render(<TurnBanner line={goBack()} onStop={onStop} topOffset={0} />);
  expect(screen.getByText(/(Trail|Route|path|Switchback|Forest)/)).toBeOnTheScreen();
  await press('Stop showing the way back');
  expect(onStop).toHaveBeenCalled();
});
