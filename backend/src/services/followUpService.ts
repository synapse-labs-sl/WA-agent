import { prisma } from '../lib/prisma.js';
import { generateAIResponse } from './gemini.js';
import { sendWhatsAppMessage } from './whatsapp.js';

const MAX_FOLLOWUPS = 2;
const FOLLOWUP_DELAY_HOURS = 24; // Wait 24 hours before first follow-up
const SECOND_FOLLOWUP_DELAY_HOURS = 48; // Wait 48 hours for second follow-up

interface FollowUpConfig {
  maxFollowUps: number;
  firstFollowUpHours: number;
  secondFollowUpHours: number;
}

const DEFAULT_CONFIG: FollowUpConfig = {
  maxFollowUps: MAX_FOLLOWUPS,
  firstFollowUpHours: FOLLOWUP_DELAY_HOURS,
  secondFollowUpHours: SECOND_FOLLOWUP_DELAY_HOURS,
};

/**
 * Check and send follow-ups for chats that have gone quiet
 * This should be called periodically (e.g., every hour via cron)
 */
export async function processFollowUps(config: FollowUpConfig = DEFAULT_CONFIG): Promise<number> {
  let followUpsSent = 0;

  try {
    // Find chats that need follow-up:
    // 1. Status is ACTIVE (not closed or human takeover)
    // 2. Customer hasn't messaged recently
    // 3. Haven't exceeded max follow-ups
    // 4. Not in human takeover mode
    const now = new Date();
    
    const chatsNeedingFollowUp = await prisma.chat.findMany({
      where: {
        status: 'ACTIVE',
        isHumanTakeover: false,
        followUpCount: { lt: config.maxFollowUps },
        lastCustomerMessageAt: { not: null },
      },
      include: {
        business: {
          include: {
            inventory: { where: { isActive: true } },
            knowledgeDocs: { where: { isActive: true } },
          },
        },
        messages: {
          orderBy: { createdAt: 'desc' },
          take: 10,
        },
      },
    });

    for (const chat of chatsNeedingFollowUp) {
      if (!chat.lastCustomerMessageAt) continue;

      const hoursSinceCustomerMessage = 
        (now.getTime() - chat.lastCustomerMessageAt.getTime()) / (1000 * 60 * 60);

      // Determine if it's time for a follow-up
      const isTimeForFirstFollowUp = 
        chat.followUpCount === 0 && hoursSinceCustomerMessage >= config.firstFollowUpHours;
      
      const isTimeForSecondFollowUp = 
        chat.followUpCount === 1 && 
        chat.lastFollowUpAt &&
        hoursSinceCustomerMessage >= config.secondFollowUpHours;

      if (!isTimeForFirstFollowUp && !isTimeForSecondFollowUp) continue;

      // Check if we already sent a follow-up recently (prevent spam)
      if (chat.lastFollowUpAt) {
        const hoursSinceLastFollowUp = 
          (now.getTime() - chat.lastFollowUpAt.getTime()) / (1000 * 60 * 60);
        if (hoursSinceLastFollowUp < 12) continue; // At least 12 hours between follow-ups
      }

      // Generate and send follow-up
      const success = await sendFollowUp(chat, chat.followUpCount + 1);
      if (success) {
        followUpsSent++;
      }
    }

    console.log(`✅ Follow-up service: Sent ${followUpsSent} follow-ups`);
    return followUpsSent;

  } catch (error) {
    console.error('Follow-up service error:', error);
    return followUpsSent;
  }
}

async function sendFollowUp(chat: any, followUpNumber: number): Promise<boolean> {
  try {
    const business = chat.business;
    
    if (!business.whatsappPhoneId || !business.whatsappToken) {
      console.log(`Skipping follow-up for chat ${chat.id}: WhatsApp not configured`);
      return false;
    }

    // Build context for AI
    const recentMessages = chat.messages.reverse();
    const knowledgeContext = business.knowledgeDocs
      ?.map((doc: any) => `[${doc.docType}] ${doc.title}: ${doc.content}`)
      .join('\n\n') || '';

    // Generate appropriate follow-up message
    let systemPrompt = '';
    if (followUpNumber === 1) {
      systemPrompt = `[SYSTEM: The customer hasn't replied for a while. Generate a SHORT, friendly follow-up message (1-2 sentences). 
      - Ask if they have any questions
      - Or remind them of a benefit/offer
      - Keep it casual and not pushy
      - Use the same language as the previous conversation
      - Do NOT repeat your last message]`;
    } else {
      systemPrompt = `[SYSTEM: This is the FINAL follow-up. The customer still hasn't replied.
      - Send a brief, polite closing message
      - Something like "No worries! Feel free to reach out anytime. Have a great day! 🙏"
      - Do NOT ask more questions
      - Keep it short and friendly]`;
    }

    const businessConfig = {
      name: business.name,
      businessType: business.businessType,
      businessDesc: business.businessDesc,
      botPersona: business.botPersona,
      botTone: business.botTone,
      primaryLanguage: business.primaryLanguage,
      salesGoals: business.salesGoals,
    };

    const followUpMessage = await generateAIResponse(
      businessConfig,
      business.inventory || [],
      recentMessages,
      systemPrompt,
      knowledgeContext
    );

    // Send via WhatsApp
    await sendWhatsAppMessage(business, chat.customerPhone, followUpMessage);

    // Save the follow-up message
    await prisma.message.create({
      data: {
        chatId: chat.id,
        content: followUpMessage,
        sender: 'AGENT',
        status: 'DELIVERED',
        metadata: { isFollowUp: true, followUpNumber },
      },
    });

    // Update chat follow-up tracking
    await prisma.chat.update({
      where: { id: chat.id },
      data: {
        followUpCount: followUpNumber,
        lastFollowUpAt: new Date(),
        // Close chat after final follow-up
        status: followUpNumber >= MAX_FOLLOWUPS ? 'CLOSED' : 'ACTIVE',
      },
    });

    console.log(`📤 Sent follow-up #${followUpNumber} to ${chat.customerPhone}`);
    return true;

  } catch (error) {
    console.error(`Failed to send follow-up for chat ${chat.id}:`, error);
    return false;
  }
}

/**
 * Manual trigger for testing - send follow-up to a specific chat
 */
export async function sendManualFollowUp(chatId: string): Promise<boolean> {
  const chat = await prisma.chat.findUnique({
    where: { id: chatId },
    include: {
      business: {
        include: {
          inventory: { where: { isActive: true } },
          knowledgeDocs: { where: { isActive: true } },
        },
      },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 10,
      },
    },
  });

  if (!chat) {
    console.error('Chat not found:', chatId);
    return false;
  }

  if (chat.followUpCount >= MAX_FOLLOWUPS) {
    console.log('Max follow-ups already sent for this chat');
    return false;
  }

  return sendFollowUp(chat, chat.followUpCount + 1);
}
