import { Router, type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, signToken } from '../lib/auth.js';
import { getCityCoords, normalizeAllergen, normalizeDiet } from '../lib/guardrails.js';

export const authRouter = Router();

const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(100),
  city: z.string().min(2).default('Bengaluru'),
  address: z.string().min(3).default('City Center'),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).default('veg'),
  allergens: z.array(z.string()).default([]),
  default_budget: z.number().int().positive().default(500),
});

authRouter.post('/auth/signup', async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid signup payload', details: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;
  const existing = await prisma.user.findUnique({ where: { email: data.email.toLowerCase() } });
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists' });
    return;
  }

  const coords = getCityCoords(data.city);
  const passwordHash = await bcrypt.hash(data.password, 10);

  const user = await prisma.user.create({
    data: {
      email: data.email.toLowerCase(),
      passwordHash,
      name: data.name,
      city: data.city,
      address: data.address,
      lat: data.lat ?? coords.lat,
      lng: data.lng ?? coords.lng,
      diet: normalizeDiet(data.diet),
      allergens: data.allergens.map(normalizeAllergen),
      defaultBudget: data.default_budget,
    },
  });

  const token = signToken({ userId: user.id, email: user.email });
  res.status(201).json({
    token,
    user: sanitizeUser(user),
  });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/auth/login', async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid login payload' });
    return;
  }

  const user = await prisma.user.findUnique({
    where: { email: parsed.data.email.toLowerCase() },
  });
  if (!user) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!valid) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  const token = signToken({ userId: user.id, email: user.email });
  res.json({
    token,
    user: sanitizeUser(user),
  });
});

authRouter.get('/profile', requireAuth, async (req: Request, res: Response) => {
  res.json({ user: sanitizeUser(req.user!) });
});

const updateProfileSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  city: z.string().min(2).optional(),
  address: z.string().min(3).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  default_budget: z.number().int().positive().optional(),
});

authRouter.put('/profile', requireAuth, async (req: Request, res: Response) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid profile update', details: parsed.error.flatten() });
    return;
  }

  const d = parsed.data;
  const cityCoords = d.city ? getCityCoords(d.city) : undefined;

  const updated = await prisma.user.update({
    where: { id: req.user!.id },
    data: {
      ...(d.name !== undefined ? { name: d.name } : {}),
      ...(d.city !== undefined ? { city: d.city } : {}),
      ...(d.address !== undefined ? { address: d.address } : {}),
      ...(d.lat !== undefined ? { lat: d.lat } : cityCoords ? { lat: cityCoords.lat } : {}),
      ...(d.lng !== undefined ? { lng: d.lng } : cityCoords ? { lng: cityCoords.lng } : {}),
      ...(d.diet !== undefined ? { diet: normalizeDiet(d.diet) } : {}),
      ...(d.allergens !== undefined ? { allergens: d.allergens.map(normalizeAllergen) } : {}),
      ...(d.default_budget !== undefined ? { defaultBudget: d.default_budget } : {}),
    },
  });

  res.json({ user: sanitizeUser(updated) });
});

/**
 * Required automated evaluation contract:
 * POST /api/eval/token with {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh user with that profile and returns {"token": "..."} usable as the MCP bearer token.
 */
const evalTokenSchema = z.object({
  diet: z.string().default('veg'),
  allergens: z.array(z.string()).default([]),
  city: z.string().default('Bengaluru'),
  budget: z.number().int().positive().default(500),
  address: z.string().optional(),
});

authRouter.post('/eval/token', async (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid eval profile', details: parsed.error.flatten() });
    return;
  }

  const { diet, allergens, city, budget, address } = parsed.data;
  const coords = getCityCoords(city);
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const email = `eval-${uniqueSuffix}@twiggy.local`;
  const passwordHash = await bcrypt.hash(uniqueSuffix, 6);

  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      name: `Eval User (${city})`,
      city,
      address: address ?? `${city} Central`,
      lat: coords.lat,
      lng: coords.lng,
      diet: normalizeDiet(diet),
      allergens: allergens.map(normalizeAllergen),
      defaultBudget: budget,
      isEvalUser: true,
    },
  });

  const token = signToken({ userId: user.id, email: user.email });
  res.status(201).json({ token });
});

function sanitizeUser(user: {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: string;
  allergens: string[];
  defaultBudget: number;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    city: user.city,
    address: user.address,
    lat: user.lat,
    lng: user.lng,
    diet: user.diet,
    allergens: user.allergens,
    default_budget: user.defaultBudget,
  };
}
