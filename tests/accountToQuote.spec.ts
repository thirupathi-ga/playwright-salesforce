import { test } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import { AccountPage } from '../pages/account.page';
import { ContactPage } from '../pages/contact.page';
import { OpportunityPage } from '../pages/opportunity.page';
import { QuotePage } from '../pages/quote.page';
import { env } from '../config/env';

test('end-to-end: Account -> Contact -> Opportunity -> Quote', async ({ page }) => {
  test.setTimeout(360000);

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

  await new ContactPage(page).createContact({
    salutation: 'Mr.',
    role: 'Sales Manager',
    poc: true,
    primaryContact: true,
    accountName: account.accountName,
    email: `auto+${Date.now()}@example.test`,
  });

  await new OpportunityPage(page).createOpportunity({
    accountName: account.accountName,
    aeUser: env.aeUser,
  });

  const quotePage = new QuotePage(page);
  await quotePage.createQuote();
  await quotePage.navigateToNextGenQuotingAndValidate();
});
