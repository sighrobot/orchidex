// What changed on Orchidex, newest first, for /about/changelog. Only changes
// a visitor would notice or care about; routine data updates, dependency
// bumps and small fixes stay out. Add an entry when a feature ships.
export type ChangelogEntry = {
  // ISO date (YYYY-MM-DD) the change went live.
  date: string;
  title: string;
  // Each item may link to a page with markdown-style [text](/path) links.
  // Use canonical URLs (see makeHrefGrex, makeHrefPeople) so none redirect.
  items: string[];
};

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-05',
    title: 'Changelog',
    items: ['This page, listing what has changed on Orchidex since launch.'],
  },
  {
    date: '2026-12-03',
    title: 'A unified orchid database',
    items: [
      'Orchidex now reads from a single database that merges the RHS orchid register with Kew’s World Checklist of Vascular Plants: WCVP decides what counts as a species, RHS decides hybrids.',
      '[Species pages](/phalaenopsis/amabilis/K151132) now use their WCVP identity, and old RHS species links redirect to them.',
      'Progeny counts show the real number of descendants, and long progeny and [registrant](/registrant/Taida) lists load page by page.',
      'Unknown orchids and registrants now show a proper “not found” page.',
      'Rebuilt sitemaps so search engines can find every species, hybrid, genus and person.',
    ],
  },
  {
    date: '2026-11-30',
    title: 'Originator dominance',
    items: [
      'New [Explore chart](/learn/originator-dominance) showing which originators have produced the most registered hybrids over time.',
      'Upgraded to Next.js 16 and hardened the public API against malformed queries.',
    ],
  },
  {
    date: '2026-11-14',
    title: 'Reworked hybridizer',
    items: [
      'The [Hybridize tool](/learn/hybridize) was reworked to make picking parents and reading the resulting ancestry easier.',
      'Related pages ([Explore tools](/learn), [About pages](/about)) are now linked from a strip under the header.',
      'Hybrids with placeholder RHS parents are no longer tagged as primary hybrids.',
    ],
  },
  {
    date: '2026-11-13',
    title: 'Interactive genus parentage map',
    items: [
      'The [genus parentage treemap](/learn/parentage/vanda) was remade on canvas with live data and a guided tour.',
      'A new genus picker with search, record counts and abbreviations.',
      'Parentage filters show species and hybrid counts separately and can be reset inline.',
    ],
  },
  {
    date: '2026-11-12',
    title: 'Interactive dominance charts',
    items: [
      '[Genus](/learn/genus-dominance) and [registrant dominance](/learn/registrant-dominance) charts were remade with live data, pinch and scroll zooming, and labels that adapt as you zoom.',
      'Highlight genera by hovering, clicking or searching.',
      'Guided tours walk through how to read each chart.',
    ],
  },
  {
    date: '2026-11-10',
    title: 'New orchid page header',
    items: [
      '[Orchid pages](/phalaenopsis/sogo-yukidian/111441) open with a new header summarizing the name, parents, registration and type.',
    ],
  },
  {
    date: '2026-11-09',
    title: 'Redesign, tables and dark mode',
    items: [
      'Redesigned [home page](/) and [Explore page](/learn).',
      'Light, dark and system themes, with charts and the ancestry graph following along.',
      '[Search results](/search), [registrant records](/registrant/Taida) and [progeny lists](/phalaenopsis/sogo-yukidian/111441) now appear in a compact, sortable table.',
      'An [empty hybrid search](/search?type=hybrid) lists every registration, newest first; Recent now points there.',
    ],
  },
  {
    date: '2026-11-08',
    title: 'One search page',
    items: [
      'Basic, hybrid and advanced search were consolidated into a [single search page](/search).',
      'Basic search now returns up to 1,000 results.',
    ],
  },
  {
    date: '2026-10-26',
    title: 'OrchidRoots links',
    items: ['Links to OrchidRoots follow their new URL format.'],
  },
  {
    date: '2026-04-18',
    title: 'Faster pages',
    items: [
      '[Orchid pages](/phalaenopsis/sogo-yukidian/111441) are cached and refreshed hourly, and pages query the database directly, so they load noticeably faster.',
    ],
  },
  {
    date: '2025-08-07',
    title: 'Refreshed controls',
    items: [
      'New navigation menu, buttons, selects and a searchable genus combobox.',
      'Updated logo.',
    ],
  },
  {
    date: '2025-05-06',
    title: 'Better name search',
    items: [
      '[Search](/search) handles initialed names (e.g. “J. Smith”) more reliably.',
    ],
  },
  {
    date: '2025-02-02',
    title: 'IPNI links',
    items: [
      '[Species](/phalaenopsis/amabilis/K151132) link to their International Plant Names Index records.',
    ],
  },
  {
    date: '2025-01-05',
    title: 'Clearer registration dates',
    items: [
      'Registration dates are presented more clearly on [orchid pages](/phalaenopsis/sogo-yukidian/111441).',
    ],
  },
  {
    date: '2024-09-21',
    title: 'Faster, accent-insensitive search',
    items: [
      '[Full-text search](/search) was reimplemented to be faster and to ignore accents.',
      'Genus abbreviations are expanded as you type.',
      'Misspelled and garbled parent names in the register are corrected.',
    ],
  },
  {
    date: '2024-08-23',
    title: 'Progeny improvements',
    items: [
      'The [progeny list](/phalaenopsis/sogo-yukidian/111441) was redesigned, filters on the server and loads much faster.',
      '[Species pages](/phalaenopsis/amabilis/K151132) open on the Ancestry tab.',
      'Added a Support Orchidex button.',
    ],
  },
  {
    date: '2024-07-21',
    title: 'Learn and dominance charts',
    items: [
      'A new [Learn section](/learn) with [genus dominance](/learn/genus-dominance) and [registrant dominance](/learn/registrant-dominance) charts.',
      'New [home page](/) content.',
    ],
  },
  {
    date: '2024-06-30',
    title: 'Separate hybrid and advanced search',
    items: [
      '[Hybrid search](/search?filters=hybrid) and [advanced search](/search?filters=advanced) became separate tools.',
    ],
  },
  {
    date: '2024-04-28',
    title: 'Hybridizer in the menu',
    items: [
      'The [Hybridize tool](/learn/hybridize) was refined and added to the main navigation.',
    ],
  },
  {
    date: '2024-01-13',
    title: 'Instant ancestry',
    items: [
      'Ancestry is fetched with a single recursive query, so even deep family trees load quickly.',
    ],
  },
  {
    date: '2023-12-04',
    title: 'New hybridizer',
    items: [
      'A redesigned [Hybridize tool](/learn/hybridize): pick two parents and see the cross’s combined ancestry, with recent registrations for inspiration.',
      'Existing hybrids show their registered ancestry when picked.',
    ],
  },
  {
    date: '2023-09-30',
    title: 'Search everywhere',
    items: [
      'A search bar in the site header, with a mobile navigation menu.',
      'Name pills (species, primary, natural, intergeneric) explain themselves when tapped.',
      'Parents are linked by registration id throughout the site.',
    ],
  },
  {
    date: '2023-09-24',
    title: 'Full-text search',
    items: [
      'A simple [search box](/search) that searches every name and registrant.',
    ],
  },
  {
    date: '2023-09-11',
    title: 'Interactive ancestry graph',
    items: [
      'The [ancestry tree](/phalaenopsis/sogo-yukidian/111441) was remade as an interactive, zoomable graph with a fullscreen view and depth controls.',
    ],
  },
  {
    date: '2023-09-02',
    title: 'Move to PostgreSQL',
    items: [
      'The data moved to PostgreSQL, making every page faster and keeping new registrations in sync daily.',
    ],
  },
  {
    date: '2023-08-12',
    title: 'Genus pages',
    items: [
      'Each genus has [its own page](/phalaenopsis) with registrations over time and a summary.',
    ],
  },
  {
    date: '2023-08-01',
    title: 'Learn section',
    items: [
      '[Hybridize](/learn/hybridize) and [Parentage](/learn/parentage/vanda) tools moved into a new [Learn section](/learn).',
      'Ancestry chart controls.',
    ],
  },
  {
    date: '2023-04-30',
    title: 'Sitemaps',
    items: ['Every orchid page is listed for search engines.'],
  },
  {
    date: '2023-03-26',
    title: 'Parentage map',
    items: [
      'A [treemap](/learn/parentage/vanda) of the genera that parent each genus’s hybrids, linked from orchid pages.',
    ],
  },
  {
    date: '2023-03-04',
    title: 'Family tree',
    items: [
      'A [family tree view](/phalaenopsis/sogo-yukidian/111441) of each hybrid’s ancestry, with colour-coded name pills.',
    ],
  },
  {
    date: '2023-02-20',
    title: 'The big redesign',
    items: [
      'A completely new look for [orchid](/phalaenopsis/sogo-yukidian/111441), [registrant](/registrant/Taida) and [home](/) pages.',
      'Species data from Kew’s World Checklist of Vascular Plants.',
      '[Registrant pages](/registrant/Taida) list the parent registrants they work with.',
      'An [About page](/about) and a page explaining [our data](/about/data).',
    ],
  },
  {
    date: '2022-06-05',
    title: 'Full register refresh',
    items: [
      'A rewritten scraper keeps Orchidex in step with the complete RHS register.',
    ],
  },
  {
    date: '2021-10-21',
    title: 'Global search and shareable hybridizer',
    items: [
      'A global search overlay available from any page.',
      '[Hybridizer](/learn/hybridize) results can be shared by link.',
      'Refreshed layout and updated genus abbreviations.',
    ],
  },
  {
    date: '2021-09-26',
    title: 'Genus treemap',
    items: ['A first treemap of registrations by genus.'],
  },
  {
    date: '2021-05-30',
    title: 'Daily updates',
    items: [
      'New RHS registrations are fetched automatically every day.',
      'The codebase moved to TypeScript.',
    ],
  },
  {
    date: '2021-04-22',
    title: 'Hybridizer',
    items: [
      'A first [Hybridizer tool](/learn/hybridize) for imagining crosses between two orchids.',
      '[Species ancestry lists](/phalaenopsis/sogo-yukidian/111441) show the percentage each species contributes.',
    ],
  },
  {
    date: '2021-03-29',
    title: 'Name pills and smarter search',
    items: [
      'Species, primary, natural and intergeneric pills on every name.',
      'Search by synonym genus and epithet, with normalized spelling.',
      'Species epithets are italicized.',
    ],
  },
  {
    date: '2021-03-14',
    title: 'Ancestry',
    items: [
      'An [ancestry chart](/phalaenopsis/sogo-yukidian/111441) for every hybrid.',
      'Natural hybrids are marked with the × symbol.',
      'Links to external orchid resources.',
    ],
  },
  {
    date: '2021-03-09',
    title: 'Hybrid search',
    items: [
      '[Search by seed parent, pollen parent](/search?filters=hybrid) or the hybrid itself from one form.',
      'Share buttons on orchid pages.',
    ],
  },
  {
    date: '2021-03-07',
    title: 'Orchidex launches',
    items: [
      '[Search](/search) the RHS orchid register and view [every registered hybrid](/phalaenopsis/sogo-yukidian/111441).',
      '[Genus](/phalaenopsis) and [registrant](/registrant/Taida) pages.',
      'Installable as an app on your phone.',
    ],
  },
];
