import type { SelectOption } from '../../components';
import type { ProcessorConnection } from './queries';

export type Processor = ProcessorConnection['processor'];

export const PROCESSOR_LABEL: Readonly<Record<Processor, string>> = {
  stripe: 'Stripe',
  square: 'Square',
  fake: 'Fake (test)',
};

/**
 * The stand-in processor exists so developers and the test suite can exercise the pay flow
 * without a real Stripe or Square account (D-102); a real user connecting it would "accept"
 * payments that never move money (DS-X1). `env.ts` exposes no environment flag, so this gates
 * on Vite's `import.meta.env.DEV` — true under `vite dev` and under vitest (mode `test`), false
 * in a production build. Read at call time, not module load, so a test can stub it.
 */
export function fakeProcessorAvailable(): boolean {
  return import.meta.env.DEV;
}

export function processorOptions(): readonly SelectOption[] {
  const options: SelectOption[] = [
    { value: 'stripe', label: PROCESSOR_LABEL.stripe },
    { value: 'square', label: PROCESSOR_LABEL.square },
  ];
  if (fakeProcessorAvailable()) options.push({ value: 'fake', label: PROCESSOR_LABEL.fake });
  return options;
}
