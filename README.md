
# Playwright + TypeScript Salesforce Login Framework

This is a minimal, production-friendly Playwright Test framework in TypeScript for automating Salesforce login using the Page Object Model and environment-specific configuration.

## Prerequisites

- Node.js 18+ and npm

## Install dependencies

```bash
npm install
```

## Configure environments

Update the following files with your real Salesforce endpoints and credentials:

- `.env.dev`
- `.env.qa`
- `.env.uat`
- `.env.prod`

Each file must define:

- `BASE_URL` – Salesforce login URL for that environment
- `USERNAME` – user name for UI login
- `PASSWORD` – UI password
- `MFA_CODE` – optional MFA / verification code
- `API_PASSWORD` – API password or token
- `DB_PASSWORD` – database password

## Running tests

By default the framework runs against the `dev` environment (ENV=dev).

```bash
npx playwright test
```

Or use the convenience npm scripts:

```bash
npm run test:dev
npm run test:qa
npm run test:uat
npm run test:prod
```

You can also pass the environment explicitly:

```bash
ENV=qa npx playwright test
```

On Windows, use the npm scripts (they rely on `cross-env`) instead of setting `ENV` manually.
