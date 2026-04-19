import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import { AccountPage } from '../pages/account.page';
import { ContactPage } from '../pages/contact.page';

test('create contact linked to an account', async ({ page }) => {
  test.setTimeout(240000);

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

  expect(contact.contactId).toBeTruthy();
});

