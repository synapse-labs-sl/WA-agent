import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';

export const chatRouter = Router();
chatRouter.use(authenticate);

// Get all chats for business
chatRouter.get('/', async (req: AuthRequest, res) => {
  const { filter } = req.query;
  
  let whereClause: any = { businessId: req.user!.businessId };
  
  // Filter options
  if (filter === 'attention') {
    whereClause.OR = [
      { needsAttention: true },
      { sentiment: 'frustrated' },
    ];
  } else if (filter === 'human') {
    whereClause.isHumanTakeover = true;
  }

  const chats = await prisma.chat.findMany({
    where: whereClause,
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
      lead: {
        select: { id: true, name: true, status: true, confidence: true },
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  res.json(chats);
});

// Get single chat with messages
chatRouter.get('/:id', async (req: AuthRequest, res) => {
  const chat = await prisma.chat.findFirst({
    where: {
      id: req.params.id,
      businessId: req.user!.businessId,
    },
    include: {
      messages: {
        orderBy: { createdAt: 'asc' },
      },
      lead: true,
    },
  });

  if (!chat) {
    return res.status(404).json({ error: 'Chat not found' });
  }

  res.json(chat);
});

// Update chat status
chatRouter.patch('/:id', async (req: AuthRequest, res) => {
  const schema = z.object({
    status: z.enum(['ACTIVE', 'WAITING', 'CLOSED', 'HUMAN_TAKEOVER']).optional(),
    customerName: z.string().optional(),
    isHumanTakeover: z.boolean().optional(),
    needsAttention: z.boolean().optional(),
  });

  try {
    const data = schema.parse(req.body);

    const chat = await prisma.chat.updateMany({
      where: {
        id: req.params.id,
        businessId: req.user!.businessId,
      },
      data,
    });

    if (chat.count === 0) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Update failed' });
  }
});

// Send manual message (human takeover)
chatRouter.post('/:id/messages', async (req: AuthRequest, res) => {
  const schema = z.object({
    content: z.string().min(1),
  });

  try {
    const data = schema.parse(req.body);

    // Verify chat belongs to business
    const chat = await prisma.chat.findFirst({
      where: {
        id: req.params.id,
        businessId: req.user!.businessId,
      },
    });

    if (!chat) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    const message = await prisma.message.create({
      data: {
        chatId: chat.id,
        content: data.content,
        sender: 'AGENT',
        status: 'SENT',
      },
    });

    // TODO: Send via WhatsApp API

    res.status(201).json(message);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Failed to send message' });
  }
});
