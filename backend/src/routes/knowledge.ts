import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';

export const knowledgeRouter = Router();
knowledgeRouter.use(authenticate);

// Get all knowledge docs
knowledgeRouter.get('/', async (req: AuthRequest, res) => {
  const docs = await prisma.knowledgeDoc.findMany({
    where: { businessId: req.user!.businessId },
    orderBy: { createdAt: 'desc' },
  });
  res.json(docs);
});

// Create knowledge doc
knowledgeRouter.post('/', async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().min(1),
    content: z.string().min(1),
    docType: z.enum(['text', 'faq', 'policy', 'pricing', 'objections']).default('text'),
  });

  try {
    const data = schema.parse(req.body);

    const doc = await prisma.knowledgeDoc.create({
      data: {
        ...data,
        businessId: req.user!.businessId,
      },
    });

    res.status(201).json(doc);
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Failed to create document' });
  }
});

// Update knowledge doc
knowledgeRouter.patch('/:id', async (req: AuthRequest, res) => {
  const schema = z.object({
    title: z.string().min(1).optional(),
    content: z.string().min(1).optional(),
    docType: z.enum(['text', 'faq', 'policy', 'pricing', 'objections']).optional(),
    isActive: z.boolean().optional(),
  });

  try {
    const data = schema.parse(req.body);

    const doc = await prisma.knowledgeDoc.updateMany({
      where: {
        id: req.params.id,
        businessId: req.user!.businessId,
      },
      data,
    });

    if (doc.count === 0) {
      return res.status(404).json({ error: 'Document not found' });
    }

    res.json({ success: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Update failed' });
  }
});

// Delete knowledge doc
knowledgeRouter.delete('/:id', async (req: AuthRequest, res) => {
  const result = await prisma.knowledgeDoc.deleteMany({
    where: {
      id: req.params.id,
      businessId: req.user!.businessId,
    },
  });

  if (result.count === 0) {
    return res.status(404).json({ error: 'Document not found' });
  }

  res.json({ success: true });
});
