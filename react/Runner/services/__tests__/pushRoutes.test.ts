import type { Router } from 'expo-router';

import { openPushTarget, pushTarget } from '../pushRoutes';

describe('pushTarget', () => {
  it('opens the chat, group or runner the push is about', () => {
    expect(pushTarget({ type: 'message', userId: 'u1' })).toEqual({ screen: { pathname: '/chat', params: { userId: 'u1' } } });
    expect(pushTarget({ type: 'group_message', groupId: 'g1' })).toEqual({
      screen: { pathname: '/group-chat', params: { groupId: 'g1' } },
    });
    expect(pushTarget({ type: 'follow', userId: 'u1' })).toEqual({
      screen: { pathname: '/user-profile', params: { userId: 'u1' } },
    });
  });

  it('opens the feed for a post and the map for an attack', () => {
    expect(pushTarget({ type: 'reaction', postId: 'p1' })).toEqual({ tab: '/(tabs)/feed' });
    expect(pushTarget({ type: 'comment', postId: 'p1' })).toEqual({ tab: '/(tabs)/feed' });
    expect(pushTarget({ type: 'attack', attackerId: 'u1' })).toEqual({ tab: '/(tabs)/map' });
  });

  it('leads nowhere for the live run, unknown kinds and broken data', () => {
    expect(pushTarget({ type: 'live-run' })).toBeNull();
    expect(pushTarget({ type: 'from-the-future' })).toBeNull();
    expect(pushTarget({ type: 'message', userId: 7 })).toBeNull();
    expect(pushTarget(null)).toBeNull();
  });
});

describe('openPushTarget', () => {
  const routerWith = (canDismiss: boolean) => {
    const router = { push: jest.fn(), navigate: jest.fn(), dismissTo: jest.fn(), canDismiss: () => canDismiss };
    return router as typeof router & Router;
  };

  it('goes back to the tabs that are already there', () => {
    const above = routerWith(true);
    openPushTarget(above, { tab: '/(tabs)/feed' });
    expect(above.dismissTo).toHaveBeenCalledWith('/(tabs)/feed');
    expect(above.navigate).not.toHaveBeenCalled();

    const onTabs = routerWith(false);
    openPushTarget(onTabs, { tab: '/(tabs)/feed' });
    expect(onTabs.navigate).toHaveBeenCalledWith('/(tabs)/feed');
  });

  it('opens a chat on top', () => {
    const router = routerWith(true);
    const chat = { pathname: '/chat', params: { userId: 'u1' } } as const;
    openPushTarget(router, { screen: chat });
    expect(router.push).toHaveBeenCalledWith(chat);
  });
});
