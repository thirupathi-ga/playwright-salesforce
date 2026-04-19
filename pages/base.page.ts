import { expect, type Locator, type Page } from '@playwright/test';

type SaveBlocker = {
  locator: Locator;
  errorMessage: string;
  dismiss?: Locator;
};

export class BasePage {
  constructor(protected readonly page: Page) {}

  protected toast(): Locator {
    // Lightning toast lives in a portal at page root.
    return this.page.locator('div.toastContainer [role="alert"], lightning-toast').first();
  }

  protected recordUrlRe(objectApiName: string): RegExp {
    // In Salesforce console apps, record URLs can be either:
    // 1) /lightning/r/<ObjectApiName>/<Id>/view
    // 2) /lightning/r/<Id>/view  (object omitted, inferred from Id prefix)
    //
    // To keep waits stable, we allow both patterns. For common objects we also constrain by Id prefix.
    const prefixByObject: Record<string, string> = {
      Account: '001',
      Contact: '003',
      Opportunity: '006',
    };

    const prefix = prefixByObject[objectApiName];
    if (prefix) {
      return new RegExp(
        `/lightning/r/(?:${this.escapeRegExp(objectApiName)}/)?${prefix}[a-zA-Z0-9]{12,15}/`,
        'i'
      );
    }

    return new RegExp(`/lightning/r/${this.escapeRegExp(objectApiName)}/[a-zA-Z0-9]{15,18}/`, 'i');
  }

  protected extractRecordId(url: string): string {
    const m = url.match(/\/([a-zA-Z0-9]{15,18})(?:\/|$)/);
    if (!m) throw new Error(`URL does not contain a Salesforce record id (15/18): ${url}`);
    return m[1];
  }

  protected async openFromAppLauncher(name: string): Promise<void> {
    const nameRe = new RegExp(`^\\s*${this.escapeRegExp(name)}\\s*$`, 'i');

    // Fast path: if the module/object already exists as a top navigation tab, prefer it.
    // This avoids unnecessary App Launcher usage and is usually more stable/faster.
    const globalNav = this.page.getByRole('navigation', { name: /Global/i }).first();
    const globalTab = globalNav.getByRole('link', { name: nameRe }).first();
    if (await globalTab.isVisible().catch(() => false)) {
      await globalTab.click();
      return;
    }

    // Wait until either Lightning shell is ready or we got redirected to login.
    await expect
      .poll(
        async () =>
          (await this.page.getByRole('textbox', { name: /Username/i }).first().isVisible().catch(() => false)) ||
          (await this.page.getByRole('button', { name: /App Launcher/i }).first().isVisible().catch(() => false)) ||
          (await this.page.locator('button[title="App Launcher"], button[aria-label="App Launcher"]').first().isVisible().catch(() => false)),
        { timeout: 30000 }
      )
      .toBeTruthy();

    const onLogin = await this.page.getByRole('textbox', { name: /Username/i }).first().isVisible().catch(() => false);
    if (onLogin) throw new Error(`Cannot open App Launcher while on Salesforce login page. Attempted to open: ${name}`);

    const launcherCandidates = [
      this.page.getByRole('button', { name: /App Launcher/i }).first(),
      this.page.locator('button[title="App Launcher"], button[aria-label="App Launcher"]').first(),
    ];

    for (const c of launcherCandidates) {
      if (await c.isVisible().catch(() => false)) {
        await c.click();
        break;
      }
    }

    // IMPORTANT: Do NOT use the global header search (placeholder "Search...").
    // App Launcher search has a distinct placeholder ("Search apps and items") and is what we need here.
    const search = this.page.locator('input[placeholder*="Search apps and items"]').first();
    await search.waitFor({ state: 'visible', timeout: 15000 });
    await search.fill(name);

    const results = [
      this.page.getByRole('option', { name: nameRe }),
      this.page.getByRole('link', { name: nameRe }),
      this.page.getByRole('button', { name: nameRe }),
      this.page.locator(`[title="${name}"]`),
      this.page.getByText(nameRe),
      this.page.locator('a,button,span').filter({ hasText: nameRe }),
    ];

    // Wait until the search produced at least one matching result.
    await expect
      .poll(async () => {
        for (const r of results) {
          if ((await r.count().catch(() => 0)) > 0) return true;
        }
        return false;
      })
      .toBeTruthy();

    for (const r of results) {
      if ((await r.count().catch(() => 0)) === 0) continue;
      // Avoid a race between "isVisible" and "click". Just try clicking with a small timeout.
      try {
        await r.first().click({ timeout: 15000, force: true });
        return;
      } catch {
        // try next candidate
      }
    }

    throw new Error(`App Launcher result not found for: ${name}`);
  }

