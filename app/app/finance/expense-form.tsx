import React from 'react';
import { Redirect, type Href } from 'expo-router';

/** 历史报销入口统一进入真实付款申请。 */
export default function ExpenseRedirect() {
  return <Redirect href={'/finance/requests?new=1' as Href} />;
}
