import { Role } from '../generated/prisma/enums';

export type SubjectKind = 'staff' | 'customer';

/** Who is calling the API, taken from the access token. */
export interface Actor {
  kind: SubjectKind;
  id: string;
  name: string;
  role?: Role; // staff only
  branchId?: string | null;
}

/** Which day close locks an entry made by this person. */
export function lockRoleFor(actor: Actor): string {
  if (actor.kind === 'customer') return 'admin';
  switch (actor.role) {
    case 'OWNER': return 'owner';
    case 'ACCOUNTANT': return 'accountant';
    case 'BRANCH_REP': return 'rep:' + actor.id;
    default: return 'admin'; // ADMIN and RIDER: the admin's close locks rider entries
  }
}

/** The close role a staff member closes for. */
export function closeRoleFor(actor: Actor): string | null {
  if (actor.kind !== 'staff') return null;
  switch (actor.role) {
    case 'OWNER': return 'owner';
    case 'ADMIN': return 'admin';
    case 'ACCOUNTANT': return 'accountant';
    case 'BRANCH_REP': return 'rep:' + actor.id;
    default: return null; // riders have no close of their own
  }
}

/** The owner and the admin may read everything. Use for reading only: what each may change is decided elsewhere. */
export const canViewAll = (a: Actor) => a.kind === 'staff' && (a.role === 'OWNER' || a.role === 'ADMIN');
