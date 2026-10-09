/**
 * Free and public places to take junk yourself, by city. Every line comes from an official page, listed in `source`,
 * and `checkedOn` is the day it was read. Rules and hours change, so the page tells people to confirm before they go.
 * Only add a city after reading its official page. Do not fill in hours or fees from memory or from third-party sites:
 * for Houston, city pages disagree on the days open, so no hours are shown.
 */
export interface DumpSite { name: string; address: string }
export interface DumpOption {
  metroId: string
  title: string
  summary: string
  sites: DumpSite[]
  rules: string[]
  /** things we could not confirm, shown to the reader so nobody drives there on a guess */
  unconfirmed: string[]
  source: { label: string; url: string }[]
  checkedOn: string
}

export const DUMP_OPTIONS: DumpOption[] = [
  {
    metroId: 'hou',
    title: 'Houston neighborhood depositories',
    summary: 'The City of Houston runs six drop-off sites that City of Houston residents can use for free. Contractors and businesses cannot.',
    sites: [
      { name: 'North', address: '9003 N Main, 77022' },
      { name: 'Northwest', address: '14400 Sommermeyer, 77041' },
      { name: 'Northeast', address: '5565 Kirkpatrick, 77028' },
      { name: 'Southeast', address: '2240 Central Street, 77017' },
      { name: 'South', address: '5100 Sunbeam, 77033' },
      { name: 'Southwest', address: '10785 SW Freeway, 77074' },
    ],
    rules: [
      'Free for City of Houston residents, up to four visits a month.',
      'Bring proof of residency: a Texas driver license or ID plus a recent utility bill or a city property tax receipt.',
      'Contractors, businesses and commercial vehicles are not allowed.',
      'You unload everything yourself, and the wait can be long (up to about two hours).',
      'Vehicles over two tons and trailers with compartments longer than 16 feet are not accepted.',
      'Building materials: up to four cubic yards, and no roofing shingles, brick or plaster.',
      'Appliances that hold refrigerant need a tag showing a technician removed it.',
    ],
    unconfirmed: [
      'Opening days and hours. Two city pages disagree (Tuesday or Wednesday to Sunday, 10 a.m. to 7 p.m.). Call 311 first.',
      'Whether people outside the City of Houston limits (for example Spring) can use them. The city rules above are for City of Houston residents.',
    ],
    source: [{ label: 'City of Houston Solid Waste: neighborhood depositories', url: 'https://www.houstontx.gov/solidwaste/depositories.html' }],
    checkedOn: '2026-10-09',
  },
]

export const dumpOptionFor = (metroId: string) => DUMP_OPTIONS.find((d) => d.metroId === metroId)
