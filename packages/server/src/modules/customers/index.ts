/**
 * Customers as the Customers page shows them: a contact with what it owes, what is late,
 * and what credit it holds. Contacts themselves stay `modules/contacts`; this only reads.
 */
export { customersSummary, getCustomer, listCustomers } from './customers.service';
