import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { processIncomingMessage } from '../services/whatsapp.js';

export const webhookRouter = Router();

// WhatsApp webhook verification (GET)
webhookRouter.get('/whatsapp', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === process.env.WHATSAPP_VERIFY_TOKEN) {
    console.log('✅ Webhook verified');
    res.status(200).send(challenge);
  } else {
    res.sendStatus(403);
  }
});

// WhatsApp incoming messages (POST)
webhookRouter.post('/whatsapp', async (req, res) => {
  try {
    const body = req.body;

    // Acknowledge receipt immediately (WhatsApp requires fast response)
    res.sendStatus(200);

    // Process in background
    if (body.object === 'whatsapp_business_account') {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          if (change.field === 'messages') {
            const value = change.value;
            const phoneNumberId = value.metadata?.phone_number_id;
            
            // Find business by WhatsApp phone ID
            const business = await prisma.business.findFirst({
              where: { whatsappPhoneId: phoneNumberId },
            });

            if (!business) {
              console.log('No business found for phone ID:', phoneNumberId);
              continue;
            }

            // Process each message
            for (const message of value.messages || []) {
              await processIncomingMessage(business.id, message, value.contacts?.[0]);
            }
          }
        }
      }
    }
  } catch (error) {
    console.error('Webhook error:', error);
  }
});
