import { z } from 'zod';

export const loginFormSchema = z.object({
  username: z.string().trim().min(1, '请输入账号'),
  password: z.string().min(1, '请输入密码'),
});

export type LoginFormValues = z.infer<typeof loginFormSchema>;
