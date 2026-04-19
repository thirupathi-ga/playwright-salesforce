import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type AccountInput = {
  name?: string;
  phone?: string;
  website?: string;
  billingStreet?: string;
  billingCity?: string;
  billingState?: string;
  billingZip?: string;
  billingCountry?: string;
  estdTotalPotTechs?: string;
  primaryExistingSoftware?: string;
};

export class AccountPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  async createAccount(input: AccountInput): Promise<{ accountId: string; accountName: string }> {
    const uniq = Math.random().toString(36).slice(2, 8);
    const accountName = input.name?.trim() || `AutoAcc_${uniq}_${Date.now()}`;

    await this.openFromAppLauncher('Accounts');
    await this.page.getByRole('button', { name: /^New$/ }).first().click();
    await this.selectCustomerRecordTypeIfPresent();

    const form = await this.formScope(/^Save$/i, /Account Name/i);
    await this.fillAccountForm(form, accountName, uniq, input);
    await form.getByRole('button', { name: /^Save$/ }).first().click();

    const accountId = await this.waitForAccountCreated(accountName);
    await this.waitForDialogToClose(form);
    return { accountId, accountName };
  }

  private async selectCustomerRecordTypeIfPresent(): Promise<void> {
    const recordTypeDialog = this.page.locator('[role="dialog"]').filter({ hasText: /Select a record type/i }).first();

    // Avoid waiting the full timeout when record-type selection is not enabled for the object.
    // Race between the record-type dialog and the actual "New Account" form showing up.
    const newAccountFormDialog = this.page
      .locator('[role="dialog"]')
      .filter({ has: this.page.getByRole('button', { name: /^Save$/i }) })
      .first();

    await Promise.race([
      recordTypeDialog.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {}),
      newAccountFormDialog.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {}),
    ]);
    if (!(await recordTypeDialog.isVisible().catch(() => false))) return;

    const customer = recordTypeDialog.getByRole('radio', { name: /Customer(\s+Account)?/i }).first();
    if ((await customer.count().catch(() => 0)) > 0) {
      await customer.click().catch(async () => customer.click({ force: true }));
    } else {
      const firstRadio = recordTypeDialog.locator('[role="radio"], input[type="radio"]').first();
      await firstRadio.click().catch(async () => firstRadio.click({ force: true }));
    }

    await recordTypeDialog.getByRole('button', { name: /^Next$/ }).click();
    await recordTypeDialog.waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {});
  }

  private async fillAccountForm(form: Locator, accountName: string, uniq: string, input: AccountInput): Promise<void> {
    const fillByApiNameOrLabel = async (apiName: string, label: RegExp, value: string): Promise<void> => {
      const byApiName = form.locator(`input[name="${apiName}"], textarea[name="${apiName}"]`).first();
      if ((await byApiName.count().catch(() => 0)) > 0) {
        await byApiName.fill(value);
        return;
      }
      await form.getByLabel(label).first().fill(value);
    };

    await fillByApiNameOrLabel('Name', /Account Name|Name/i, accountName);

    const phone = input.phone ?? `${Math.floor(1000000000 + Math.random() * 9000000000)}`;
    const website = input.website ?? `auto-${uniq}.example.test`;
    const street = input.billingStreet ? `${input.billingStreet} ${uniq}` : undefined;

    await fillByApiNameOrLabel('Phone', /Phone/i, phone);

    // Avoid matching nearby "No Website Exists" checkbox by preferring api-name lookup.
    await fillByApiNameOrLabel('Website', /Website/i, website);

    if (street) {
      await fillByApiNameOrLabel('BillingStreet', /Billing Street|Street/i, street);
    }

    if (input.billingCity) {
      await fillByApiNameOrLabel('BillingCity', /Billing City|City/i, input.billingCity);
    }

    if (input.billingZip) {
      await fillByApiNameOrLabel('BillingPostalCode', /Billing Zip|Zip|Postal/i, input.billingZip);
    }

    if (input.estdTotalPotTechs) {
      await form.getByLabel(/Estd_Total_Pot_Techs|Estimated Technician Count/i).first().fill(input.estdTotalPotTechs);
    }

    if (input.primaryExistingSoftware) {
      await this.selectPicklist(form, /Primary Existing Software|PrimaryExistingSoftware/i, input.primaryExistingSoftware);
    }
    if (input.billingCountry) {
      await this.selectPicklist(form, /Billing Country|Country/i, input.billingCountry);
    }
    if (input.billingState) {
      await this.selectPicklist(form, /Billing State|State/i, input.billingState);
    }
  }

  private async waitForAccountCreated(accountName: string): Promise<string> {
    const urlRe = this.recordUrlRe('Account');
    const duplicates = this.page.getByRole('dialog', { name: /Similar Records Exist/i }).first();
    return this.waitForRecordCreated(urlRe, accountName, 'Account', [
      {
        locator: duplicates,
        dismiss: duplicates.getByRole('button', { name: /Close error dialog/i }).first(),
        errorMessage: 'Account blocked by duplicate rule (Similar Records Exist).',
      },
    ]);
  }
}
