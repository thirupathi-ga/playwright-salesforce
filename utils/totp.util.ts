type OtplibModule = {
  generateSync(options: {
    secret: string;
    digits?: number;
    period?: number;
    strategy?: 'totp' | 'hotp';
  }): string;
};

const { generateSync } = require('otplib') as OtplibModule;

function resolveSecret(secret = process.env.SF_MFA_SECRET): string {
  const value = secret?.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').replace(/\s+/g, '');
  if (!value) {
    throw new Error('Missing required environment variable: SF_MFA_SECRET');
  }
  return value;
}

export function generateSalesforceTotp(secret = process.env.SF_MFA_SECRET): string {
  return generateSync({
    secret: resolveSecret(secret),
    digits: 6,
    period: 30,
    strategy: 'totp',
  });
}

export function millisecondsUntilNextTotpWindow(now = Date.now(), bufferMs = 1500): number {
  const stepMs = 30_000;
  const elapsed = now % stepMs;
  return Math.max(stepMs - elapsed + bufferMs, bufferMs);
}
