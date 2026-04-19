import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import { AccountPage } from '../pages/account.page';
import { ContactPage } from '../pages/contact.page';
import { OpportunityPage } from '../pages/opportunity.page';
import { env } from '../config/env';

test('end-to-end: Account -> Contact -> Opportunity', async ({ page }) => {
  test.setTimeout(300000);

  await new LoginPage(page).login();

  const account = await new AccountPage(page).createAccount({
    billingCountry: 'United States',
    billingState: 'CA',
    billingZip: '94105',
    billingStreet: '555 Market St',
    billingCity: 'San Francisco',
    estdTotalPotTechs: '40',
    primaryExistingSoftware: 'Acowin',
  });

  const contact = await new ContactPage(page).createContact({
    salutation: 'Mr.',
    role: 'Sales Manager',
    poc: true,
    primaryContact: true,
    accountName: account.accountName,
    email: `auto+${Date.now()}@example.test`,
  });

  const opportunityPage = new OpportunityPage(page);
  const opportunity = await opportunityPage.createOpportunity({
    accountName: account.accountName,
    aeUser: env.aeUser,
  });

  expect(account.accountId).toBeTruthy();
  expect(contact.contactId).toBeTruthy();
  expect(opportunity.opportunityId).toBeTruthy();
});
