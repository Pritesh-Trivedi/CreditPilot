import { expect, test } from '@playwright/test';

test.describe('CreditPilot smoke suite', () => {
  test('core user journey across demo personas, tools, PDF, Copilot, and mobile', async ({
    page,
  }) => {
    // 1. Demo onboarding (Mira)
    await page.goto('/onboarding');
    await expect(page.getByRole('heading', { name: /Explore a Demo Profile/i })).toBeVisible();
    await page.getByRole('button', { name: 'Explore Mira' }).click();
    await expect(page).toHaveURL(/\/overview/);
    await expect(page.getByText('702').first()).toBeVisible();

    // 2. Credit Health (6 factors + disclosure)
    await page.getByRole('link', { name: 'Credit Health', exact: true }).click();
    await expect(page).toHaveURL(/\/health/);
    await expect(page.getByText('Payment History').first()).toBeVisible();
    await page.getByRole('button', { name: /Explanation, affected accounts/i }).first().click();
    await expect(page.getByText(/Coverage:/i)).toBeVisible();

    // 3. My Plan: recommendation completion & restoration across reload
    await page.getByRole('link', { name: 'My Plan', exact: true }).click();
    await expect(page).toHaveURL(/\/improve/);
    await page.getByRole('button', { name: 'Mark Completed' }).first().click();
    await expect(page.getByRole('button', { name: 'Completed' }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Completed' }).first()).toBeVisible();
    // Restore to pending
    await page.getByRole('button', { name: 'Completed' }).first().click();
    await expect(page.getByRole('button', { name: 'Mark Completed' }).first()).toBeVisible();

    // 4. PDF download from My Plan
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download Plan PDF/i }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^creditpilot-improvement-report.*\.pdf$/);

    // 5. Repayment Lab: 4 strategies + custom simulation + Copilot fallback
    await page.getByRole('link', { name: 'Repayment Lab', exact: true }).click();
    await expect(page).toHaveURL(/\/repayment-lab/);
    await expect(page.getByRole('heading', { name: 'Utilization Optimizer', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Debt Avalanche', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Debt Snowball', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Obligations First', exact: true })).toBeVisible();

    await page.getByLabel(/Cedar \(travel\)/i).fill('2000');
    await page.getByRole('button', { name: 'Run Custom Simulation' }).click();
    await expect(page.getByText('92.4% → 91.3%').first()).toBeVisible();

    // Copilot deterministic/grounded check
    await page.getByRole('button', { name: /Credit Copilot|Copilot/i }).click();
    await page.getByLabel('Ask Credit Copilot').fill('Explain the four strategy trade-offs.');
    await page.getByRole('button', { name: 'Send question' }).click();
    await expect(page.getByText(/Custom simulation utilization/i).first()).toBeVisible();

    // 6. Loan Savings
    await page.getByRole('link', { name: 'Loan Savings', exact: true }).click();
    await expect(page).toHaveURL(/\/loans/);
    await expect(page.getByText(/Net Savings/i).first()).toBeVisible();

    // 7. Credit Journey: historical observation creation
    await page.getByRole('link', { name: 'Credit Journey', exact: true }).click();
    await expect(page).toHaveURL(/\/journey/);
    await expect(page.getByText('Baseline Recorded')).toBeVisible();
    await page.getByRole('button', { name: 'Record New Update' }).click();
    await page.locator('#new-obs-date').fill('2026-12-22');
    await page.locator('input[type="date"]').nth(1).fill('2026-12-22');
    await page.getByRole('button', { name: 'Save Credit Update' }).click();
    await expect(page.getByText(/Recorded credit update/i)).toBeVisible();

    // 8. Arun's funding-gap warning & profile switching
    await page.goto('/onboarding');
    await page.getByRole('button', { name: 'Explore Arun' }).click();
    await expect(page).toHaveURL(/\/overview/);
    await page.getByRole('link', { name: 'Repayment Lab', exact: true }).click();
    await expect(page.getByText('Funding Shortfall').first()).toBeVisible();

    // Switch back to Mira via top-bar dropdown
    await page.getByLabel('Active profile').selectOption({ label: 'Mira (Demo)' });
    await expect(page.getByText('₹18,000').first()).toBeVisible();

    // 9. Mobile navigation
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel('Open navigation menu').click();
    await expect(page.getByRole('link', { name: 'Overview', exact: true })).toBeVisible();
  });

  test('API session isolation check', async ({ browser }) => {
    const apiBase = process.env.PLAYWRIGHT_API_BASE ?? 'http://127.0.0.1:8001/api/v1';
    const statusRes = await (await browser.newContext()).request.get(`${apiBase}/assistant/status`);
    const isPublicDemo = (await statusRes.json()).data.public_demo_mode;
    test.skip(!isPublicDemo, 'Public demo session isolation test runs when PUBLIC_DEMO_MODE=true');

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const createdA = await (await ctxA.request.post(`${apiBase}/profiles/from-demo/three-cards`)).json();
    const profileIdA = createdA.data.id;

    const listB = await (await ctxB.request.get(`${apiBase}/profiles`)).json();
    expect(listB.data.some((p: { id: number }) => p.id === profileIdA)).toBe(false);

    const getFromB = await ctxB.request.get(`${apiBase}/profiles/${profileIdA}`);
    expect(getFromB.status()).toBe(404);

    await ctxA.close();
    await ctxB.close();
  });
});
