import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { Errors } from '../../errors/AppError.js';
import { authenticate } from '../../middlewares/auth.js';
import {
  changePasswordSchema,
  forgotSchema,
  loginSchema,
  profileSchema,
  registerSchema,
  resetSchema,
  setPinSchema,
} from './auth.schemas.js';
import * as authService from './auth.service.js';

export interface AuthLimits {
  login: RequestHandler;
  register: RequestHandler;
  forgot: RequestHandler;
}

export function authRoutes(limits: AuthLimits): Router {
  const router = Router();

  router.post('/register', limits.register, async (req, res) => {
    res.status(201).json(await authService.register(registerSchema.parse(req.body)));
  });

  router.post('/login', limits.login, async (req, res) => {
    res.json(await authService.login(loginSchema.parse(req.body)));
  });

  router.post('/forgot-password', limits.forgot, async (req, res) => {
    await authService.forgotPassword(forgotSchema.parse(req.body).email);
    res.status(202).json({ message: 'Se o e-mail estiver cadastrado, enviamos um código para ele.' });
  });

  router.post('/reset-password', limits.forgot, async (req, res) => {
    const { email, code, password } = resetSchema.parse(req.body);
    await authService.resetPassword(email, code, password);
    res.status(204).end();
  });

  // Caixa de entrada simulada para a demonstração (desligue com DEMO_MAILBOX=false)
  router.get('/demo-mailbox', limits.forgot, async (req, res) => {
    if (!env.DEMO_MAILBOX) throw Errors.notFound('Rota');
    const { email } = z.object({ email: z.string().trim().toLowerCase().pipe(z.email()) }).parse(req.query);
    res.json(await authService.mailbox(email));
  });

  router.post('/refresh', authenticate, async (req, res) => {
    res.json(await authService.refresh(req.user!.id));
  });

  router.get('/me', authenticate, async (req, res) => {
    res.json(await authService.profile(req.user!.id));
  });

  router.patch('/me', authenticate, async (req, res) => {
    res.json(await authService.updateProfile(req.user!.id, profileSchema.parse(req.body).name));
  });

  router.post('/password', authenticate, limits.login, async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    res.json(await authService.changePassword(req.user!.id, currentPassword, newPassword));
  });

  router.put('/pin', authenticate, limits.login, async (req, res) => {
    const { password, pin } = setPinSchema.parse(req.body);
    await authService.setPin(req.user!.id, password, pin);
    res.status(204).end();
  });

  return router;
}
