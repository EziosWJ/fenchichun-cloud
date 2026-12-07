/**
 * 财务管理域（Phase 1 后首发业务）
 *
 * 后续实现约定：
 * - 接口调用放本目录 `api.ts`，使用 `@/services/api` 统一请求层；
 * - 金额与数量展示统一使用 `tabular-nums` 等宽数字样式；
 * - 提交类操作需在线确认并评估幂等键，未提交表单可接入 `draftRepository`。
 */
export const FINANCE_DOMAIN_KEY = 'finance' as const;
