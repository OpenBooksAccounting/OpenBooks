import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';

import { chooseInCombobox, currentMonth, newRegistration } from './support/books';

/**
 * The Phase 4 narrative — recurring invoices and dunning (OB-128/129/130/132/133;
 * ROADMAP D-26, D-75, D-76).
 *
 * A subscription business does not want to raise the same invoice by hand every month, and
 * it does not want to remember to chase every customer who lets one go overdue. Phase 4
 * builds the two engines that replace both chores — a template the scheduler turns into an
 * ordinary invoice each cycle, and a ladder of reminders the same scheduler walks once a
 * document falls overdue — and this is their one browser proof (D-26): register, build a
 * template due today, pause and resume it, run the scheduler the way the daily tick would,
 * and turn on payment reminders.
 *
 * ## What this narrative does not claim
 *
 * Materialisation itself is not observed here as a document landing on the Sales screen.
 * `POST /v1/scheduling/run-due-work` enqueues the same sweep the daily tick fires onto the
 * self-host in-process queue (`packages/server/src/providers/queue/in-process.ts`), whose
 * own commentary says a job "runs on a later turn of the event loop" and the route resolves
 * once it is *enqueued*, not once it has *run* — there is no HTTP-observable "settled"
 * signal for a browser test to wait on. Asserting an invoice into existence off the back of
 * that would mean inventing a reload/retry loop this suite uses nowhere else, in a file
 * `playwright.config.ts` deliberately runs with zero retries so that a pass means "this ran"
 * and not "this usually runs" (its own comment on `retries: 0`). So this narrative proves
 * exactly what the contract promises instead: the trigger route answers 200 and names the
 * date it enqueued the sweep for. See the `// ORCHESTRATOR:` comment at that step.
 */

const CUSTOMER = 'Harbor Consulting';
const TEMPLATE_NAME = 'Monthly consulting retainer';

