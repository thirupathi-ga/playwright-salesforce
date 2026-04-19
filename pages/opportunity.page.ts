import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type OpportunityInput = {
  accountName: string;
  type?: 'createOpportunity' | 'upsellOpportunity' | 'proUpsellOpportunity';
  sizeSegment?: 'Corporate' | 'Enterprise' | string;
  aeUser?: string;
};

export class OpportunityPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  async createOpportunity(input: OpportunityInput): Promise<{ opportunityId: string }> {
    // IMPORTANT: Your org creates Opportunities from the Contact record using "Activity / Create Opportunity".
    // This method assumes the browser is already on a Contact record page (e.g., right after createContact()).
    await this.openCreateOpportunityFromContact();
    const modal = await this.opportunityModal();

    const type = input.type ?? 'createOpportunity';
    await this.selectOpportunityType(modal, type);

    if (type === 'createOpportunity') {
      await this.fillCreateOpportunityFields(modal, {
        aeUser: input.aeUser ?? 'Test_AE User',
        sizeSegment: input.sizeSegment ?? 'Corporate',
      });
    }

    await modal.getByRole('button', { name: /^Submit$/i }).first().click();
    await expect(this.page.getByText(/Opportunity created successfully/i).first()).toBeVisible({ timeout: 60000 });

    // In this org the modal stays open and only shows a success banner (no direct link).
    // Close it first so we can interact with the Contact page behind it.
    await this.closeModalIfVisible(modal);

