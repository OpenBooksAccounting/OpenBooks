import type { ReactElement } from 'react';

import { ActionMenu, Button, formatMoney, Pill, ResponsiveTable } from '../../components';
import { formatDate } from '../../lib/dates';
import { cx } from '../../lib/cx';
import { TABLE_CLASSES, TD_CLASSES, TH_CLASSES } from '../settings/section';
import type { FixedAsset, FixedAssetReferenceData } from './queries';
import { METHOD_LABELS } from './vocabulary';

/**
 * One page of the register.
 *
 * `status` is read off the response, never derived — `disposeFixedAsset` is the only path
 * from `active` to `disposed` and it is one-way (`FixedAsset.status`'s own words), so this
 * table simply shows what the server last said, the same discipline `recurring-invoices/
 * list.tsx` keeps for `isActive` and `nextRunDate`.
 */
export interface FixedAssetListProps {
  readonly assets: readonly FixedAsset[];
  readonly reference: FixedAssetReferenceData;
  readonly loading: boolean;
  /** Shown in place of the table once loading has finished with nothing to list (DS-P5). */
  readonly emptyState: ReactElement;
  readonly selectedId: string | null;
  readonly onSelect: (asset: FixedAsset) => void;
  readonly onEdit: (asset: FixedAsset) => void;
  readonly onDispose: (asset: FixedAsset) => void;
}

export function FixedAssetList({
  assets,
  reference,
  loading,
  emptyState,
  selectedId,
  onSelect,
  onEdit,
  onDispose,
}: FixedAssetListProps): ReactElement {
  if (assets.length === 0) {
    return loading ? <p className="text-text-subtle">Loading…</p> : emptyState;
  }

  return (
    <ResponsiveTable>
      <table className={TABLE_CLASSES}>
        <caption className="sr-only">Fixed assets</caption>
        <thead>
          <tr>
            <th scope="col" className={TH_CLASSES}>
              Name
            </th>
            <th scope="col" className={TH_CLASSES}>
              Asset account
            </th>
            <th scope="col" className={TH_CLASSES}>
              Method
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              Acquisition cost
            </th>
            <th scope="col" className={TH_CLASSES}>
              In service
            </th>
            <th scope="col" className={TH_CLASSES}>
              Status
            </th>
            <th scope="col" className={cx(TH_CLASSES, 'text-right')}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {assets.map((asset) => (
            <tr key={asset.id} aria-selected={selectedId === asset.id}>
              <td className={TD_CLASSES}>
                <button
                  type="button"
                  onClick={() => {
                    onSelect(asset);
                  }}
                  className="rounded-sm text-left text-text underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
                >
                  {asset.name}
                </button>
                {asset.description !== null && asset.description !== '' && (
                  <span className="block text-sm text-text-subtle">{asset.description}</span>
                )}
              </td>
              <td className={TD_CLASSES}>
                {reference.accountsById.get(asset.assetAccountId)?.name ?? 'Unknown account'}
              </td>
              <td className={TD_CLASSES}>{METHOD_LABELS[asset.method]}</td>
              <td className={cx(TD_CLASSES, 'text-right font-mono tabular-nums')}>
                {formatMoney(asset.acquisitionCostMinor)}
              </td>
              <td className={cx(TD_CLASSES, 'tabular-nums')}>{formatDate(asset.inServiceDate)}</td>
              <td className={TD_CLASSES}>
                <Pill tone={asset.status === 'active' ? 'positive' : 'muted'}>
                  {asset.status === 'active' ? 'Active' : 'Disposed'}
                </Pill>
              </td>
              <td className={cx(TD_CLASSES, 'text-right')}>
                <div className="flex items-center justify-end gap-1">
                  {asset.status === 'active' && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          onEdit(asset);
                        }}
                      >
                        Edit
                      </Button>
                      <ActionMenu
                        size="sm"
                        aria-label={`More actions for ${asset.name}`}
                        items={[
                          {
                            label: 'Dispose…',
                            tone: 'danger',
                            onSelect: () => {
                              onDispose(asset);
                            },
                          },
                        ]}
                      />
                    </>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ResponsiveTable>
  );
}
