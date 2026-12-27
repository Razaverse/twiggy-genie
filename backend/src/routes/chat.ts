import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../lib/auth.js';
import { runGenieTurn } from '../agent/genieAgent.js';
import { viewCart } from '../services/commerce.js';

export const chatRouter = Router();

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .default([]),
  stream: z.boolean().default(true),
});

chatRouter.post('/chat', requireAuth, async (req: Request, res: Response) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid chat payload', details: parsed.error.flatten() });
    return;
  }

  const token = req.headers.authorization!.slice('Bearer '.length).trim();
  const port = process.env.PORT || 4000;
  const mcpUrl = process.env.INTERNAL_MCP_URL || `http://127.0.0.1:${port}/mcp`;

  if (!parsed.data.stream) {
    try {
      const result = await runGenieTurn({
        user: req.user!,
        token,
        mcpUrl,
        history: parsed.data.history,
        message: parsed.data.message,
      });
      const cart = await viewCart(req.user!);
      res.json({ ...result, cart });
    } catch (err) {
      console.error('Chat error:', err);
      const status = (err as { status?: number })?.status;
      if (status === 429) {
        res.status(429).json({
          error: 'AI assistant is temporarily rate-limited. Please wait a few seconds and try again.',
        });
        return;
      }
      res.status(500).json({ error: err instanceof Error ? err.message : 'Agent error' });
    }
    return;
  }

  // SSE streaming mode
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const sendEvent = (event: unknown) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    await runGenieTurn({
      user: req.user!,
      token,
      mcpUrl,
      history: parsed.data.history,
      message: parsed.data.message,
      onEvent: (ev) => {
        sendEvent(ev);
      },
    });
    const cart = await viewCart(req.user!);
    sendEvent({ type: 'cart', cart });
    res.end();
  } catch (err) {
    console.error('Chat stream error:', err);
    sendEvent({
      type: 'error',
      text: err instanceof Error ? err.message : 'Agent error',
    });
    res.end();
  }
});
