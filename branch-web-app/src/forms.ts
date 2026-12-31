/** What a branch rep records. Colours, icons and wording follow the prototype. */
export type FormKey = 'refill' | 'sell' | 'payment' | 'rent' | 'return' | 'give' | 'expense';
export interface FormDef { label: string; hint: string; icon: string; bg: string; fg: string; cust: 'optional' | 'required' | 'none'; cash: boolean }
export const FORMS: Record<FormKey, FormDef> = {
  refill: { label: 'Water refill', hint: '19L, 13L or open water', icon: 'M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z', bg: '#DCEFFB', fg: '#1D5F99', cust: 'optional', cash: true },
  sell: { label: 'Sell', hint: '19L and 13L bottles, caps', icon: 'M3 12V4h8l10 10-8 8zM7 7.5a1 1 0 1 0 2 0a1 1 0 1 0-2 0z', bg: '#E3F3F5', fg: '#0E6E7C', cust: 'optional', cash: true },
  payment: { label: 'Collect cash', hint: 'Customer pays balance', icon: 'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z', bg: '#E8F6EC', fg: '#1C7A3E', cust: 'required', cash: true },
  rent: { label: 'Rent out bottle', hint: 'Against deposit', icon: 'M13 4h7v7M20 4l-9 9M18 14v6H4V6h6', bg: '#FFF1DC', fg: '#8A4B08', cust: 'required', cash: true },
  return: { label: 'Receive bottle back', hint: 'Admin approves first', icon: 'M11 20H4v-7M4 20l9-9M6 10V4h14v14h-6', bg: '#EFEDFF', fg: '#5B3FC4', cust: 'required', cash: true },
  give: { label: 'Cash give', hint: 'Pay wallet or approved deposit', icon: 'M3 6h18v12H3zM12 15V9M9.5 11.5L12 9l2.5 2.5', bg: '#FCE8F3', fg: '#A3246B', cust: 'required', cash: true },
  expense: { label: 'Expense', hint: 'Cash paid out', icon: 'M3 7h18v12H3zM6 7l2-3h8l2 3M9 13h6', bg: '#FDECEC', fg: '#B42318', cust: 'none', cash: true },
};
