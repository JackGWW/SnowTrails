import * as ui from '@expo/ui/swift-ui';
import * as modifiers from '@expo/ui/swift-ui/modifiers';
import type { LiveActivityEnvironment } from 'expo-widgets';
import * as jsxRuntime from 'react/jsx-runtime';
import HikeActivity, { type HikeActivityProps } from './HikeActivity';

const props: HikeActivityProps = {
  isRecording: true,
  status: 'Recording',
  distance: '3.2',
  climb: '186',
  time: '1:05:00',
  countsFrom: 0,
  colors: { background: '#000000', text: '#111111', label: '#222222', recording: '#333333' },
};

/** Draws it as iOS does: from the text of the function, with nothing from the app in reach. */
function draw(changes: Partial<HikeActivityProps> = {}, environment = {}): string {
  const { layout } = HikeActivity as unknown as { layout: string };
  const scope = {
    ...ui,
    ...modifiers,
    ...Object.fromEntries(Object.entries(jsxRuntime).map(([name, value]) => [`_${name}`, value])),
    _jsxDEV: jsxRuntime.jsx,
  };
  const render = new Function(...Object.keys(scope), `"use strict"; return (${layout});`)(
    ...Object.values(scope)
  ) as (props: HikeActivityProps, environment: LiveActivityEnvironment) => { banner: unknown };
  return JSON.stringify(
    render({ ...props, ...changes }, { colorScheme: 'light', ...environment }).banner
  );
}

test('counts on by itself while recording', () => {
  const banner = draw();
  expect(banner).toContain('Recording');
  expect(banner).toContain('data:image/png;base64,iVBOR');
  expect(banner).toContain('"dateStyle":"timer"');
  expect(banner).not.toContain('1:05:00');
});

test('stands still while paused', () => {
  const banner = draw({ isRecording: false, status: 'Paused' });
  expect(banner).toContain('Paused');
  expect(banner).toContain('1:05:00');
  expect(banner).not.toContain('"dateStyle":"timer"');
});

test('says so if the app has stopped recording without a word', () => {
  const banner = draw({}, { isStale: true });
  expect(banner).toContain('Interrupted');
  expect(banner).toContain('1:05:00');
  expect(draw({ isRecording: false, status: 'Paused' }, { isStale: true })).toContain('Paused');
});
