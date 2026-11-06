import type { ReactElement } from 'react';
import { useState } from 'react';

import { newIdempotencyKey } from '../../api';
import { Button, Combobox, ErrorBanner, Field, FieldLabel, useToast } from '../../components';
import { SettingsSection } from '../settings/section';
import { useInventoryAccounts, useInventorySettings, useUpdateInventorySettings } from './queries';
import type { ControlAccounts } from './queries';

/** The anchor a `/inventory#inventory-settings` link opens the panel at. */
export const SETTINGS_ANCHOR = 'inventory-settings';

/**
 * The org's shrinkage-account nomination (OB-224, D-INV-6) — `fixed-assets/depreciation-
 * accounts-panel.tsx`'s shape, narrowed to one field. A stock adjustment posts its
 * offsetting entry here; posting one without a nomination is a `precondition_failed`. This
 * panel patches only `inventoryShrinkageAccountId` of `ControlAccounts`'s three fields — the
 * other two belong to AR/AP, and the wire is a partial update ("an omitted field is left as
 * it is"), so a save from here never touches them.
 */
export function InventorySettingsPanel(): ReactElement {
  const settings = useInventorySettings();
  const reference = useInventoryAccounts();
  const update = useUpdateInventorySettings();
  const toast = useToast();

  // Seeded from the fetched nomination the first time it arrives, then edited freely —
  // `discount-accounts.tsx`'s seeding pattern, applied for the same reason: a settings
  // section has no open/close moment to key the seed on the way a dialog does.
  const [seeded, setSeeded] = useState(false);
  const [shrinkageAccountId, setShrinkageAccountId] = useState<string | null>(null);

  if (!seeded && settings.data !== undefined) {
    setSeeded(true);
    setShrinkageAccountId(settings.data.inventoryShrinkageAccountId);
  }

  const saved: ControlAccounts | undefined = settings.data;
  const dirty = saved !== undefined && shrinkageAccountId !== saved.inventoryShrinkageAccountId;

  const accountOptions = (reference.data?.expenseTypeAccounts ?? []).map((account) => ({
    value: account.id,
    label: account.name,
    detail: account.code,
  }));

  return (
    <SettingsSection
      id={SETTINGS_ANCHOR}
      title="Inventory settings"
      description="Stock adjustments post their other side to this account, such as shrinkage or write-offs. You can't adjust stock until you choose one."
    >
      {settings.isError && (
        <ErrorBanner
          error={settings.error}
          onRetry={() => {
            void settings.refetch();
          }}
        />
      )}
      {reference.error != null && (
        <ErrorBanner
          error={reference.error}
          onRetry={() => {
            reference.refetch();
          }}
        />
      )}
      {update.isError && <ErrorBanner error={update.error} />}

      <Field
        className="w-72"
        required
        hint="Account that records lost or found stock. Past adjustments don't change."
      >
        <FieldLabel>Shrinkage account</FieldLabel>
        <Combobox
          value={shrinkageAccountId}
          options={accountOptions}
          placeholder="Search expense accounts…"
          emptyMessage="No active expense accounts."
          onValueChange={setShrinkageAccountId}
        />
      </Field>

      <div>
        <Button
          variant="primary"
          disabled={!dirty}
          onClick={() => {
            update.mutate(
              {
                inventoryShrinkageAccountId: shrinkageAccountId,
                idempotencyKey: newIdempotencyKey(),
              },
              {
                onSuccess: () => {
                  toast.success('Inventory settings saved');
                },
              },
            );
          }}
          loading={update.isPending}
        >
          Save
        </Button>
      </div>
    </SettingsSection>
  );
}