  protected async formScope(saveButtonName: RegExp = /^Save$/i, requiredFieldLabel?: RegExp): Promise<Locator> {
    if (requiredFieldLabel) {
      const specificDialog = this.page
        .locator('[role="dialog"]')
        .filter({ has: this.page.getByRole('button', { name: saveButtonName }) })
        .filter({ has: this.page.getByLabel(requiredFieldLabel).first() })
        .first();

      await specificDialog.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
      if (await specificDialog.isVisible().catch(() => false)) return specificDialog;
    }

    const dialog = this.page
      .locator('[role="dialog"]')
      .filter({ has: this.page.getByRole('button', { name: saveButtonName }) })
      .first();

    await Promise.race([
      dialog.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
      this.page.getByRole('button', { name: saveButtonName }).first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    ]);

    if (await dialog.isVisible().catch(() => false)) return dialog;
    return this.page.locator('main').first();
  }

  protected async waitForRecordCreated(
    urlRe: RegExp,
    recordName: string,
    entityName: string,
    blockers: SaveBlocker[] = []
  ): Promise<string> {
    const toast = this.toast();

    await expect
      .poll(
        async () => {
          if (urlRe.test(this.page.url())) return true;
          if (await toast.isVisible().catch(() => false)) return true;

          for (const blocker of blockers) {
            if (await blocker.locator.isVisible().catch(() => false)) return true;
          }

          return false;
        },
        { timeout: 30000 }
      )
      .toBeTruthy();

    for (const blocker of blockers) {
      if (!(await blocker.locator.isVisible().catch(() => false))) continue;
      if (blocker.dismiss && (await blocker.dismiss.isVisible().catch(() => false))) {
        await blocker.dismiss.click({ force: true }).catch(() => {});
      }
      throw new Error(blocker.errorMessage);
    }

    if (await toast.isVisible().catch(() => false)) {
      const msg = (await toast.innerText().catch(() => '')).toLowerCase();
      if (msg.includes('error') || msg.includes('we hit a snag') || msg.includes('failed') || msg.includes('unable')) {
        throw new Error(`${entityName} save failed: ${msg}`);
      }
    }

    if (!urlRe.test(this.page.url())) {
      const toastLink = this.page.getByRole('link', { name: new RegExp(this.escapeRegExp(recordName), 'i') }).first();
      if (await toastLink.isVisible().catch(() => false)) {
        await toastLink.click({ force: true });
      }
      await this.page.waitForURL(urlRe, { timeout: 30000, waitUntil: 'domcontentloaded' });
    }

    return this.extractRecordId(this.page.url());
  }

  protected async waitForDialogToClose(form: Locator): Promise<void> {
    const role = await form.getAttribute('role').catch(() => null);
    if (role !== 'dialog') return;

    await form.waitFor({ state: 'hidden', timeout: 15000 }).catch(async () => {
      const close = form.getByRole('button', { name: /Cancel and close|Close|Cancel/i }).first();
      if (await close.isVisible().catch(() => false)) {
        await close.click({ force: true }).catch(() => {});
      }
      await form.waitFor({ state: 'hidden', timeout: 15000 });
    });
  }

