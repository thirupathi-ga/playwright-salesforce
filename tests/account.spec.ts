import { test, expect } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import { AccountPage } from '../pages/account.page';

test('create account', async ({ page }) => {
  test.setTimeout(180000);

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

  expect(account.accountId).toBeTruthy();
});

