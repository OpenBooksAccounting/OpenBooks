import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Toaster, ToastProvider } from '../../components';
import { InventoryItemDetail } from './item-detail';
import { StockAdjustmentDialog } from './adjustment-form';
import { InventoryStockList } from './valuation';

/**
 * Inventory screens (Initiative UX, OB-280). `./queries` is mocked at the hook boundary —
 * the 1099 Center suites' seam — so these assert presentation: the ledger's document labels
 * and links (P-17), the stock list's whole-row link and empty state, and the stock
 * adjustment's shrinkage-account notice (P-18) and confirm-before-post.
 */

const mocks = vi.hoisted(() => ({
  useItemLedger: vi.fn(),
  useInventoryValuation: vi.fn(),
  useInventorySettings: vi.fn(),
  useCreateInventoryAdjustment: vi.fn(),
  useIntentKey: vi.fn(),
}));

vi.mock('./queries', () => ({
  useItemLedger: mocks.useItemLedger,
  useInventoryValuation: mocks.useInventoryValuation,
  useInventorySettings: mocks.useInventorySettings,
  useCreateInventoryAdjustment: mocks.useCreateInventoryAdjustment,
  useIntentKey: mocks.useIntentKey,
}));

const BILL_ID = '5b1c2f7e-1111-4222-8333-444455556666';
const INVOICE_ID = '9a1c2f7e-1111-4222-8333-444455556666';

function entry(partial: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 'e1',
    movementDate: '2026-03-12',
    movementType: 'receipt',
    sourceDocType: 'bill',
    sourceDocId: BILL_ID,
    quantityDelta: '10',
    valueDelta: '5000',
    runningQuantity: '10',
    runningValue: '5000',
    ...partial,
  };
}

function renderIn(ui: ReactElement, path = '/'): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        {ui}
        <Toaster />
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.useIntentKey.mockReturnValue(() => 'key');
});

describe('InventoryItemDetail', () => {
  it('labels each movement and links bills and invoices instead of printing ids', () => {
    mocks.useItemLedger.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        name: 'Widget',
        code: 'WID-1',
        onHandQuantity: '7',
        unitCost: '500',
        value: '3500',
        reorderPoint: '5',
        entries: [
          entry({}),
          entry({
            id: 'e2',
            movementType: 'sale',
            sourceDocType: 'invoice',
            sourceDocId: INVOICE_ID,
            quantityDelta: '-3',
            valueDelta: '-1500',
          }),
          entry({
            id: 'e3',
            movementType: 'true_up',
            sourceDocType: 'adjustment',
            sourceDocId: 'adj-1',
          }),
          entry({ id: 'e4', movementType: 'reversal', sourceDocType: null, sourceDocId: null }),
        ],
      },
    });

    renderIn(
      <Routes>
        <Route path="/inventory/:itemId" element={<InventoryItemDetail />} />
      </Routes>,
      '/inventory/item-1',
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Widget' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bill of Mar 12, 2026' })).toHaveAttribute(
      'href',
      `/purchases/bills/${BILL_ID}`,
    );
    expect(screen.getByRole('link', { name: /^Invoice of/ })).toHaveAttribute(
      'href',
      `/sales/invoices/${INVOICE_ID}`,
    );
    // An adjustment has no page of its own: plain text, no link, never the raw id.
    expect(screen.getByText('Stock adjustment')).toBeInTheDocument();
    expect(screen.queryByText(/adj-1/)).toBeNull();
    expect(screen.queryByText(new RegExp(BILL_ID))).toBeNull();
    expect(screen.getByText('Cost correction')).toBeInTheDocument();
    expect(screen.getByText('Reversed')).toBeInTheDocument();
    expect(screen.getByText('Stock history')).toBeInTheDocument();
  });

  it('explains what makes a movement when there are none', () => {
    mocks.useItemLedger.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        name: 'Widget',
        code: null,
        onHandQuantity: '0',
        unitCost: null,
        value: '0',
        reorderPoint: null,
        entries: [],
      },
    });

    renderIn(
      <Routes>
        <Route path="/inventory/:itemId" element={<InventoryItemDetail />} />
      </Routes>,
      '/inventory/item-1',
    );

    expect(screen.getByText('No movements yet')).toBeInTheDocument();
    expect(
      screen.getByText('Movements appear when you receive, sell or adjust this item.'),
    ).toBeInTheDocument();
  });
});

describe('InventoryStockList', () => {
  it('links the whole row to the item', () => {
    mocks.useInventoryValuation.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        asOf: '2026-03-12',
        totalValue: '3500',
        rows: [
          {
            catalogItemId: 'item-9',
            name: 'Widget',
            code: 'WID-1',
            onHandQuantity: '7',
            unitCost: '500',
            value: '3500',
            belowReorderPoint: false,
          },
        ],
      },
    });

    renderIn(<InventoryStockList onCreateItem={vi.fn()} />);

    expect(screen.getByRole('link', { name: 'Widget' })).toHaveAttribute(
      'href',
      '/inventory/item-9',
    );
  });

  it('offers to create the first tracked item when there are none', async () => {
    const user = userEvent.setup();
    const onCreateItem = vi.fn();
    mocks.useInventoryValuation.mockReturnValue({
      isPending: false,
      isError: false,
      data: { asOf: '2026-03-12', totalValue: '0', rows: [] },
    });

    renderIn(<InventoryStockList onCreateItem={onCreateItem} />);

    expect(screen.getByText('No tracked items yet')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New tracked item' }));
    expect(onCreateItem).toHaveBeenCalledOnce();
  });
});

describe('StockAdjustmentDialog', () => {
  function stubDialog(shrinkageAccountId: string | null, mutate = vi.fn()): void {
    mocks.useInventoryValuation.mockReturnValue({
      isPending: false,
      isError: false,
      data: {
        rows: [{ catalogItemId: 'item-9', name: 'Widget', code: null }],
      },
    });
    mocks.useInventorySettings.mockReturnValue({
      data: { inventoryShrinkageAccountId: shrinkageAccountId },
    });
    mocks.useCreateInventoryAdjustment.mockReturnValue({
      mutate,
      isPending: false,
      error: null,
    });
  }

  it('says a shrinkage account is needed and links to the setting, and blocks posting', () => {
    stubDialog(null);

    renderIn(<StockAdjustmentDialog open onOpenChange={vi.fn()} />);

    expect(screen.getByText('Choose a shrinkage account first')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open inventory settings' })).toHaveAttribute(
      'href',
      '/inventory#inventory-settings',
    );
    expect(screen.getByRole('button', { name: 'Post adjustment' })).toBeDisabled();
  });

  it('asks to confirm, naming the quantities, before posting', async () => {
    const user = userEvent.setup();
    const mutate = vi.fn();
    stubDialog('acct-1', mutate);

    renderIn(<StockAdjustmentDialog open onOpenChange={vi.fn()} />);

    expect(screen.queryByText('Choose a shrinkage account first')).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Item' }));
    await user.click(await screen.findByRole('option', { name: /Widget/ }));
    await user.type(screen.getByLabelText('Quantity change'), '-3');
    await user.click(screen.getByRole('button', { name: 'Post adjustment' }));

    expect(mutate).not.toHaveBeenCalled();
    const confirm = await screen.findByRole('dialog', { name: 'Post this adjustment?' });
    expect(confirm).toHaveTextContent('Post this adjustment?');
    expect(confirm).toHaveTextContent('Widget (-3)');

    await user.click(within(confirm).getByRole('button', { name: 'Post adjustment' }));
    expect(mutate).toHaveBeenCalledOnce();
  });
});
