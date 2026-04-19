import { type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type ContactInput = {
  salutation?: string;
  firstName?: string;
  lastName?: string;
  accountName: string;
  role?: string;
  poc?: boolean;
  primaryContact?: boolean;
  email: string;
};

export class ContactPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  async createContact(input: ContactInput): Promise<{ contactId: string; contactName: string }> {
    const firstName = input.firstName?.trim() || `CtF_${Date.now()}`;
    const lastName = input.lastName?.trim() || `CtL_${Date.now()}`;
    const contactName = `${firstName} ${lastName}`;

    await this.openFromAppLauncher('Contacts');
    await this.page.getByRole('button', { name: /^New$/ }).first().click();

    const form = await this.formScope(/^Save$/i, /Last Name/i);
    if (input.salutation) await this.selectPicklist(form, /Salutation/i, input.salutation);
    await form.getByLabel(/First Name/i).first().fill(firstName);
    await form.getByLabel(/Last Name/i).first().fill(lastName);
    await this.selectLookup(form, /Account Name/i, input.accountName);
    if (input.role) await this.selectPicklist(form, /\*?\s*Role/i, input.role);
    if (input.poc) await this.setCheckbox(form, /POC/i, true);
    if (input.primaryContact) await this.setCheckbox(form, /Primary Contact/i, true);
    await form.getByLabel(/Email/i).first().fill(input.email);
    await form.getByRole('button', { name: /^Save$/ }).first().click();

    const contactId = await this.waitForContactCreated(contactName);
    await this.waitForDialogToClose(form);
    return { contactId, contactName };
  }

  private async waitForContactCreated(contactName: string): Promise<string> {
    return this.waitForRecordCreated(this.recordUrlRe('Contact'), contactName, 'Contact');
  }
}
