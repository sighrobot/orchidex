import type { PersonRole } from 'lib/people';

export const ROLE_LABELS: Record<PersonRole, string> = {
  both: 'Originated and registered',
  originated: 'Originated, registered by others',
  registered: 'Registered for others',
};

// Each role as a shade of the text colour: their own crosses darkest.
export const ROLE_ALPHA: Record<PersonRole, number> = {
  both: 1,
  originated: 0.5,
  registered: 0.2,
};
