import { z } from 'zod';

import { calendarDateSchema, minorUnitsSchema, pageCursorSchema, pageQueryShape } from '../wire';

import { agingBucketSchema } from './aging';
import { sortOrderSchema } from './bills';
import {
  documentDateRangeShape,
  documentMemoSchema,
  documentNumberSchema,
  documentReferenceSchema,
  isOrderedRange,
} from './documents';
import { paymentSchema } from './payments';

/**
 * What the Invoices and Customers pages list, and the receipt that settles them.
 *
 * These are screens' lists, searched, sorted and paged on the server. `GET /v1/invoices`,
 * `/v1/payments` and `/v1/contacts` stay feeds in creation order (D-21); `bills.ts`'s
 * register header says why one endpoint cannot be both.
 */

// --- Invoices ---------------------------------------------------------------

export const INVOICE_REGISTER_STATES = [
  'draft',
  'unpaid',
  'part_paid',
  'overdue',
  'paid',
  'void',
] as const;

export const invoiceRegisterStateSchema = z.enum(INVOICE_REGISTER_STATES);

export type InvoiceRegisterState = (typeof INVOICE_REGISTER_STATES)[number];

/** A state, or `open`: everything with something still owed. */
export const invoiceRegisterFilterSchema = z.enum(['open', ...INVOICE_REGISTER_STATES]);

/**
 * `priority` is the page's own order: what is owed first, soonest due first, then drafts,
 * then what is settled, newest first. It ignores `order`.
 */
export const INVOICE_REGISTER_SORTS = ['priority', 'customer', 'due', 'state', 'owed'] as const;

export const invoiceRegisterSortSchema = z.enum(INVOICE_REGISTER_SORTS);

export const listInvoiceRegisterQuerySchema = z.strictObject({
  ...pageQueryShape,
  q: z.string().trim().min(1).max(200).optional(),
  contactId: z.uuid().optional(),
  state: invoiceRegisterFilterSchema.optional(),
  asOf: calendarDateSchema.optional(),
  sort: invoiceRegisterSortSchema.optional(),
  order: sortOrderSchema.optional(),
});

export type ListInvoiceRegisterQuery = z.input<typeof listInvoiceRegisterQuerySchema>;

export const invoiceRegisterRowSchema = z
  .strictObject({
    id: z.uuid(),
    documentNumber: documentNumberSchema.nullable(),
    reference: z.string().nullable(),
    contactId: z.uuid(),
    customerName: z.string(),
    customerEmail: z.string().nullable().meta({
      description: 'Where a reminder goes. Null means one cannot be sent until there is one.',
    }),
    issueDate: calendarDateSchema,
    dueDate: calendarDateSchema.nullable(),
    state: invoiceRegisterStateSchema,
    gross: minorUnitsSchema,
    outstanding: minorUnitsSchema.meta({
      description: 'Total minus allocations. Zero on a draft or a void invoice (D-34).',
    }),
    lastRemindedAt: z.iso
      .datetime()
      .nullable()
      .meta({
        description:
          'The last email that chased this invoice: a scheduled reminder, or the invoice sent ' +
          'again after it fell due. The first send, before the due date, is not a reminder.',
      }),
  })
  .meta({ id: 'InvoiceRegisterRow', description: 'One invoice as the Invoices page lists it.' });

export type InvoiceRegisterRow = z.infer<typeof invoiceRegisterRowSchema>;

export const invoiceRegisterPageSchema = z
  .strictObject({
    items: z.array(invoiceRegisterRowSchema),
    nextCursor: pageCursorSchema.nullable(),
    total: z.int().nonnegative().meta({
      description: 'How many invoices match the filters, across every page.',
    }),
  })
  .meta({
    id: 'InvoiceRegisterPage',
    description: 'One page of the invoice register, in the order asked for.',
  });

export type InvoiceRegisterPage = z.infer<typeof invoiceRegisterPageSchema>;

// --- Payments received ------------------------------------------------------

/** `to_apply` is a payment with any of it still unapplied, including all of it (D-37). */
export const CUSTOMER_PAYMENT_STATES = ['applied', 'to_apply', 'void'] as const;

