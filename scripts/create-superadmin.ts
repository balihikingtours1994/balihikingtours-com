#!/usr/bin/env tsx
/**
 * CLI script to create or promote a Superadmin user directly in the Cloudflare D1 / local SQLite database.
 *
 * Usage:
 *   npm run create-superadmin -- --email admin@yourdomain.com --password "YourStrongPassword123!" --name "Super Admin"
 *
 * Or run interactively without flags:
 *   npm run create-superadmin
 *
 * Optional environment variable:
 *   LOCAL_SQLITE_PATH=.local-d1/balitrava.sqlite
 */

import dotenv from 'dotenv';
import readline from 'readline';
import {
  hasConvexAdminAccess,
  provisionConvexUser,
  validateEmail,
  validatePassword,
} from '../src/services/convexSuperadmin.ts';

dotenv.config();

function getArg(flag: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].trim();
  }
  const prefix = `${flag}=`;
  const found = process.argv.find((arg) => arg.startsWith(prefix));
  return found ? found.slice(prefix.length).trim() : '';
}

function askQuestion(rl: readline.Interface, promptText: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(promptText, (answer) => resolve(answer.trim()));
  });
}

async function main() {
  if (!hasConvexAdminAccess()) {
    console.error('\nError: Local SQLite / D1 runtime is unavailable.\n');
    process.exit(1);
  }

  let email = getArg('--email') || (process.env.SUPERADMIN_EMAIL || '').trim();
  let password = getArg('--password') || (process.env.SUPERADMIN_PASSWORD || '').trim();
  let displayName = getArg('--name') || (process.env.SUPERADMIN_NAME || '').trim();

  if (!email || !password || !displayName) {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });
    try {
      if (!email) {
        email = await askQuestion(rl, 'Superadmin email address: ');
      }
      if (!displayName) {
        displayName = (await askQuestion(rl, 'Superadmin full name [Super Admin]: ')) || 'Super Admin';
      }
      if (!password) {
        password = await askQuestion(rl, 'Superadmin password (min 8 chars): ');
      }
    } finally {
      rl.close();
    }
  }

  if (!validateEmail(email.toLowerCase())) {
    console.error('Error: Invalid email address.');
    process.exit(1);
  }

  const pwError = validatePassword(password);
  if (pwError) {
    console.error(`Error: ${pwError}`);
    process.exit(1);
  }

  console.log(`\nProvisioning Superadmin user (${email.toLowerCase()}) in SQLite / D1...`);

  const result: any = await provisionConvexUser({
    email,
    password,
    displayName: displayName || 'Super Admin',
    role: 'superadmin',
    status: 'active',
  });

  console.log('\nSuperadmin provisioned successfully!');
  console.log(`  UID:    ${result.uid}`);
  console.log(`  Email:  ${result.email}`);
  console.log(`  Name:   ${result.displayName}`);
  console.log(`  Role:   ${result.role}`);
  console.log(`  Action: ${result.createdAuthUser ? 'Created new account' : 'Updated & promoted existing account'}`);
  console.log('\nYou can now sign in at /login and access /admin.\n');
}

main().catch((err) => {
  console.error('\nFailed to provision superadmin:', err?.message || err);
  process.exit(1);
});
