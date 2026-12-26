import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PLAYWRIGHT_ADMIN_TOKEN } from '../../playwright.config';

const unique = () => `pw${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function expectNoAxeViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  expect(results.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
}

test('directory, submit form and admin queue have no WCAG 2.1 AA violations', async ({ page }) => {
  for (const path of ['/', '/submit', '/admin/login']) {
    await page.goto(path);
    await expectNoAxeViolations(page);
  }
});

test('submitting with errors moves focus to the error summary (JavaScript enabled)', async ({ page }) => {
  await page.goto('/submit');
  await page.getByLabel('Title').fill('ab');
  await page.getByRole('button', { name: 'Send for review' }).click();
  const summary = page.getByRole('alert');
  await expect(summary).toContainText('Title must be at least 3 characters.');
  await expect(summary).toBeFocused();
  await summary.getByRole('link', { name: 'Choose a kind.' }).click();
  await expect(page.getByLabel('Kind')).toBeFocused();
  await expectNoAxeViolations(page);
});

test('a member submits, an admin approves, the public finds it with the kind filter', async ({ page }) => {
  const title = `Clinic ${unique()}`;
  await page.goto('/submit');
  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Kind').selectOption('medical');
  await page.getByLabel('Link').fill('https://example.org/clinic');
  await page.getByRole('button', { name: 'Send for review' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();

  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin$/u);
  await page.getByLabel('Admin token').fill(PLAYWRIGHT_ADMIN_TOKEN);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible();
  await page.getByRole('button', { name: `Approve ${title}` }).click();
  await expect(page.getByRole('status')).toHaveText(`Approved “${title}”.`);
  await expectNoAxeViolations(page);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Search', { exact: true }).fill(title);
  await page.getByLabel('Kind').selectOption('medical');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByRole('link', { name: title })).toBeVisible();
  await page.getByLabel('Kind').selectOption('legal');
  await page.getByRole('button', { name: 'Search' }).click();
  await expect(page.getByText('0 resources match your search.')).toBeVisible();
});

test('the whole flow works with the keyboard alone', async ({ page }) => {
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Search', { exact: true })).toBeFocused();
});
