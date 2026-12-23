import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import IntroSlider from './IntroSlider';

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

const { width } = Dimensions.get('window');
const pager = () => screen.getByTestId('intro-pages');
const showPage = (index: number) =>
  fireEvent.scroll(pager(), { nativeEvent: { contentOffset: { x: index * width, y: 0 } } });
const agreeButton = () => screen.getByRole('button', { name: 'I agree' });

test('the safety page can only be left by agreeing, after time to read it', async () => {
  jest.useFakeTimers();
  await render(<IntroSlider onDone={() => {}} />);
  expect(pager().props.scrollEnabled).toBe(true);

  await showPage(1);
  expect(pager().props.scrollEnabled).toBe(false);
  await act(async () => jest.advanceTimersByTime(2900));
  expect(agreeButton()).toBeDisabled();

  await act(async () => jest.advanceTimersByTime(200));
  expect(agreeButton()).toBeEnabled();
  jest.useRealTimers();
});

test('finishes from the last page', async () => {
  const onDone = jest.fn();
  await render(<IntroSlider onDone={onDone} />);
  await showPage(2);
  await fireEvent.press(screen.getByRole('button', { name: 'Open the map' }));
  expect(onDone).toHaveBeenCalledTimes(1);
});
