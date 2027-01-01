import type { ChangeEvent, ReactElement } from 'react';
import { useRef, useState } from 'react';

import { newIdempotencyKey } from '../../api';
import { useToast } from '../../components';
import { useCreateBillCapture } from './queries';
import {
  isCaptureContentType,
  readCaptureFileAsBase64,
  UnsupportedCaptureTypeError,
} from './upload';

export interface CaptureUpload {
  /** The hidden file input. The caller has to render it for `choose` to do anything. */
  readonly input: ReactElement;
  readonly choose: () => void;
  readonly isPending: boolean;
  readonly error: unknown;
  readonly clearError: () => void;
}

/**
 * Choosing a bill file and sending it to be read. A hook because both the Bills tab and the
 * Bill capture tab offer "Upload a bill" and must behave the same; only what happens next
 * differs, which is `onUploaded`.
 */
export function useCaptureUpload({
  onUploaded,
}: {
  readonly onUploaded: () => void;
}): CaptureUpload {
  const toast = useToast();
  const uploadCapture = useCreateBillCapture();
  const [error, setError] = useState<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFile(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    // Cleared immediately so choosing the same file twice in a row still fires `onChange`.
    event.target.value = '';
    if (file === undefined) return;

    setError(null);

    const contentType = file.type;
    if (!isCaptureContentType(contentType)) {
      setError(new UnsupportedCaptureTypeError(contentType));
      return;
    }

    try {
      const content = await readCaptureFileAsBase64(file);
      await uploadCapture.mutateAsync({
        filename: file.name,
        contentType,
        content,
        idempotencyKey: newIdempotencyKey(),
      });
    } catch (failure) {
      setError(failure);
      return;
    }
    onUploaded();
    toast.success('Bill uploaded. Reading it now.');
  }

  return {
    input: (
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Bill file"
        accept="application/pdf,image/png,image/jpeg"
        className="hidden"
        onChange={(event) => {
          void handleFile(event);
        }}
      />
    ),
    choose: () => {
      fileInputRef.current?.click();
    },
    isPending: uploadCapture.isPending,
    error,
    clearError: () => {
      setError(null);
    },
  };
}
