import type { BottomTabNavigationOptions } from '@react-navigation/bottom-tabs';
import { Tabs } from 'expo-router';
import React, { useSyncExternalStore } from 'react';
import { Easing } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { useNotificationBadges } from '@/components/notification-badges-provider';
import { FloatingTabBar } from '@/components/ui/floating-tab-bar';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { isRunActive, subscribeToRunActivity } from '@/services/runActivity';

/**
 * The old tab shrinks up and away while the new one settles into place. No
 * sideways slide: tabs are peers, so there's no direction to show. Kept short
 * because it plays on every tab switch.
 */
const MELT_TRANSITION: BottomTabNavigationOptions = {
  transitionSpec: {
    animation: 'timing',
    config: { duration: 200, easing: Easing.bezier(0.23, 1, 0.32, 1) },
  },
  sceneStyleInterpolator: ({ current }) => ({
    sceneStyle: {
      opacity: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
      transform: [
        { translateY: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [-18, 0, -18] }) },
        { scale: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.95, 1, 0.95] }) },
      ],
    },
  }),
};

export default function TabLayout() {
  const { feedCount, socialCount } = useNotificationBadges();
  const reducedMotion = useReducedMotion();
  const isRunning = useSyncExternalStore(subscribeToRunActivity, isRunActive);

  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: 'transparent' },
        ...(reducedMotion ? {} : MELT_TRANSITION),
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Run',
          // During a run the whole screen is for the run. A stray tap must not lead away from it.
          tabBarStyle: isRunning ? { display: 'none' } : undefined,
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="figure.run" color={color} />,
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarIcon: ({ color }) => <IconSymbol size={26} name="hexagon.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="feed"
        options={{
          title: 'Feed',
          // 0 would render an empty pill — undefined is how bottom-tabs says "no badge".
          tabBarBadge: feedCount || undefined,
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="newspaper.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="friends"
        options={{
          title: 'Social',
          tabBarBadge: socialCount || undefined,
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="person.2.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color }) => <IconSymbol size={28} name="person.fill" color={color} />,
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          href: null, // This hides the tab from the navigation
        }}
      />
    </Tabs>
  );
}
