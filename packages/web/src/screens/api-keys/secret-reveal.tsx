import type { ReactElement } from 'react';

import { Button, DialogContent, useToast } from '../../components';

/**
 * The copy-once panel shared by "Key issued" and "Client registered" (G-8 review: it was
 * built twice). Local to the credentials screens for now; a candidate for `components/`
 * once a third caller appears.
 *
 * Mono is kept here on purpose: DS-T3's exception for a value the user will copy.
 */
export interface SecretRevealField {
  readonly label: string;
  readonly value: string;
}

export interface SecretRevealProps {
  readonly title: string;
  readonly description: string;
  readonly fields: readonly SecretRevealField[];
  readonly footnote: string;
  readonly onDone: () => void;
}

export function SecretReveal({
  title,
  description,
  fields,
  footnote,
  onDone,
}: SecretRevealProps): ReactElement {
  const toast = useToast();

  function copy(field: SecretRevealField): void {
    navigator.clipboard.writeText(field.value).then(
      () => {
        toast.success('Copied');
      },
      () => {
        toast.error('Could not copy. Select the text and copy it by hand.');
      },
    );
  }

  return (
    <DialogContent
      title={title}
      description={description}
      footer={
        <Button variant="primary" onClick={onDone}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {fields.map((field) => (
          <div key={field.label} className="flex flex-col gap-1">
            <p className="text-sm font-medium text-text">{field.label}</p>
            <div className="rounded-md border border-border bg-surface-sunken p-3">
              <code className="block font-mono text-sm break-all text-text select-all">
                {field.value}
              </code>
            </div>
            <div>
              <Button
                size="sm"
                onClick={() => {
                  copy(field);
                }}
              >
                {`Copy ${field.label.toLowerCase()}`}
              </Button>
            </div>
          </div>
        ))}
        <p className="text-sm text-text-subtle">{footnote}</p>
      </div>
    </DialogContent>
  );
}