export const customerPaymentStateSchema = z.enum(CUSTOMER_PAYMENT_STATES);

export type CustomerPaymentState = (typeof CUSTOMER_PAYMENT_STATES)[number];

export const CUSTOMER_PAYMENT_SORTS = ['date', 'customer', 'state', 'amount'] as const;

export const customerPaymentSortSchema = z.enum(CUSTOMER_PAYMENT_SORTS);

export const listCustomerPaymentsQuerySchema = z
  .strictObject({
    ...pageQueryShape,
    ...documentDateRangeShape,
    q: z.string().trim().min(1).max(200).optional(),
    contactId: z.uuid().optional(),
    state: customerPaymentStateSchema.optional(),
    sort: customerPaymentSortSchema.optional(),
    order: sortOrderSchema.optional(),
  })
  .refine(isOrderedRange, { error: 'The range ends before it starts.', path: ['to'] });

export type ListCustomerPaymentsQuery = z.input<typeof listCustomerPaymentsQuerySchema>;

export const customerPaymentSchema = z
  .strictObject({
    id: z.uuid(),
    contactId: z.uuid(),
    customerName: z.string(),
    date: calendarDateSchema,
    reference: z.string().nullable(),
    amount: minorUnitsSchema,
    unapplied: minorUnitsSchema.meta({
      description: 'What is left to apply, and so is credit for the customer. Zero once void.',
    }),
    state: customerPaymentStateSchema,
    invoices: z
      .array(z.strictObject({ invoiceId: z.uuid(), documentNumber: documentNumberSchema }))
      .meta({
        description:
          'The invoices it is applied to, each once. Empty once void: voiding removes them.',
      }),
  })
  .meta({
    id: 'CustomerPayment',
    description: 'One payment received, as the Invoices page lists it.',
  });

export type CustomerPayment = z.infer<typeof customerPaymentSchema>;

export const customerPaymentPageSchema = z
  .strictObject({
    items: z.array(customerPaymentSchema),
    nextCursor: pageCursorSchema.nullable(),
    total: z.int().nonnegative().meta({
      description: 'How many payments match the filters, across every page.',
    }),
    totalAmount: minorUnitsSchema.meta({
      description:
        'What the matching payments come to. Voided ones are left out, unless the filter asks ' +
        'for voided ones only.',
    }),
    hasVoided: z.boolean().meta({
      description: 'Whether any matching payment is void, and so missing from `totalAmount`.',
    }),
  })
  .meta({
    id: 'CustomerPaymentPage',
    description: 'One page of payments received, in the order asked for.',
  });

export type CustomerPaymentPage = z.infer<typeof customerPaymentPageSchema>;

/**
 * Money received from one or more customers, recorded in one go.
 *
 * ## All of it, or none of it
 *
 * Unlike issuing bill payments (D-63), nothing here has already happened at a bank that a
 * failure elsewhere should not undo: it is one person writing down one bank deposit. So the
 * whole request is one transaction, and a refusal means nothing was recorded.
 *
 * ## A credit note used here belongs to the payment
 *
 * `credits` are applied with the payment and remembered as such, so voiding the payment
 * gives the credit back too. `amount` may be zero only when credits settle everything; then
 * there is no payment, just the credits applied.
 */
export const customerReceiptSchema = z
  .strictObject({
    contactId: z.uuid(),
    amount: minorUnitsSchema.meta({
      description: 'The money received. Zero only when `credits` is not empty.',
    }),
    reference: documentReferenceSchema.nullish(),
    memo: documentMemoSchema.nullish(),
    allocations: z
      .array(z.strictObject({ invoiceId: z.uuid(), amount: minorUnitsSchema }))
      .max(200)
      .meta({ description: 'What the money settles. Anything left over is credit (D-37).' }),
    credits: z
      .array(
        z.strictObject({
          creditNoteId: z.uuid(),
          invoiceId: z.uuid(),
          amount: minorUnitsSchema,
        }),
      )
      .max(200)
      .optional(),
  })
  .refine((receipt) => /[1-9]/.test(receipt.amount) || (receipt.credits?.length ?? 0) > 0, {
    error: 'Enter an amount, or use a credit note.',
    path: ['amount'],
  });

