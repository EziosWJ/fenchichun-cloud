import React from 'react';
import { Tabs } from 'expo-router';
import { ClipboardList, House, ReceiptText, UserRound } from 'lucide-react-native';
import { tabIcon, useAppTabBarOptions } from '@/components/navigation';

export const unstable_settings = { initialRouteName: 'home' };
export default function TabsLayout() {
  const screenOptions = useAppTabBarOptions();

  return (
    <Tabs screenOptions={screenOptions}>
      <Tabs.Screen
        name="home"
        options={{
          title: '首页',
          tabBarIcon: tabIcon(House),
        }}
      />
      <Tabs.Screen
        name="settle"
        options={{
          title: '结算单',
          tabBarIcon: tabIcon(ClipboardList),
        }}
      />
      <Tabs.Screen
        name="records"
        options={{
          title: '结算记录',
          tabBarIcon: tabIcon(ReceiptText),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: '我的',
          tabBarIcon: tabIcon(UserRound),
        }}
      />
    </Tabs>
  );
}
