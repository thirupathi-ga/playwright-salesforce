import { test } from '@playwright/test';
import { LoginPage } from '../pages/login.page';

test('login (Salesforce CPQ)', async ({ page }) => {
  test.setTimeout(120000);
  await new LoginPage(page).login();
});

