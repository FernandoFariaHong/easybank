import { z } from 'zod';

const password = z
  .string()
  .min(8, 'A senha precisa ter pelo menos 8 caracteres')
  .max(72)
  .regex(/[A-Za-z]/, 'A senha precisa ter letras')
  .regex(/\d/, 'A senha precisa ter números');
const email = z.string().trim().toLowerCase().pipe(z.email());
export const pinField = z.string().regex(/^\d{4}$/, 'A senha de transação tem 4 números');

export const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email,
  password,
  transactionPin: pinField.optional(),
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(72),
});

export const forgotSchema = z.object({ email });
export const resetSchema = z.object({ email, code: z.string().regex(/^\d{6}$/, 'O código tem 6 números'), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1).max(72), newPassword: password });
export const setPinSchema = z.object({ password: z.string().min(1).max(72), pin: pinField });
export const profileSchema = z.object({ name: z.string().trim().min(2).max(120) });

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
