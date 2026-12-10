// The breeder network's data, as /api/breeder-network serves it: shared by
// the server, which gathers it, and the chart, which draws it.
//
// A breeder is an RHS originator, by name as registered. One breeder links
// to another when they used a plant the other originated as the seed
// parent or pollen parent of a cross of their own.

// One breeder: [name, median year of their registrations or null, first
// year, last year, registrations they originated, their main genus's place
// in `genera`].
export type BreederNode = [
  string,
  number | null,
  number | null,
  number | null,
  number,
  number,
];

// One breeder's use of another's plants, by their places in `people`:
// [whose plants, who used them, crosses using them as seed parent, as
// pollen parent].
export type BreederLink = [number, number, number, number];

export type BreederNetworkData = {
  // Main genera, most breeders first.
  genera: string[];
  people: BreederNode[];
  links: BreederLink[];
};

// Names the registry uses for no one: left out.
export const NOT_A_BREEDER = ['', 'O/U', 'Unknown'];
