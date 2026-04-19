import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export class QuotePage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  async createQuote(): Promise<{ quoteId: string; quoteNumber: string }> {
    await this.openCreateQuoteDialog();

    // CPQ usually creates SBQQ__Quote__c records; some orgs use standard Quote.
    // In console apps the object can be omitted: /lightning/r/<Id>/view
    const quoteUrlRe = /\/lightning\/r\/(?:(SBQQ__Quote__c|Quote)\/)?[a-zA-Z0-9]{15,18}\//i;

    const form = await this.formScope(/^(Save|Create Quote)$/i);
    await this.submitQuoteDialog(form);
    const quoteId = await this.waitForQuoteCreated(quoteUrlRe, form);
    const quoteNumber = await this.waitForQuoteNumber();
    return { quoteId, quoteNumber };
  }

  async navigateToNextGenQuotingAndValidate(): Promise<void> {
    const nextGenAction = this.page
      .getByRole('button', { name: /NextGen\s+Quoting/i })
      .first()
      .or(this.page.getByRole('link', { name: /NextGen\s+Quoting/i }).first())
      .first();

    await nextGenAction.waitFor({ state: 'visible', timeout: 60000 });
    await nextGenAction.click().catch(async () => nextGenAction.click({ force: true }));

    await expect(this.page.getByRole('button', { name: /Guided\s+selling/i }).first()).toBeVisible({ timeout: 120000 });
    await expect(this.page.getByRole('textbox', { name: /Start Date/i }).first()).toBeVisible({ timeout: 60000 });
    await expect(this.page.getByRole('button', { name: /\bSave\b/i }).first()).toBeVisible({ timeout: 60000 });
  }

  private async submitQuoteDialog(form: Locator): Promise<void> {
    // Quote creation can be either a standard "Save" modal or a CPQ "Create Quote" wizard modal.
    const create = form.getByRole('button', { name: /^Create Quote$/i }).first();
    const save = form.getByRole('button', { name: /^Save$/i }).first();

    const isCpqWizard = await create.isVisible().catch(() => false);
    if (!isCpqWizard) {
      await save.click();
      return;
    }

    // Some orgs also require CSA Renewal Uplift.
    const csa = form.getByRole('combobox', { name: /CSA Renewal Uplift/i }).first();
    const csaText = (await csa.innerText().catch(() => '')).trim();
    if (!csaText || /--none--/i.test(csaText)) {
      await this.selectFirstPicklistOption(form, /CSA Renewal Uplift/i).catch(() => {});
    }

    await create.click();
  }

  private async waitForQuoteCreated(quoteUrlRe: RegExp, form: Locator): Promise<string> {
    const toast = this.toast();
    await expect
      .poll(
        async () =>
          quoteUrlRe.test(this.page.url()) ||
          (await toast.isVisible().catch(() => false)) ||
          !(await form.isVisible().catch(() => false)),
        { timeout: 60000 }
      )
      .toBeTruthy();

    if (!quoteUrlRe.test(this.page.url())) {
      const msg = (await toast.innerText().catch(() => '')).toLowerCase();
      if (msg.includes('error') || msg.includes('we hit a snag') || msg.includes('failed') || msg.includes('unable')) {
        throw new Error(`Quote creation failed: ${msg}`);
      }
    }

    await this.page.waitForURL(quoteUrlRe, { timeout: 60000, waitUntil: 'domcontentloaded' }).catch(() => {});
    return this.extractRecordId(this.page.url());
  }

  private async waitForQuoteNumber(): Promise<string> {
    const detailsTab = this.page.getByRole('tab', { name: /^Details$/i }).first();
    if (await detailsTab.isVisible().catch(() => false)) {
      await detailsTab.click().catch(() => {});
    }

    const label = /Quote Number|Quote #/i;
    let quoteNumber = '';
    await expect
      .poll(async () => {
        quoteNumber = (await this.readFieldValue(label)) ?? '';
        return quoteNumber.trim();
      }, { timeout: 60000 })
      .toBeTruthy();

    return quoteNumber.trim();
  }

  private async openCreateQuoteDialog(): Promise<void> {
    const newQuoteAction = this.page
      .getByRole('button', { name: /New Quote|Create Quote/i })
      .first()
      .or(this.page.getByRole('link', { name: /New Quote|Create Quote/i }).first())
      .first();
    const moreActions = this.page.getByRole('button', { name: /Show more actions|More actions/i }).first();
    const quotesTab = this.page.getByRole('tab', { name: /^Quotes$/i }).first();

    await expect
      .poll(
        async () =>
          (await newQuoteAction.isVisible().catch(() => false)) ||
          (await moreActions.isVisible().catch(() => false)) ||
          (await quotesTab.isVisible().catch(() => false)),
        { timeout: 60000 }
      )
      .toBeTruthy();

    if (await newQuoteAction.isVisible().catch(() => false)) {
      await newQuoteAction.click().catch(async () => newQuoteAction.click({ force: true }));
      return;
    }

    if (await moreActions.isVisible().catch(() => false)) {
      await moreActions.click();
      const menuItem = this.page.getByRole('menuitem', { name: /New Quote|Create Quote/i }).first();
      await menuItem.waitFor({ state: 'visible', timeout: 15000 });
      await menuItem.click().catch(async () => menuItem.click({ force: true }));
      return;
    }

    await quotesTab.click();
    await this.page.getByRole('button', { name: /^New$/ }).first().click();
  }

  private async readFieldValue(label: RegExp): Promise<string | undefined> {
    // Try common Lightning layouts (highlights + details).
    const containers = [
      this.page.locator('records-highlights-details-item').filter({ hasText: label }).first(),
      this.page.locator('records-record-layout-item').filter({ hasText: label }).first(),
      this.page.locator('.slds-form-element').filter({ hasText: label }).first(),
    ];

    for (const c of containers) {
      if (!(await c.isVisible().catch(() => false))) continue;

      const control = c.locator('.slds-form-element__control').first();
      const valueCandidates = [
        control.locator('lightning-formatted-text, lightning-formatted-number, lightning-formatted-email').first(),
        control.locator('a').first(),
        c.locator('lightning-formatted-text, lightning-formatted-number, lightning-formatted-email').first(),
        c.locator('a').first(),
        c.locator('span.slds-truncate').last(),
      ];

      for (const v of valueCandidates) {
        const txt = (await v.innerText().catch(() => '')).trim();
        if (txt && !label.test(txt)) return txt;
      }
    }

    return undefined;
  }
}
