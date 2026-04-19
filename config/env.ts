import * as dotenv from 'dotenv';
import * as path from 'path';
import { existsSync } from 'fs';

export type EnvName = 'qa' | 'uat1' | 'uat2' | 'uat3' | 'uat4';

export type EnvConfig = {
  baseUrl: string;
  username: string;
  password: string;
  aeUser: string;
};

function loadEnvFile(envName: EnvName): void {
  const file = path.resolve(process.cwd(), `.env.${envName}`);
  if (existsSync(file)) {
    // Local runs typically rely on `.env.<env>` files. If the machine has stale OS-level env vars
    // (common when switching sandboxes), they can accidentally override the file values.
    // In CI, prefer pipeline-provided env vars, so we don't override there.
    dotenv.config({ path: file, override: !process.env.CI });
  }
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value.replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
}

function resolveEnvName(): EnvName {
  const envName = (process.env.ENV ?? 'qa').toLowerCase().trim();
  const allowed: EnvName[] = ['qa', 'uat1', 'uat2', 'uat3', 'uat4'];
  if (!allowed.includes(envName as EnvName)) {
    throw new Error(`Invalid ENV="${envName}". Supported: ${allowed.join(', ')}`);
  }
  return envName as EnvName;
}

export const envName: EnvName = resolveEnvName();
loadEnvFile(envName);

export const env: EnvConfig = {
  baseUrl: required('BASE_URL'),
  username: required('SF_USERNAME'),
  password: required('SF_PASSWORD'),
  // Used by Opportunity creation flow (lookup field). Can differ per environment/org.
  aeUser: process.env.SF_AE_USER?.trim() || 'Test_AE User',
};
