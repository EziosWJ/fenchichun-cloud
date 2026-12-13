import React from 'react';
import { Tabs } from 'expo-router';
import { PanelsTopLeft, LayoutGrid, UserRound } from 'lucide-react-native';
import { tabIcon, useAppTabBarOptions } from '@/components/navigation';

export default function TabsLayout() {
  const screenOptions = useAppTabBarOptions();

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen
        name="index"
        options={{
          title: '工作台',
          tabBarIcon: tabIcon(PanelsTopLeft),
        }}
      />
      <Tabs.Screen
        name="apps"
        options={{
          title: '应用',
          tabBarIcon: tabIcon(LayoutGrid),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我的',
          tabBarIcon: tabIcon(UserRound),
        }}
      />
    </Tabs>
  );
}
