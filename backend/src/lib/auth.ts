import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from './prisma.js';
import type { User } from '@prisma/client';

const rawSecret = process.env.JWT_SECRET?.trim();
if (
  process.env.NODE_ENV === 'production' &&
  (!rawSecret ||
    rawSecret.length < 16 ||
    rawSecret.includes('change-me') ||
    rawSecret.includes('dev-secret'))
) {
  throw new Error('FATAL: JWT_SECRET must be set to a strong secret (>=16 chars) in production.');
}
const JWT_SECRET = rawSecret || 'twiggy-genie-dev-secret-change-in-prod';

export interface TokenPayload {
  userId: string;
  email: string;
}

export function signToken(payload: TokenPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

export function verifyToken(token: string): TokenPayload {
  return jwt.verify(token, JWT_SECRET) as TokenPayload;
}

export async function resolveUserFromAuthHeader(authHeader?: string): Promise<User | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  try {
    const decoded = verifyToken(token);
    const user = await prisma.user.findUnique({ where: { id: decoded.userId } });
    return user;
  } catch {
    return null;
  }
}

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export type AuthedRequest = Request;

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = await resolveUserFromAuthHeader(req.headers.authorization);
  if (!user) {
    res.status(401).json({ error: 'Unauthorized: valid Bearer token required' });
    return;
  }
  req.user = user;
  next();
}