export type CustomerReceipt = z.infer<typeof customerReceiptSchema>;

export const recordCustomerReceiptsRequestSchema = z
  .strictObject({
    date: calendarDateSchema,
    accountId: z.uuid().meta({ description: 'The bank or cash account the money went into.' }),
    receipts: z.array(customerReceiptSchema).min(1).max(100),
  })
  .meta({
    id: 'RecordCustomerReceiptsRequest',
    description:
      'Payments received from one or more customers on one date, into one account. Recorded ' +
      'together: if any is refused, none is.',
  });

export type RecordCustomerReceiptsRequest = z.infer<typeof recordCustomerReceiptsRequestSchema>;

export const recordCustomerReceiptsResponseSchema = z
  .strictObject({
    payments: z.array(paymentSchema).meta({
      description:
        'The payments recorded, in request order. A receipt settled by credits alone has none.',
    }),
  })
  .meta({
    id: 'CustomerReceipts',
    description: 'The payments recorded by one request.',
  });

export type CustomerReceipts = z.infer<typeof recordCustomerReceiptsResponseSchema>;

// --- Customers --------------------------------------------------------------

export const customerShowSchema = z.enum(['active', 'owes', 'inactive', 'all']);

export const CUSTOMER_SORTS = ['name', 'owed', 'overdue', 'lastPayment'] as const;

export const customerSortSchema = z.enum(CUSTOMER_SORTS);

export const listCustomersQuerySchema = z.strictObject({
  ...pageQueryShape,
  q: z.string().trim().min(1).max(200).optional(),
  show: customerShowSchema.optional(),
  age: agingBucketSchema.optional(),
  asOf: calendarDateSchema.optional(),
  sort: customerSortSchema.optional(),
  order: sortOrderSchema.optional(),
});

export type ListCustomersQuery = z.input<typeof listCustomersQuerySchema>;

/**
 * `owed` is the sum of the customer's open invoices, before credit: the same figure the
 * invoice list and its cards total to. A statement's balance is `owed` less
 * `creditAvailable`, which is why the two are separate.
 */
export const customerAccountSchema = z
  .strictObject({
    id: z.uuid().meta({ description: 'The contact id.' }),
    name: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    isActive: z.boolean(),
    owed: minorUnitsSchema,
    overdue: minorUnitsSchema.meta({ description: 'The part of `owed` past its due date.' }),
    creditAvailable: minorUnitsSchema.meta({
      description: 'Unapplied payments and credit notes, which can be used on an invoice (D-37).',
    }),
    lastPaymentDate: calendarDateSchema.nullable(),
  })
  .meta({ id: 'CustomerAccount', description: 'One customer and where they stand.' });

export type CustomerAccount = z.infer<typeof customerAccountSchema>;

export const customerAccountPageSchema = z
  .strictObject({
    items: z.array(customerAccountSchema),
    nextCursor: pageCursorSchema.nullable(),
    total: z.int().nonnegative(),
  })
  .meta({
    id: 'CustomerAccountPage',
    description: 'One page of customers, in the order asked for.',
  });

export type CustomerAccountPage = z.infer<typeof customerAccountPageSchema>;

export const customersSummaryQuerySchema = z.strictObject({ asOf: calendarDateSchema.optional() });

export type CustomersSummaryQuery = z.input<typeof customersSummaryQuerySchema>;

export const customersSummarySchema = z
  .strictObject({
    asOf: calendarDateSchema,
    buckets: z
      .array(
        z.strictObject({
          bucket: agingBucketSchema,
          amount: minorUnitsSchema,
          customers: z.int().nonnegative(),
        }),
      )
      .meta({ description: 'Every bucket, in order, including the empty ones.' }),
  })
  .meta({
    id: 'CustomersSummary',
    description: 'What customers owe on open invoices, by how late it is.',
  });

export type CustomersSummary = z.infer<typeof customersSummarySchema>;
