import type { ReactElement } from 'react';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';

import { Button, PageHeader } from '../../components';
import { StockAdjustmentDialog } from './adjustment-form';
import { ItemFormDialog } from './item-form';
import { ReorderAlertsView } from './reorder';
import { InventorySettingsPanel, SETTINGS_ANCHOR } from './settings-panel';
import { InventoryStockList } from './valuation';

/**
 * Tracked inventory (OB-224) — the operational hub: on-hand quantity and value by catalog
 * item (each a link into its own movement ledger, `item-detail.tsx`), items at or below
 * their reorder point, and the two writes this milestone offers — registering a tracked
 * item and posting a signed stock adjustment. `fixed-assets.tsx`'s composition shape: a
 * heading and the screen's primary actions above the read models it exists to show.
 *
 * Settings collapses below the operational content by default (`showSettings`) — the
 * shrinkage-account nomination is configured once per org and read rarely, so it does not
 * compete with the stock list and alerts for the first screenful.
 */
export function InventoryScreen(): ReactElement {
  const { hash } = useLocation();
  const [adjusting, setAdjusting] = useState(false);
  const [creatingItem, setCreatingItem] = useState(false);
  // A `#inventory-settings` link (the stock-adjustment dialog's, when no shrinkage account
  // is set) lands with the panel already open.
  const [showSettings, setShowSettings] = useState(hash === `#${SETTINGS_ANCHOR}`);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        subtitle="On hand and value by item, plus items to reorder."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setCreatingItem(true);
              }}
            >
              New tracked item
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setAdjusting(true);
              }}
            >
              Adjust stock
            </Button>
          </>
        }
      />

      <ReorderAlertsView />

      <InventoryStockList
        onCreateItem={() => {
          setCreatingItem(true);
        }}
      />

      <div className="flex flex-col gap-3">
        <Button
          size="sm"
          onClick={() => {
            setShowSettings((current) => !current);
          }}
          aria-expanded={showSettings}
        >
          {showSettings ? 'Hide inventory settings' : 'Inventory settings'}
        </Button>
        {showSettings && <InventorySettingsPanel />}
      </div>

      <ItemFormDialog
        open={creatingItem}
        onOpenChange={(open) => {
          setCreatingItem(open);
        }}
      />

      <StockAdjustmentDialog
        open={adjusting}
        onOpenChange={(open) => {
          setAdjusting(open);
        }}
        onOpenSettings={() => {
          setAdjusting(false);
          setShowSettings(true);
        }}
      />
    </div>
  );
}
