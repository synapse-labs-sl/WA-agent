import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';

export const leadRouter = Router();
leadRouter.use(authenticate);

// Get all leads
leadRouter.get('/', async (req: AuthRequest, res) => {
  const { status, sort } = req.query;

  const leads = await prisma.lead.findMany({
    where: {
      businessId: req.user!.businessId,
      ...(status && { status: status as any }),
    },
    include: {
      chat: {
        select: { id: true, customerPhone: true },
      },
    },
    orderBy: sort === 'confidence' 
      ? { confidence: 'desc' } 
      : { createdAt: 'desc' },
  });

  res.json(leads);
});

// Get single lead
leadRouter.get('/:id', async (req: AuthRequest, res) => {
  const lead = await prisma.lead.findFirst({
    where: {
      id: req.params.id,
      businessId: req.user!.businessId,
    },
    include: {
      chat: {
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
  });

  if (!lead) {
    return res.status(404).json({ error: 'Lead not found' });
  }

  res.json(lead);
});

// Update lead
leadRouter.patch('/:id', async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().optional(),
    email: z.string().email().optional(),
    budget: z.string().optional(),
    interest: z.string().optional(),
    status: z.enum(['NEW', 'HOT', 'WARM', 'COLD', 'CONVERTED', 'LOST']).optional(),
    notes: z.string().optional(),
  });

  try {
    const data = schema.parse(req.body);

    const lead = await prisma.lead.updateMany({
      where: {
        id: req.params.id,
        businessId: req.user!.businessId,
      },
      data,
    });

    if (lead.count === 0) {
      return res.status(404).json({ error: 'Lead not found' });
    }

    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Update failed' });
  }
});

// Create lead manually
leadRouter.post('/', async (req: AuthRequest, res) => {
  const schema = z.object({
    name: z.string().min(1),
    phone: z.string().min(1),
    email: z.string().email().optional(),
    budget: z.string().optional(),
    interest: z.string().optional(),
    notes: z.string().optional(),
  });

  try {
    const data = schema.parse(req.body);

    const lead = await prisma.lead.create({
      data: {
        ...data,
        businessId: req.user!.businessId,
        status: 'NEW',
        confidence: 50,
      },
    });

    res.status(201).json(lead);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Failed to create lead' });
  }
});
