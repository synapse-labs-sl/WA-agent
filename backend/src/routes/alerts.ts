import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { authenticate, AuthRequest } from '../middleware/auth.js';
import { sendWhatsAppMessage } from '../services/whatsapp.js';
import { processFollowUps, sendManualFollowUp } from '../services/followUpService.js';

export const alertsRouter = Router();
alertsRouter.use(authenticate);

// Get all takeover alerts
alertsRouter.get('/', async (req: AuthRequest, res) => {
  const alerts = await prisma.takeoverAlert.findMany({
    where: { businessId: req.user!.businessId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json(alerts);
});

// Get unresolved alerts count
alertsRouter.get('/count', async (req: AuthRequest, res) => {
  const count = await prisma.takeoverAlert.count({
    where: {
      businessId: req.user!.businessId,
      isResolved: false,
    },
  });
  res.json({ count });
});

// Resolve an alert
alertsRouter.patch('/:id/resolve', async (req: AuthRequest, res) => {
  const alert = await prisma.takeoverAlert.updateMany({
    where: {
      id: req.params.id,
      businessId: req.user!.businessId,
    },
    data: {
      isResolved: true,
      resolvedBy: req.user!.id,
      resolvedAt: new Date(),
    },
  });

  if (alert.count === 0) {
    return res.status(404).json({ error: 'Alert not found' });
  }

  res.json({ success: true });
});

// Toggle human takeover for a chat
alertsRouter.post('/takeover/:chatId', async (req: AuthRequest, res) => {
  const schema = z.object({
    enable: z.boolean(),
    notifyCustomer: z.boolean().default(true),
  });

  try {
    const { enable, notifyCustomer } = schema.parse(req.body);

    const chat = await prisma.chat.findFirst({
      where: {
        id: req.params.chatId,
        businessId: req.user!.businessId,
      },
    });

    if (!chat) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    await prisma.chat.update({
      where: { id: chat.id },
      data: {
        isHumanTakeover: enable,
        status: enable ? 'HUMAN_TAKEOVER' : 'ACTIVE',
      },
    });

    // Notify customer if requested
    if (notifyCustomer && enable) {
      const business = await prisma.business.findUnique({
        where: { id: req.user!.businessId },
      });

      if (business?.whatsappPhoneId && business?.whatsappToken) {
        await sendWhatsAppMessage(
          business,
          chat.customerPhone,
          "You're now connected with a team member who will assist you personally. 🙋‍♂️"
        );
      }
    }

    // Create alert record
    if (enable) {
      await prisma.takeoverAlert.create({
        data: {
          chatId: chat.id,
          businessId: req.user!.businessId,
          reason: 'manual_takeover',
          message: 'Human agent took over the conversation',
        },
      });
    }

    res.json({ success: true, isHumanTakeover: enable });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.errors });
    }
    res.status(500).json({ error: 'Takeover failed' });
  }
});

// Get chats needing attention
alertsRouter.get('/attention', async (req: AuthRequest, res) => {
  const chats = await prisma.chat.findMany({
    where: {
      businessId: req.user!.businessId,
      OR: [
        { needsAttention: true },
        { sentiment: 'frustrated' },
        { sentimentScore: { lt: -30 } },
      ],
    },
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
      },
    },
    orderBy: { updatedAt: 'desc' },
  });

  res.json(chats);
});

// Manually trigger follow-up for a specific chat
alertsRouter.post('/followup/:chatId', async (req: AuthRequest, res) => {
  try {
    // Verify chat belongs to this business
    const chat = await prisma.chat.findFirst({
      where: {
        id: req.params.chatId,
        businessId: req.user!.businessId,
      },
    });

    if (!chat) {
      return res.status(404).json({ error: 'Chat not found' });
    }

    const success = await sendManualFollowUp(req.params.chatId);
    
    if (success) {
      res.json({ success: true, message: 'Follow-up sent' });
    } else {
      res.status(400).json({ error: 'Could not send follow-up (max reached or WhatsApp not configured)' });
    }
  } catch (err) {
    console.error('Manual follow-up error:', err);
    res.status(500).json({ error: 'Failed to send follow-up' });
  }
});

// Process all pending follow-ups (for cron job or manual trigger)
alertsRouter.post('/process-followups', async (req: AuthRequest, res) => {
  try {
    const count = await processFollowUps();
    res.json({ success: true, followUpsSent: count });
  } catch (err) {
    console.error('Process follow-ups error:', err);
    res.status(500).json({ error: 'Failed to process follow-ups' });
  }
});