    const opportunityId = await this.navigateToCreatedOpportunity(input.accountName);
    return { opportunityId };
  }

  private async openCreateOpportunityFromContact(): Promise<void> {
    const candidates = this.createOpportunityActionCandidates();

    // First: wait for the real Contact action button/link to render.
    // IMPORTANT: don't immediately fall back to the overflow menu because that menu button is often visible
    // before the action list finishes hydrating (which causes flaky "menu item not found" failures).
    await expect
      .poll(
        async () => {
          for (const c of candidates) {
            if (await c.isVisible().catch(() => false)) return true;
          }
          return false;
        },
        { timeout: 20000 }
      )
      .toBeTruthy()
      .catch(() => {});

    for (const c of candidates) {
      if (await c.isVisible().catch(() => false)) {
        await c.click();
        return;
      }
    }

    // Fallback: sometimes the action is under the record action overflow menu.
    const moreActions = this.page.getByRole('button', { name: /Show more actions|More actions/i }).first();
    await moreActions.waitFor({ state: 'visible', timeout: 10000 });
    await moreActions.click();
    const menuItem = this.page.getByRole('menuitem', { name: this.createOpportunityActionNameRe() }).first();
    await menuItem.waitFor({ state: 'visible', timeout: 10000 });
    await menuItem.click();
  }

  private createOpportunityActionNameRe(): RegExp {
    return /(?:Log Activity\s*\/\s*)?Create\s*(?:OPP|Opportunity)/i;
  }

  private createOpportunityActionCandidates(): Locator[] {
    const actionName = this.createOpportunityActionNameRe();

    return [
      // Prefer accessible roles first; Salesforce can render the same action as a button, link, or plain text trigger.
      this.page.getByRole('button', { name: actionName }).first(),
      this.page.getByRole('link', { name: actionName }).first(),
      this.page.locator('button[title*="Create OPP" i], button[aria-label*="Create OPP" i]').first(),
      this.page
        .locator(
          'button[title*="Create Opportunity" i], button[aria-label*="Create Opportunity" i], a[title*="Create Opportunity" i], a[aria-label*="Create Opportunity" i]'
        )
        .first(),
      this.page.getByText(actionName).first(),
    ];
  }

  private async opportunityModal(): Promise<Locator> {
    const modal = this.page
      .locator('[role="dialog"]')
      .filter({ has: this.page.getByRole('button', { name: /^Submit$/i }) })
      .first();
    await modal.waitFor({ state: 'visible', timeout: 30000 });
    return modal;
  }

  private async selectOpportunityType(modal: Locator, type: OpportunityInput['type']): Promise<void> {
    const byType: Record<NonNullable<OpportunityInput['type']>, RegExp> = {
      createOpportunity: /create opportunity/i,
      upsellOpportunity: /upsell opportunity/i,
      proUpsellOpportunity: /pro\s*upsell opportunity/i,
    };
    const label = byType[type ?? 'createOpportunity'];

    // Lightning radios often render an <input> plus an overlay <span>. Clicking the input can fail with
    // "… intercepts pointer events", so prefer clicking the label/container.
    const lightningRadio = modal.locator('.slds-radio').filter({ hasText: label }).first();
    const labelEl = modal.locator('label').filter({ hasText: label }).first();
    const radioByRole = modal.getByRole('radio', { name: label }).first();

    if (await lightningRadio.isVisible().catch(() => false)) {
      await lightningRadio.click({ force: true });
      return;
    }
    if (await labelEl.isVisible().catch(() => false)) {
      await labelEl.click({ force: true });
      return;
    }

    // Last resort (varies by org/theme).
    await radioByRole.click({ force: true });
  }

  private async fillCreateOpportunityFields(modal: Locator, input: { aeUser: string; sizeSegment: string }): Promise<void> {
    // Connect Method / Type / Channel / Size Segment are Lightning picklists.
    await this.selectPicklist(modal, /Connect Method/i, 'Call');
    await this.selectPicklist(modal, /Connect Type/i, 'DM');
    await this.selectPicklist(modal, /Primary Channel/i, 'MKTG');
    await this.selectPicklist(modal, /Size Segment/i, input.sizeSegment);

    // Dates: use en-US formatting to match most Salesforce org locales (mm/dd/yyyy).
    const today = new Date().toLocaleDateString('en-US');
    await modal.getByLabel(/Connect Date/i).first().fill(today);
    const discoveryRe = /Discover(y)?\s*Call Date/i;
    await modal
      .getByLabel(discoveryRe)
      .first()
      .fill(today)
      .catch(async () => {
        // Compound date/time fields often don't associate the label to the date input.
        const field = modal.locator('.slds-form-element').filter({ hasText: discoveryRe }).first();
        await field.locator('input').first().fill(today);
      });

    // AE is a lookup.
    await this.selectLookup(modal, /AE|Account Executive/i, input.aeUser);
  }

  private async navigateToCreatedOpportunity(accountName: string): Promise<string> {
    const urlRe = this.recordUrlRe('Opportunity');

    // Best case: the flow navigates directly to the Opportunity record.
    if (urlRe.test(this.page.url())) return this.extractRecordId(this.page.url());

    // Expected org behavior (per your screenshots): hover the Account link on the Contact page and open the newly
    // created Opportunity from the hover card (Opportunities list). This is the most reliable path in console apps.
    const accountLink = this.page.getByRole('link', { name: new RegExp(this.escapeRegExp(accountName), 'i') }).first();
    await expect(accountLink).toBeVisible({ timeout: 20000 });
    await accountLink.scrollIntoViewIfNeeded().catch(() => {});

    const oppHrefSelector = 'a[href*="/lightning/r/006"], a[href*="/lightning/r/Opportunity/006"]';
    const popover = this.page
      .locator('.slds-popover, [role="dialog"], [role="tooltip"]')
      .filter({ hasText: /Opportunities/i })
      .first();

    const today = new Date().toLocaleDateString('en-US');
    const accountRe = new RegExp(this.escapeRegExp(accountName), 'i');
    const todayRe = new RegExp(`\\b${this.escapeRegExp(today)}\\b`);

    for (let attempt = 0; attempt < 3 && !urlRe.test(this.page.url()); attempt += 1) {
      await accountLink.hover().catch(() => {});
      await popover.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});

      // Wait for the Opportunity link to hydrate inside the hover card (it often renders after the popover).
      const anyOppLink = popover.locator(oppHrefSelector).first();
      await anyOppLink.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});

      const candidates = [
        popover.locator(oppHrefSelector).filter({ hasText: accountRe }).filter({ hasText: todayRe }).first(),
        popover.locator(oppHrefSelector).filter({ hasText: accountRe }).first(),
        anyOppLink,
      ];

      let link: Locator | null = null;
      for (const c of candidates) {
        if (await c.isVisible().catch(() => false)) {
          link = c;
          break;
        }
      }
      if (!link) continue;
      await link.scrollIntoViewIfNeeded().catch(() => {});

      const href = await link.getAttribute('href').catch(() => null);
      if (href && href.startsWith('/')) {
        // Most stable in console apps: direct navigation to the record URL.
        await this.page.goto(href, { waitUntil: 'domcontentloaded' });
      } else {
        await link.click({ force: true }).catch(() => {});
      }
    }

    await this.page.waitForURL(urlRe, { timeout: 60000, waitUntil: 'domcontentloaded' });
    return this.extractRecordId(this.page.url());
  }

  private async closeModalIfVisible(modal: Locator): Promise<void> {
    if (!(await modal.isVisible().catch(() => false))) return;

    const closeCandidates = [
      modal.getByRole('button', { name: /Close|Done|OK/i }).first(),
      modal.locator('button[title="Close"], button.slds-modal__close').first(),
    ];

    for (const c of closeCandidates) {
      if (await c.isVisible().catch(() => false)) {
        await c.click({ force: true }).catch(() => {});
        break;
      }
    }

    await modal.waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  }
}
