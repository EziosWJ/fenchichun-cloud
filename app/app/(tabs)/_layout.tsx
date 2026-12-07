import React from 'react';
import { Tabs } from 'expo-router';
import { BriefcaseBusiness, LayoutGrid, UserRound } from 'lucide-react-native';
import { useAppTabBarOptions } from '@/components/navigation';

export default function TabsLayout() {
  const screenOptions = useAppTabBarOptions();

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen
        name="index"
        options={{
          title: '工作台',
          tabBarIcon: ({ color }) => <BriefcaseBusiness size={22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="apps"
        options={{
          title: '应用',
          tabBarIcon: ({ color }) => <LayoutGrid size={22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: '我的',
          tabBarIcon: ({ color }) => <UserRound size={22} color={color} />,
        }}
      />
    </Tabs>
  );
}
