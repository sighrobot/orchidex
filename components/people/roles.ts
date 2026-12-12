import type { PersonRole } from 'lib/people';

export const ROLE_LABELS: Record<PersonRole, string> = {
  both: 'Originated and registered',
  originated: 'Originated, registered by others',
  registered: 'Registered for others',
};

// The first three slots of the dataviz reference palette (blue, orange,
// aqua), stepped for each surface. Validated in both modes; orange and aqua
// fall under 3:1 on white, so the legend and tooltips always name the role.
export const ROLE_COLORS: Record<
  'light' | 'dark',
  Record<PersonRole, string>
> = {
  light: { both: '#257de0', originated: '#f47230', registered: '#00b894' },
  dark: { both: '#338ced', originated: '#e76624', registered: '#00a888' },
};