test('a recurring-invoice template is built and scheduled, and reminders are set up to chase what falls overdue', async ({
  page,
}) => {
  const registration = newRegistration();
  const month = currentMonth();
  // Today, so the template's first cycle is due the moment the scheduler is asked to run —
  // the only way to prove "due" without waiting for a real calendar day to pass.
  const todayIso = month.day(new Date().getDate());

  await test.step('register, which creates the login and the first organization together', async () => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Create an account instead' }).click();

    await page.getByLabel('Your name').fill(registration.displayName);
    await page.getByLabel('Email').fill(registration.email);
    await page.getByLabel('Password').fill(registration.password);
    await page.getByLabel('Organization name').fill(registration.orgName);
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
    // The landing page is Home (OB-267). Register applies the starter chart (OB-269), so the
    // income account a template line credits already exists.
    await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  });

  await test.step('add the customer the template bills, and the invoice each cycle will be for', async () => {
    await page.getByRole('link', { name: 'Customers', exact: true }).click();
    await page.getByRole('button', { name: 'New customer' }).first().click();

    const dialog = page.getByRole('dialog', { name: 'New contact' });
    await dialog.getByLabel(/^Name/).fill(CUSTOMER);
    await dialog.getByLabel('Code', { exact: true }).fill('CUST-101');
    await expect(dialog.getByLabel('Customer', { exact: true })).toBeChecked();
    await dialog.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByRole('link', { name: CUSTOMER, exact: true })).toBeVisible();
  });

  await test.step('build a monthly recurring-invoice template, due today', async () => {
    await page.getByRole('link', { name: 'Invoices', exact: true }).click();
    await page
      .getByRole('navigation', { name: 'Invoices' })
      .getByRole('link', { name: 'Recurring' })
      .click();

    await page.getByRole('button', { name: 'New recurring invoice' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'New recurring invoice' });

    // A unique prefix rather than the full name: the combobox renders the committed
    // option's label back into the input, and `chooseInCombobox` proves the commit by
    // asserting the input no longer holds the typed query — which only holds when the
    // query is a prefix of the label, the same shape `cash-basis`/`month-of-books` use
    // when they type 'Northwind' for a longer contact name.
    await chooseInCombobox(page, 'Customer', 'Harbor');
    await dialog.getByLabel(/^Name/).fill(TEMPLATE_NAME);
    // Frequency defaults to monthly with an interval of 1 — exactly the cadence this
    // template wants (`vocabulary.ts`'s `cadenceLabel` renders that pair as "Monthly"), so
    // neither the Frequency nor the Every control is touched.
    await dialog.getByLabel('Due days').fill('5');
    // `startDate` is create-only (`template-form.tsx`'s own reason: it seeds `nextRunDate`
    // once and the field is gone from then on), and today is the one value that makes the
    // first cycle due the moment the scheduler is asked to run it.
    await dialog.getByLabel(/^Start date/).fill(todayIso);

    await dialog.getByLabel('Description, line 1').fill('Retainer services');
    await dialog.getByLabel('Quantity, line 1').fill('1');
    await dialog.getByLabel('Unit price, line 1').fill('500.00');
    await chooseInCombobox(page, 'Income account, line 1', '4020');
    // Tax rate is left at "No tax" — D-35's default is never a rate nobody chose.

    await dialog.getByRole('button', { name: 'Create', exact: true }).click();

    const row = page
      .getByRole('row')
      .filter({ has: page.getByText(TEMPLATE_NAME, { exact: true }) });
    await expect(row).toContainText('Monthly');
    await expect(row).toContainText('$500.00');
    await expect(row.getByText('Active', { exact: true })).toBeVisible();
  });

  await test.step('pause it, then resume it — the reversible toggle, not the retire door', async () => {
    const row = page
      .getByRole('row')
      .filter({ has: page.getByText(TEMPLATE_NAME, { exact: true }) });

    await row.getByRole('button', { name: `Pause ${TEMPLATE_NAME}` }).click();
    await expect(row.getByText('Paused', { exact: true })).toBeVisible();

    await row.getByRole('button', { name: `Resume ${TEMPLATE_NAME}` }).click();
    await expect(row.getByText('Active', { exact: true })).toBeVisible();
  });

  await test.step('run the scheduler now, the same fan-out the daily tick performs unattended', async () => {
    // ORCHESTRATOR: there is no button for this: the API
    // publishes no "send now" route, and materialisation is the same story: the only door is
    // this manual trigger, which enqueues rather than runs synchronously (see the file
    // header). So this step proves the one thing the contract actually guarantees — a 200
    // naming the date the sweep was enqueued for — and stops short of asserting that
    // Harbor Consulting's invoice has landed on the Sales screen by the time the assertion
    // runs. Confirming that materialisation really produced a Sales-visible invoice needs
    // either a deterministic completion signal added to this route, or a component/
    // integration test against `materializeCycle` directly (`modules/invoicing/recurring/
    // engine.ts`), not a browser poll bolted onto a suite that runs with zero retries.
    const response = await page.request.post('/v1/scheduling/run-due-work', {
      headers: { 'Idempotency-Key': randomUUID() },
      data: {},
    });
    expect(
      response.ok(),
      `POST /v1/scheduling/run-due-work → ${String(response.status())}`,
    ).toBeTruthy();

    const body = (await response.json()) as { runDate: string };
    expect(body.runDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  await test.step('turn on payment reminders, then change them', async () => {
    await page
      .getByRole('navigation', { name: 'Invoices' })
      .getByRole('link', { name: 'Invoices' })
      .click();
    await expect(page.getByText('Reminders are off.')).toBeVisible();
    await page.getByRole('button', { name: 'Set up' }).click();

    // It opens with three reminders already worded, so turning them on is one save.
    const panel = page.getByRole('dialog', { name: 'Payment reminders' });
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Reminders are on.')).toBeVisible();
    await expect(page.getByText(/7, 21 and 45 days after the due date/)).toBeVisible();

    await page.getByRole('button', { name: 'Change' }).click();
    await panel.getByRole('button', { name: 'Remove reminder 3' }).click();
    await panel
      .getByLabel(/^Subject/)
      .first()
      .fill('Your invoice is a week late');
    await panel.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(/7 and 21 days after the due date/)).toBeVisible();
  });
});
