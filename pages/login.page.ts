import { expect, type Locator, type Page } from '@playwright/test';
import { env } from '../config/env';
import { generateSalesforceTotp, millisecondsUntilNextTotpWindow } from '../utils/totp.util';
import { BasePage } from './base.page';

export class LoginPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  async login(): Promise<void> {
    await this.page.goto('/', { waitUntil: 'domcontentloaded' });

    // Salesforce may redirect; wait until we can reliably tell whether we are logged in or on the login form.
    await expect
      .poll(async () => (await this.isLoginScreen()) || /\/lightning\//i.test(this.page.url()), { timeout: 30000 })
      .toBeTruthy();

    if (await this.isLoginScreen()) {
      await this.page.locator('#username').fill(env.username);
      await this.page.locator('#password').fill(env.password);
      await this.page.locator('#Login').click();

      const loginError = this.page.locator('#error').first();
      await expect
        .poll(
          async () =>
            /\/lightning\//i.test(this.page.url()) ||
            (await loginError.isVisible().catch(() => false)) ||
            (await this.isVerifyIdentityScreen()),
          {
            timeout: 60000,
          }
        )
        .toBeTruthy();

      if (await this.isVerifyIdentityScreen()) {
        await this.completeMfaVerification();
      }

      await expect
        .poll(async () => /\/lightning\//i.test(this.page.url()) || (await loginError.isVisible().catch(() => false)), {
          timeout: 60000,
        })
        .toBeTruthy();

      if (await loginError.isVisible().catch(() => false)) {
        const msg = (await loginError.innerText().catch(() => '')).trim();
        throw new Error(`Login failed: ${msg || 'Invalid username/password or login blocked.'}`);
      }

      await this.page.waitForLoadState('domcontentloaded');
    }

    if (await this.isLoginScreen()) {
      throw new Error('Login did not complete (still on Salesforce login page). Check credentials/MFA/SSO.');
    }

    // Ensure we are in the CPQ app.
    if (!(await this.page.getByRole('heading', { name: /^Salesforce CPQ$/i, level: 1 }).first().isVisible().catch(() => false))) {
      await this.openFromAppLauncher('Salesforce CPQ');
    }

    await expect(this.page.getByRole('heading', { name: /^Salesforce CPQ$/i, level: 1 }).first()).toBeVisible();
  }

  private async isLoginScreen(): Promise<boolean> {
    return await this.page.locator('#username').isVisible().catch(() => false);
  }

  private async isVerifyIdentityScreen(): Promise<boolean> {
    const verifyHeading = this.page.getByText(/Verify Your Identity/i).first();
    const otpInput = await this.findVisibleLocator(this.mfaCodeInputCandidates());

    return (
      (await verifyHeading.isVisible().catch(() => false)) ||
      Boolean(otpInput)
    );
  }

  private async completeMfaVerification(): Promise<void> {
    const otpInput = await this.waitForVisibleLocator(this.mfaCodeInputCandidates(), 30000, 'Salesforce MFA code input');
    const verifyButton = await this.waitForVisibleLocator(this.mfaVerifyButtonCandidates(), 30000, 'Salesforce MFA verify button');
    const expiredCode = this.page.getByText(/expired verification code/i).first();
    const loginError = this.page.locator('#error').first();

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await otpInput.fill(generateSalesforceTotp());
      await verifyButton.click();

      await expect
        .poll(
          async () =>
            /\/lightning\//i.test(this.page.url()) ||
            (await expiredCode.isVisible().catch(() => false)) ||
            (await loginError.isVisible().catch(() => false)) ||
            !(await this.isVerifyIdentityScreen()),
          { timeout: 30000 }
        )
        .toBeTruthy();

      if (/\/lightning\//i.test(this.page.url()) || !(await this.isVerifyIdentityScreen())) {
        return;
      }

      if (await loginError.isVisible().catch(() => false)) {
        return;
      }

      if (await expiredCode.isVisible().catch(() => false)) {
        if (attempt === 10) break;
        await this.waitForNextTotpWindow();
        continue;
      }
    }

    throw new Error('Salesforce MFA verification failed after 10 attempts because the verification code kept expiring.');
  }

  private mfaCodeInputCandidates(): Locator[] {
    return [
      this.page.locator('input[name="otp"], input[type="tel"]').first(),
      this.page.getByLabel(/Verification Code/i).first(),
      this.page.getByRole('textbox', { name: /Verification Code/i }).first(),
    ];
  }

  private mfaVerifyButtonCandidates(): Locator[] {
    return [
      this.page.locator('#verify').first(),
      this.page.getByRole('button', { name: /^Verify$/i }).first(),
      this.page.getByText(/^Verify$/i).first(),
    ];
  }

  private async findVisibleLocator(candidates: Locator[]): Promise<Locator | null> {
    for (const candidate of candidates) {
      if (await candidate.isVisible().catch(() => false)) {
        return candidate;
      }
    }

    return null;
  }

  private async waitForVisibleLocator(candidates: Locator[], timeout: number, label: string): Promise<Locator> {
    await expect
      .poll(async () => Boolean(await this.findVisibleLocator(candidates)), { timeout })
      .toBeTruthy();

    const visible = await this.findVisibleLocator(candidates);
    if (!visible) {
      throw new Error(`${label} did not become visible within ${timeout}ms.`);
    }

    return visible;
  }

  private async waitForNextTotpWindow(): Promise<void> {
    const resumeAt = Date.now() + millisecondsUntilNextTotpWindow();

    await expect
      .poll(() => Date.now(), { timeout: Math.max(resumeAt - Date.now() + 5000, 5000) })
      .toBeGreaterThanOrEqual(resumeAt);
  }
}
