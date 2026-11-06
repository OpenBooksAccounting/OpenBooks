import type { ChangeEvent, ReactElement } from 'react';
import { useId, useState } from 'react';

import { presentApiError } from '../../api';
import {
  Button,
  CONTROL_CLASSES,
  Dialog,
  DialogClose,
  DialogContent,
  ErrorBanner,
  Field,
  FieldLabel,
  TextInput,
  useFieldControl,
  useToast,
} from '../../components';
import { cx } from '../../lib/cx';
import type { OAuthClientWithSecret } from './queries';
import { useIntentKey, useRegisterOAuthClient } from './queries';
import { SecretReveal } from '../api-keys/secret-reveal';

/**
 * Registering a third-party client — and the one screen where `clientSecret` exists at all
 * (D-61). Two steps in one dialog, for the same reason `api-keys/create-dialog.tsx` is one
 * dialog and not two: `OAuthClientWithSecret.clientSecret` "is not recoverable" (the
 * schema's own words), every later read is a plain `OAuthClient` with no secret field, and
 * the only copy of the value that will ever exist is the create response still held in this
 * dialog's own state.
 *
 * One redirect URI per line, parsed on submit rather than as a repeating field-array
 * control: `RegisterOAuthClientRequest.redirectUris` is usually one value and rarely more
 * than two, and a line-per-entry textarea reads and edits as easily as a list of inputs
 * with add/remove buttons would, for a fraction of the state.
 */
export interface RegisterOAuthClientDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function RegisterOAuthClientDialog({
  open,
  onOpenChange,
}: RegisterOAuthClientDialogProps): ReactElement {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <RegisterOAuthClientContent
          onClose={() => {
            onOpenChange(false);
          }}
        />
      )}
    </Dialog>
  );
}

function parseRedirectUris(raw: string): readonly string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

function RegisterOAuthClientContent({ onClose }: { readonly onClose: () => void }): ReactElement {
  const formId = useId();
  const [name, setName] = useState('');
  const [redirectUrisText, setRedirectUrisText] = useState('');
  const [registered, setRegistered] = useState<OAuthClientWithSecret | null>(null);

  const register = useRegisterOAuthClient();
  const toast = useToast();
  const intentKey = useIntentKey();

  const fieldErrors = presentApiError(register.error).fieldErrors;
  const redirectUris = parseRedirectUris(redirectUrisText);

  if (registered !== null) {
    return <RevealedSecret client={registered} onDone={onClose} />;
  }

  return (
    <DialogContent
      title="Register an OAuth client"
      description="A name people see when they approve access, and where the app may send them back."
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={register.isPending}>Cancel</Button>
          </DialogClose>
          <Button
            type="submit"
            form={formId}
            variant="primary"
            loading={register.isPending}
            disabled={name.trim() === '' || redirectUris.length === 0}
          >
            Register client
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (redirectUris.length === 0) return;
          const body = { name: name.trim(), redirectUris: [...redirectUris] };
          register.mutate(
            { ...body, idempotencyKey: intentKey(`register:${JSON.stringify(body)}`) },
            {
              onSuccess: (issued) => {
                toast.success(`Registered ${issued.name}`);
                setRegistered(issued);
              },
            },
          );
        }}
      >
        {register.isError && <ErrorBanner error={register.error} />}

        <Field
          required
          error={fieldErrors['name']}
          hint="People see this when they approve access."
        >
          <FieldLabel>Name</FieldLabel>
          <TextInput
            value={name}
            disabled={register.isPending}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>

        <Field
          required
          error={fieldErrors['redirectUris']}
          hint="One web address per line. The app can only send people back to these."
        >
          <FieldLabel>Redirect URIs</FieldLabel>
          <RedirectUrisTextArea
            value={redirectUrisText}
            disabled={register.isPending}
            onChange={(event) => {
              setRedirectUrisText(event.target.value);
            }}
          />
        </Field>
      </form>
    </DialogContent>
  );
}

function RedirectUrisTextArea({
  value,
  disabled,
  onChange,
}: {
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
}): ReactElement {
  const control = useFieldControl();
  return (
    <textarea
      {...control}
      value={value}
      disabled={disabled}
      rows={3}
      placeholder={'https://app.example.com/oauth/callback'}
      className={cx(CONTROL_CLASSES, 'h-auto py-1.5 font-mono text-sm')}
      onChange={onChange}
    />
  );
}

function RevealedSecret({
  client,
  onDone,
}: {
  readonly client: OAuthClientWithSecret;
  readonly onDone: () => void;
}): ReactElement {
  return (
    <SecretReveal
      title="Client registered"
      description={`"${client.name}" is ready. Copy the client secret now. It will not be shown again.`}
      fields={[
        { label: 'Client ID', value: client.clientId },
        { label: 'Client secret', value: client.clientSecret },
      ]}
      footnote="If you lose the secret, register the client again."
      onDone={onDone}
    />
  );
}
