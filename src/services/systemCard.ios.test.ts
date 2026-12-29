import { AppState } from 'react-native';
import HikeActivity from '../components/recordings/HikeActivity';
import type { HikeCard } from './RecordingCard';
import { systemCard } from './systemCard.ios';

jest.mock('./telemetry', () => ({ log: jest.fn() }));

const card: HikeCard = {
  isRecording: true,
  status: 'Recording',
  distance: '3.2',
  climb: '186',
  time: '1:05:00',
  countsFrom: 0,
};

const start = jest.mocked(HikeActivity.start);
const getInstances = jest.mocked(HikeActivity.getInstances);
const showing = { update: jest.fn(async () => {}), end: jest.fn(async () => {}) };

const setShowing = (isShowing: boolean) =>
  getInstances.mockReturnValue((isShowing ? [showing] : []) as never);

beforeEach(async () => {
  AppState.currentState = 'active';
  setShowing(false);
  await systemCard.hide();
  jest.clearAllMocks();
});

test('starts one card, then updates it', async () => {
  await systemCard.show(card);
  expect(start).toHaveBeenCalledTimes(1);
  setShowing(true);
  await systemCard.show({ ...card, distance: '3.3' });
  expect(start).toHaveBeenCalledTimes(1);
  expect(showing.update).toHaveBeenCalledWith(
    expect.objectContaining({ distance: '3.3' }),
    expect.any(Date)
  );
});

test('a paused recording never goes stale', async () => {
  setShowing(true);
  await systemCard.show({ ...card, isRecording: false, status: 'Paused' });
  expect(showing.update).toHaveBeenCalledWith(expect.anything(), undefined);
});

test('does not bring back a card that was swiped away, until the next recording', async () => {
  await systemCard.show(card);
  await systemCard.show(card);
  expect(start).toHaveBeenCalledTimes(1);
  await systemCard.hide();
  await systemCard.show(card);
  expect(start).toHaveBeenCalledTimes(2);
});

test('waits for the app to be on screen to start one', async () => {
  AppState.currentState = 'background';
  await systemCard.show(card);
  expect(start).not.toHaveBeenCalled();
  AppState.currentState = 'active';
  await systemCard.show(card);
  expect(start).toHaveBeenCalledTimes(1);
});

test('recording carries on with Live Activities turned off', async () => {
  start.mockImplementationOnce(() => {
    throw new Error('Not allowed');
  });
  await expect(systemCard.show(card)).resolves.toBeUndefined();
});

test('removes the card at the end', async () => {
  setShowing(true);
  await systemCard.hide();
  expect(showing.end).toHaveBeenCalledWith('immediate');
});