  protected async selectPicklist(scope: Locator, label: RegExp, value: string): Promise<void> {
    const comboByRole = scope.getByRole('combobox', { name: label }).first();
    const comboByLabel = scope.getByLabel(label).first();
    let combo: Locator | null = null;

    if (await comboByRole.isVisible().catch(() => false)) {
      await comboByRole.scrollIntoViewIfNeeded().catch(() => {});
      await comboByRole.click();
      combo = comboByRole;
    } else if (await comboByLabel.isVisible().catch(() => false)) {
      await comboByLabel.scrollIntoViewIfNeeded().catch(() => {});
      await comboByLabel.click({ force: true });
      combo = comboByLabel;
    } else {
      // Lightning sometimes renders the combobox without an accessible name next to the label text.
      await scope.evaluate((el: any) => {
        try {
          el.scrollTop = el.scrollHeight;
        } catch {}
      }).catch(() => {});

      await scope.getByText(label).first().scrollIntoViewIfNeeded().catch(() => {});
      const field = scope.locator('[role="listitem"], li, div').filter({ hasText: label }).first();
      const unnamed = field.getByRole('combobox').first();
      if (!(await unnamed.isVisible().catch(() => false))) {
        throw new Error(`Picklist not found for label: ${label}`);
      }
      await unnamed.scrollIntoViewIfNeeded().catch(() => {});
      await unnamed.click({ force: true });
      combo = unnamed;
    }

    // Some Salesforce modals render picklists as native <select> elements (faster/more stable to set via selectOption).
    // Example: "Log Activity / Create Opportunity" popup in your org.
    const isNativeSelect = await combo
      .evaluate((el: Element) => el.tagName.toLowerCase() === 'select')
      .catch(() => false);
    if (isNativeSelect) {
      await combo
        .selectOption({ label: value })
        .catch(async () => {
          const optValue = await combo.evaluate((el: HTMLSelectElement, v: string) => {
            const want = v.trim().toLowerCase();
            const match = Array.from(el.options).find((o) => o.label.trim().toLowerCase() === want);
            return match?.value ?? null;
          }, value);
          if (!optValue) throw new Error(`Option not found for ${label}: ${value}`);
          await combo.selectOption(optValue);
        });
      return;
    }

    const option = this.page
      .getByRole('option', { name: new RegExp(`^\\s*${this.escapeRegExp(value)}\\s*$`, 'i') })
      .first();

    // Let Playwright wait for the option to appear; avoid brittle "isVisible" probes.
    await option.click({ timeout: 15000 }).catch(async () => {
      const valueRe = new RegExp(`^\\s*${this.escapeRegExp(value)}\\s*$`, 'i');
      const listbox = this.page.locator('[role="listbox"]').filter({ hasText: valueRe }).first();
      await listbox.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});

      const byText = listbox.getByText(valueRe).first();
      if (await byText.isVisible().catch(() => false)) {
        await byText.click({ timeout: 15000 });
        return;
      }

      await this.page.locator(`[title="${value}"]`).first().click({ timeout: 15000 });
    });
  }

  protected async selectFirstPicklistOption(scope: Locator, label: RegExp): Promise<void> {
    const comboByRole = scope.getByRole('combobox', { name: label }).first();
    const comboByLabel = scope.getByLabel(label).first();

    if (await comboByRole.isVisible().catch(() => false)) {
      await comboByRole.scrollIntoViewIfNeeded().catch(() => {});
      await comboByRole.click();
    } else if (await comboByLabel.isVisible().catch(() => false)) {
      await comboByLabel.scrollIntoViewIfNeeded().catch(() => {});
      await comboByLabel.click({ force: true });
    } else {
      await scope.getByText(label).first().scrollIntoViewIfNeeded().catch(() => {});
      const field = scope.locator('[role="listitem"], li, div').filter({ hasText: label }).first();
      const unnamed = field.getByRole('combobox').first();
      if (!(await unnamed.isVisible().catch(() => false))) {
        throw new Error(`Picklist not found for label: ${label}`);
      }
      await unnamed.click({ force: true });
    }

    const options = this.page.getByRole('option');
    const count = await options.count().catch(() => 0);
    for (let i = 0; i < Math.min(count, 30); i += 1) {
      const opt = options.nth(i);
      const text = (await opt.innerText().catch(() => '')).trim();
      if (!text || /--none--/i.test(text)) continue;
      if (await opt.isVisible().catch(() => false)) {
        await opt.click();
        return;
      }
    }

    throw new Error(`No selectable options found for picklist: ${label}`);
  }

  protected async selectLookup(scope: Locator, label: RegExp, value: string): Promise<void> {
    // Try to bring the field into view inside scrolling modals before searching for inputs.
    await scope.getByText(label).first().scrollIntoViewIfNeeded().catch(() => {});

    const fieldByText = scope.locator('.slds-form-element').filter({ hasText: label }).first();
    const candidates = [
      scope.getByRole('combobox', { name: label }).locator('input').first(),
      scope.getByRole('textbox', { name: label }).first(),
      scope.getByLabel(label).first(),
      fieldByText.locator('input[placeholder*="Search"], input').first(),
      scope.locator('input[placeholder*="Search"]').first(),
    ];

    let input: Locator | undefined;
    for (const c of candidates) {
      if ((await c.count().catch(() => 0)) === 0) continue;
      await c.scrollIntoViewIfNeeded().catch(() => {});
      if (await c.isVisible().catch(() => false)) {
        input = c;
        break;
      }
    }
    if (!input) throw new Error(`Lookup input not found for label: ${label}`);

    await input.click({ force: true });
    await input.fill(value);

    const listboxes = this.page.getByRole('listbox');
    const noResults = this.page.getByText(/No Result Found|No results found|No results/i).first();
    const advancedSearch = this.page.getByRole('dialog', { name: /Advanced Search/i }).first();

    await expect
      .poll(
        async () => {
          if (await noResults.isVisible().catch(() => false)) return true;
          if (await advancedSearch.isVisible().catch(() => false)) return true;

          const count = await listboxes.count().catch(() => 0);
          for (let i = 0; i < Math.min(count, 10); i += 1) {
            const lb = listboxes.nth(i);
            if (!(await lb.isVisible().catch(() => false))) continue;
            const optCount = await lb.locator('[role="option"]').count().catch(() => 0);
            if (optCount > 0) return true;
          }
          return false;
        },
        { timeout: 15000 }
      )
      .toBeTruthy();

    if (await noResults.isVisible().catch(() => false)) {
      throw new Error(`No lookup results for ${label}: "${value}"`);
    }

    if (await advancedSearch.isVisible().catch(() => false)) {
      await this.selectLookupFromAdvancedSearch(advancedSearch, value);
      return;
    }

    // Pick the first visible listbox that has options (Salesforce renders lookup results in a portal under <body>).
    let listbox: Locator | undefined;
    const lbCount = await listboxes.count().catch(() => 0);
    for (let i = 0; i < Math.min(lbCount, 10); i += 1) {
      const lb = listboxes.nth(i);
      if (!(await lb.isVisible().catch(() => false))) continue;
      const optCount = await lb.locator('[role="option"]').count().catch(() => 0);
      if (optCount > 0) {
        listbox = lb;
        break;
      }
    }
    if (!listbox) throw new Error(`Lookup results listbox not found for ${label}`);

    const exact = listbox.getByRole('option', { name: new RegExp(`^\\s*${this.escapeRegExp(value)}\\s*$`, 'i') }).first();
    const contains = listbox.getByRole('option').filter({ hasText: new RegExp(this.escapeRegExp(value), 'i') }).first();

    if (await exact.isVisible().catch(() => false)) {
      await exact.click();
    } else {
      await contains.click().catch(async () => {
        await listbox!.getByRole('option').first().click();
      });
    }

    await expect
      .poll(
        async () =>
          (await advancedSearch.isVisible().catch(() => false)) ||
          !(await listbox!.isVisible().catch(() => false)),
        { timeout: 15000 }
      )
      .toBeTruthy();

    if (await advancedSearch.isVisible().catch(() => false)) {
      await this.selectLookupFromAdvancedSearch(advancedSearch, value);
      return;
    }
  }

  protected async setCheckbox(scope: Locator, label: RegExp, checked: boolean): Promise<void> {
    const box = scope.getByRole('checkbox', { name: label }).first();

    const isChecked = async () => await box.isChecked().catch(() => false);
    if (checked && (await isChecked())) return;
    if (!checked && !(await isChecked())) return;

    const clickLabelOrFaux = async () => {
      const id = await box.getAttribute('id').catch(() => null);
      if (id) {
        const byFor = scope.locator(`label[for="${id}"]`).first();
        if (await byFor.isVisible().catch(() => false)) {
          await byFor.click({ force: true });
          return;
        }
      }

      const faux = box.locator('..').locator('.slds-checkbox_faux').first();
      if (await faux.isVisible().catch(() => false)) {
        await faux.click({ force: true });
        return;
      }

      await box.click({ force: true });
    };

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (checked) {
        await box.check({ force: true }).catch(async () => clickLabelOrFaux());
      } else {
        await box.uncheck({ force: true }).catch(async () => clickLabelOrFaux());
      }

      if (checked && (await isChecked())) return;
      if (!checked && !(await isChecked())) return;

      await clickLabelOrFaux();
      if (checked && (await isChecked())) return;
      if (!checked && !(await isChecked())) return;

      await box.focus().catch(() => {});
      await this.page.keyboard.press('Space').catch(() => {});
      if (checked && (await isChecked())) return;
      if (!checked && !(await isChecked())) return;
    }

    throw new Error(`Failed to set checkbox ${label} to ${checked ? 'checked' : 'unchecked'}.`);
  }

  protected escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private async selectLookupFromAdvancedSearch(dialog: Locator, value: string): Promise<void> {
    const searchButton = dialog.getByRole('button', { name: /^Search$/i }).first();
    if (await searchButton.isVisible().catch(() => false)) {
      await searchButton.click().catch(() => {});
    }

    const valueRe = new RegExp(this.escapeRegExp(value), 'i');
    const matchingRow = dialog.getByRole('row').filter({ hasText: valueRe }).first();
    const anyRowRadio = dialog.getByRole('radio').first();

    await expect
      .poll(
        async () =>
          (await matchingRow.isVisible().catch(() => false)) ||
          (await anyRowRadio.isVisible().catch(() => false)),
        { timeout: 15000 }
      )
      .toBeTruthy();

    const rowToSelect = (await matchingRow.isVisible().catch(() => false))
      ? matchingRow
      : anyRowRadio.locator('xpath=ancestor::*[@role="row"][1]').first();
    const rowRadio = rowToSelect.getByRole('radio').first();
    const selectButton = dialog.getByRole('button', { name: /^Select$/i }).first();

    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (await rowRadio.isVisible().catch(() => false)) {
        await rowRadio.check({ force: true }).catch(async () => {
          await rowRadio.click({ force: true });
        });
      } else {
        await rowToSelect.click({ force: true });
      }

      if (await selectButton.isEnabled().catch(() => false)) break;

      await rowToSelect.click({ force: true }).catch(() => {});
      if (await selectButton.isEnabled().catch(() => false)) break;

      await rowRadio.focus().catch(() => {});
      await this.page.keyboard.press('Space').catch(() => {});
      if (await selectButton.isEnabled().catch(() => false)) break;
    }

    if (!(await selectButton.isEnabled().catch(() => false))) {
      throw new Error(`Advanced lookup selection did not enable Select for value: "${value}"`);
    }

    await selectButton.click();
    await dialog.waitFor({ state: 'hidden', timeout: 15000 });
  }
}
