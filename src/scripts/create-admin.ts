import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import bcrypt from 'bcryptjs';
import pg from 'pg';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function loadEnvIfLocal(): Promise<void> {
  try {
    await import('dotenv/config');
  } catch {
    // Production Docker container injects process.env via env_file
  }
}

function promptHidden(promptLabel: string): Promise<string> {
  return new Promise((resolve) => {
    if (!input.isTTY) {
      const rl = createInterface({ input, output });
      void rl.question(promptLabel).then((answer) => {
        rl.close();
        resolve(answer);
      });
      return;
    }

    output.write(promptLabel);
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');

    let value = '';
    const onData = (char: string) => {
      if (char === '\r' || char === '\n' || char === '\u0004') {
        input.setRawMode(false);
        input.pause();
        input.removeListener('data', onData);
        output.write('\n');
        resolve(value);
      } else if (char === '\u0003') {
        input.setRawMode(false);
        output.write('\n');
        process.exit(1);
      } else if (char === '\u007f' || char === '\b') {
        value = value.slice(0, -1);
      } else {
        value += char;
      }
    };

    input.on('data', onData);
  });
}

async function main(): Promise<void> {
  await loadEnvIfLocal();

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    console.error('Error: DATABASE_URL is not set.');
    process.exit(1);
  }

  const rl = createInterface({ input, output });
  const rawEmail = await rl.question('Admin Email: ');
  rl.close();

  const email = rawEmail.trim().toLowerCase();
  if (!EMAIL_REGEX.test(email)) {
    console.error('Error: Please enter a valid email address.');
    process.exit(1);
  }

  const password = (await promptHidden('Admin Password (min 8 chars): ')).trim();
  if (password.length < 8) {
    console.error('Error: Password must be at least 8 characters.');
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const id = `usr_admin_${randomBytes(6).toString('hex')}`;
  const pool = new pg.Pool({ connectionString });

  try {
    await pool.query(
      `INSERT INTO users (id, email, password_hash, role, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, 'ADMIN', true, NOW(), NOW())
       ON CONFLICT (email) DO UPDATE
         SET password_hash = $3,
             role = 'ADMIN',
             is_active = true,
             updated_at = NOW()`,
      [id, email, passwordHash],
    );
    console.log(`Admin account ready: ${email}`);
  } finally {
    await pool.end();
  }
}

await main();
