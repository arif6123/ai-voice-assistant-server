import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { UserRole, VoiceName } from '../src/generated/prisma/enums.js';

const DEFAULT_SERVICES = [
  {
    id: 'srv_1',
    name: 'Custom Web Development',
    timeline: '2–6 weeks',
    description:
      'Next.js, NestJS, WordPress, and custom business web platforms.',
  },
  {
    id: 'srv_2',
    name: 'E-Commerce Development',
    timeline: '3–6 weeks',
    description:
      'Shopify, WooCommerce, and custom headless storefronts with payment gateways.',
  },
  {
    id: 'srv_3',
    name: 'Mobile App Development',
    timeline: '6–10 weeks',
    description:
      'Cross-platform iOS & Android apps built with React Native and Flutter.',
  },
  {
    id: 'srv_4',
    name: 'Technical SEO & AI Automation',
    timeline: 'Ongoing / 2–4 weeks',
    description:
      'Search ranking growth and custom AI voice/chat receptionists.',
  },
];

const DEFAULT_FAQS = [
  {
    id: 'faq_1',
    question: 'How does pricing work?',
    answer:
      'Every project is scoped based on features and timeline. We offer a free 30-minute discovery call to give an exact quote.',
  },
  {
    id: 'faq_2',
    question: 'Do you work with international clients?',
    answer:
      'Yes, we work with clients across the US, UK, Europe, Middle East, and Bangladesh with flexible meeting hours.',
  },
];

const DEFAULT_AI_RULES = [
  'Never quote guaranteed fixed prices for custom projects; offer a free discovery call.',
  'Always match the caller language (fluent Bangla if they speak Bangla, English if English).',
  'Never invent fake client names, fake addresses, or unverified guarantees.',
];

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required to run prisma seed.');
  }

  const pool = new Pool({ connectionString });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    const adminEmail = (
      process.env.SEED_ADMIN_EMAIL ?? 'admin@velotexa.com'
    ).toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!';

    const existingUser = await prisma.user.findUnique({
      where: { email: adminEmail },
    });

    const user =
      existingUser ??
      (await prisma.user.create({
        data: {
          email: adminEmail,
          passwordHash: await bcrypt.hash(adminPassword, 10),
          role: UserRole.ADMIN,
          isActive: true,
        },
      }));

    const existingAssistant = await prisma.assistant.findUnique({
      where: { slug: 'velotexa' },
    });

    const assistant =
      existingAssistant ??
      (await prisma.assistant.create({
        data: {
          userId: user.id,
          publicKey: `pk_live_velotexa_${randomBytes(6).toString('hex')}`,
          brandName: 'Velotexa IT Solution',
          slug: 'velotexa',
          voiceName: VoiceName.Aoede,
          websiteUrl: 'https://velotexa.com',
          companySummary:
            'Velotexa IT Solution builds custom web applications, mobile apps, e-commerce platforms, technical SEO campaigns, and AI automation for growing businesses.',
          location: 'Dhaka, Bangladesh (Serving Global Clients)',
          workingHours: 'Sun – Thu, 10:00 AM – 7:00 PM (GMT+6)',
          contactEmail: 'hello@velotexa.com',
          contactPhone: '+880 1700-000000',
          timezone: 'Asia/Dhaka',
          services: DEFAULT_SERVICES,
          faqs: DEFAULT_FAQS,
          aiRules: DEFAULT_AI_RULES,
          extraNotes: '',
          compiledPrompt:
            'You are the AI Voice & Chat Receptionist for Velotexa IT Solution. Answer concisely, match the visitor language (English or Bangla), and offer a free discovery call for custom project quotes.',
          bookingEnabled: true,
          bookingDays: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'],
          bookingStartTime: '10:00',
          bookingEndTime: '18:00',
          bookingDurationMinutes: 30,
          staticMeetingUrl: 'https://meet.google.com/velotexa-discovery',
          notificationEmail: 'sales@velotexa.com',
          allowedDomains: ['velotexa.com', 'voice.velotexa.com', 'localhost'],
          isActive: true,
        },
      }));

    // Backfill any pre-existing single-tenant conversations and meetings to the default velotexa assistant
    const [convResult, mtgResult] = await Promise.all([
      prisma.conversation.updateMany({
        where: { assistantId: null },
        data: { assistantId: assistant.id },
      }),
      prisma.meeting.updateMany({
        where: { assistantId: null },
        data: { assistantId: assistant.id },
      }),
    ]);

    console.log(
      `Seeded admin (${user.email}) & assistant (${assistant.slug}, key=${assistant.publicKey}). Backfilled ${convResult.count} conversations and ${mtgResult.count} meetings.`,
    );
  } finally {
    await prisma.$disconnect();
    await pool.end();
  }
}

await main();
