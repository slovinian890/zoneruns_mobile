import * as Notifications from 'expo-notifications';

import { clearChatNotifications, enterChat, isOpenChat } from '../openChat';

jest.mock('expo-notifications', () => ({
  getPresentedNotificationsAsync: jest.fn(),
  dismissNotificationAsync: jest.fn(async () => undefined),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const shown = (identifier: string, data: Record<string, unknown>) =>
  ({ request: { identifier, content: { data } } }) as unknown as Notifications.Notification;

describe('isOpenChat', () => {
  it('knows only the chat on the screen', () => {
    const leave = enterChat({ type: 'message', id: 'u1' });
    expect(isOpenChat({ type: 'message', userId: 'u1' })).toBe(true);
    expect(isOpenChat({ type: 'message', userId: 'u2' })).toBe(false);
    expect(isOpenChat({ type: 'follow', userId: 'u1' })).toBe(false);
    leave();
    expect(isOpenChat({ type: 'message', userId: 'u1' })).toBe(false);
  });

  it('keeps the new chat when the old one leaves after it', () => {
    const leaveFirst = enterChat({ type: 'message', id: 'u1' });
    const leaveSecond = enterChat({ type: 'group_message', id: 'g1' });
    leaveFirst();
    expect(isOpenChat({ type: 'group_message', groupId: 'g1' })).toBe(true);
    leaveSecond();
  });
});

describe('clearChatNotifications', () => {
  it("clears that chat's notifications and leaves the rest", async () => {
    jest.mocked(Notifications.getPresentedNotificationsAsync).mockResolvedValue([
      shown('a', { type: 'message', userId: 'u1' }),
      shown('b', { type: 'message', userId: 'u2' }),
      shown('c', { type: 'attack' }),
    ]);
    await clearChatNotifications({ type: 'message', id: 'u1' });
    expect(jest.mocked(Notifications.dismissNotificationAsync).mock.calls).toEqual([['a']]);
  });
});
