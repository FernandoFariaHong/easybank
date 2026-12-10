import { Router } from 'express';
import { loginSchema, registerSchema } from './auth.schemas.js';
import * as authService from './auth.service.js';

export const authRoutes = Router();

authRoutes.post('/register', async (req, res) => {
  const result = await authService.register(registerSchema.parse(req.body));
  res.status(201).json(result);
});

authRoutes.post('/login', async (req, res) => {
  const result = await authService.login(loginSchema.parse(req.body));
  res.json(result);
});
