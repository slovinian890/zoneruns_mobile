import { Keyboard, Platform, ScrollView, StyleSheet } from 'react-native';

import BountyAmountModal from '../bounty-amount-modal';

// Comes with jest-expo, which doesn't bring its types along.
const { act, create } = jest.requireActual('react-test-renderer');
type ReactTestRenderer = ReturnType<typeof create>;

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 50, bottom: 24, left: 0, right: 0 }) }));
jest.mock('@/components/themed-view', () => ({ ThemedView: 'ThemedView' }));
jest.mock('@/components/themed-text', () => ({ ThemedText: 'ThemedText' }));
jest.mock('@/components/ui/icon-symbol', () => ({ IconSymbol: () => null }));
jest.mock('@/components/ui/input', () => ({ Input: 'Input' }));
jest.mock('@/components/ui/gradient-button', () => ({ GradientButton: 'GradientButton' }));

type KeyboardHandler = (event: { endCoordinates: { height: number } }) => void;

const keyboardHandlers: Record<string, KeyboardHandler> = {};
const dismissKeyboard = jest.fn();
const onConfirm = jest.fn();

const popup = (visible = true) => (
  <BountyAmountModal
    visible={visible}
    hexes={[{ col: 1, row: 1 }, { col: 1, row: 2 }]}
    myCoins={100}
    busy={false}
    onClose={jest.fn()}
    onConfirm={onConfirm}
  />
);

async function open(): Promise<ReactTestRenderer> {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(popup());
  });
  return renderer;
}

const input = (renderer: ReactTestRenderer) => renderer.root.findByType('Input');
const placeButton = (renderer: ReactTestRenderer) => renderer.root.findByType('GradientButton');
const typeAmount = (renderer: ReactTestRenderer, text: string) =>
  act(async () => input(renderer).props.onChangeText(text));

/** The empty space kept free below the sheet, which is what lifts it above the keys. */
function spaceBelowSheet(renderer: ReactTestRenderer): number {
  const overlay = renderer.root.findByType('ThemedView').parent;
  return StyleSheet.flatten(overlay.props.style).paddingBottom ?? 0;
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.replaceProperty(Platform, 'OS', 'android');
  jest.spyOn(Keyboard, 'dismiss').mockImplementation(dismissKeyboard);
  jest.spyOn(Keyboard, 'addListener').mockImplementation(((name: string, handler: KeyboardHandler) => {
    keyboardHandlers[name] = handler;
    return { remove: jest.fn() };
  }) as unknown as typeof Keyboard.addListener);
});

afterEach(() => jest.restoreAllMocks());

describe('BountyAmountModal', () => {
  it('lifts the sheet above the Android keyboard and back down again', async () => {
    const renderer = await open();
    expect(spaceBelowSheet(renderer)).toBe(0);

    await act(async () => keyboardHandlers.keyboardDidShow({ endCoordinates: { height: 300 } }));
    expect(spaceBelowSheet(renderer)).toBe(324);

    await act(async () => keyboardHandlers.keyboardDidHide({ endCoordinates: { height: 0 } }));
    expect(spaceBelowSheet(renderer)).toBe(0);
  });

  it('keeps the button out of the scrolling part, so it can never be scrolled out of reach', async () => {
    const renderer = await open();
    const scrollArea = renderer.root.findByType(ScrollView);

    expect(scrollArea.findAllByType('Input')).toHaveLength(1);
    expect(scrollArea.findAllByType('GradientButton')).toHaveLength(0);
  });

  it('places the typed amount and puts the keyboard away', async () => {
    const renderer = await open();
    await typeAmount(renderer, '50');
    expect(placeButton(renderer).props).toMatchObject({ label: 'Place bounty (50 coins)', disabled: false });

    await act(async () => placeButton(renderer).props.onPress());
    expect(onConfirm).toHaveBeenCalledWith(50);
    expect(dismissKeyboard).toHaveBeenCalled();
  });

  it('will not place more coins than you have', async () => {
    const renderer = await open();
    await typeAmount(renderer, '500');
    expect(placeButton(renderer).props.disabled).toBe(true);

    await act(async () => placeButton(renderer).props.onPress());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('starts empty again after being closed', async () => {
    const renderer = await open();
    await typeAmount(renderer, '50');
    await act(async () => renderer.update(popup(false)));
    await act(async () => renderer.update(popup(true)));

    expect(input(renderer).props.value).toBe('');
  });
});
