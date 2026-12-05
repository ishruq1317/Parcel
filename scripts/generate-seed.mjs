// Writes supabase/seed.sql: fictional demo people and about 40 fictional plots in one rural region
// (Alentejo Central, Portugal). Nothing is copied from a real listing. Deterministic: same output every run.
// Usage: npm run seed
import { writeFileSync } from 'node:fs'

// Small seeded generator (mulberry32), so the file only changes when this script does.
let state = 20261206
function rand() {
  state = (state + 0x6d2b79f5) | 0
  let t = Math.imul(state ^ (state >>> 15), 1 | state)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (min, max) => min + rand() * (max - min)
const logBetween = (min, max) => Math.exp(between(Math.log(min), Math.log(max)))
const pick = (items) => items[Math.floor(rand() * items.length)]
/** Picks a key of `{ key: weight }`. */
function weighted(weights) {
  let r = rand() * Object.values(weights).reduce((a, b) => a + b, 0)
  for (const [key, weight] of Object.entries(weights)) if ((r -= weight) < 0) return key
  return Object.keys(weights)[0]
}
const sql = (text) => `'${String(text).replaceAll("'", "''")}'`
const uuid = (prefix, n) => `${prefix}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const people = [
  { id: uuid('0', 1), role: 'seller', name: 'Marta (demo seller)' },
  { id: uuid('0', 2), role: 'seller', name: 'Rui (demo seller)' },
  { id: uuid('0', 3), role: 'seller', name: 'Montado Land (demo agency)' },
  { id: uuid('0', 4), role: 'buyer', name: 'Inês (demo buyer)' },
  { id: uuid('0', 5), role: 'buyer', name: 'Tom (demo buyer)' },
]
const sellers = people.filter((p) => p.role === 'seller')

// Approximate town positions, used only to scatter the plots and to label them "near …".
const towns = [
  { name: 'Estremoz', lng: -7.586, lat: 38.844 },
  { name: 'Évoramonte', lng: -7.716, lat: 38.772 },
  { name: 'Vimieiro', lng: -7.838, lat: 38.829 },
  { name: 'Azaruja', lng: -7.769, lat: 38.7 },
  { name: 'Arraiolos', lng: -7.984, lat: 38.724 },
]

const kinds = {
  building: {
    area: [500, 2500],
    ppm: [28, 75],
    distance: [350, 1300],
    access: { paved: 8, track: 2 },
    water: 0.7,
    power: 0.8,
    intro: 'A plot sized for a single house, close to the village.',
    titles: [
      'Building plot on the edge of the village',
      'Level plot near the church',
      'Corner plot with open views',
      'Plot near the square',
      'Plot for a single-storey house',
      'South-facing building plot',
      'Plot between two lanes',
      'Building plot with an old stone wall',
      'Quiet plot at the end of the lane',
      'Plot beside the old threshing floor',
    ],
  },
  agricultural: {
    area: [8000, 220000],
    ppm: [0.9, 2.8],
    distance: [1500, 6000],
    access: { track: 60, paved: 25, none: 15 },
    water: 0.45,
    power: 0.2,
    intro: 'Open farmland in gently rolling country.',
    titles: [
      'Olive grove on a gentle slope',
      'Pasture in a shallow valley',
      'Arable field on the plateau',
      'South slope suited to vines',
      'Field on deep soil',
      'Open pasture with holm oaks',
      'Field with a dry-stone boundary',
      'Almond terrace',
      'Meadow by the reservoir',
      'Two fields joined by a ford',
      'Market-garden plot',
      'Long field below the ridge',
    ],
  },
  forest: {
    area: [20000, 550000],
    ppm: [0.45, 1.3],
    distance: [2500, 7000],
    access: { track: 55, none: 35, paved: 10 },
    water: 0.15,
    power: 0.05,
    intro: 'Woodland typical of the region, with oak as the main species.',
    titles: [
      'Cork oak montado',
      'Mixed oak woodland',
      'Pine stand on sandy ground',
      'Eucalyptus coppice with a firebreak',
      'Oak woodland with a clearing',
      'Wooded hillside with views',
      'Woodland strip in the valley',
      'Young cork plantation',
      'Holm oak wood on a ridge',
    ],
  },
  mixed: {
    area: [6000, 90000],
    ppm: [1.6, 5.5],
    distance: [900, 5000],
    access: { track: 60, paved: 25, none: 15 },
    water: 0.5,
    power: 0.35,
    intro: 'A mix of open ground and trees, the kind of land a smallholding grows from.',
    titles: [
      'Smallholding land with ruins',
      'Orchard and woodland mix',
      'Pasture and olives',
      'Valley plot with oak shade',
      'Hilltop with oak and open ground',
      'Terraces with fruit trees',
      'Land with an old barn footprint',
      'Grove and meadow',
      'Low-lying plot with poplars',
    ],
  },
}
const accessText = {
  paved: 'It is reached by a paved road.',
  track: 'It is reached by an unpaved track.',
  none: 'There is no road or track to the boundary; access is on foot across neighbouring land.',
}

const M_PER_DEG = 111_320

/** An irregular simple polygon of the given area (m²) around a centre, as [lng, lat] pairs with a closed ring. */
function polygon(centre, area) {
  const n = 4 + Math.floor(rand() * 3)
  const stretch = between(1, 2.1)
  const turn = between(0, Math.PI)
  // Angles stay in order around the centre, so the ring cannot cross itself.
  let pts = Array.from({ length: n }, (_, i) => {
    const angle = ((i + between(-0.28, 0.28)) / n) * 2 * Math.PI
    const r = between(0.75, 1.25)
    const [x, y] = [Math.cos(angle) * r * stretch, Math.sin(angle) * r]
    return [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)]
  })
  const shoelace = Math.abs(pts.reduce((sum, [x, y], i) => sum + x * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * y, 0)) / 2
  const scale = Math.sqrt(area / shoelace)
  pts = pts.map(([x, y]) => [x * scale, y * scale])
  const ring = pts.map(([x, y]) => [centre.lng + x / (M_PER_DEG * Math.cos((centre.lat * Math.PI) / 180)), centre.lat + y / M_PER_DEG])
  return { ring: [...ring, ring[0]], reach: Math.max(...pts.map(([x, y]) => Math.hypot(x, y))) }
}

const placed = []
function place(kind, area) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const town = pick(towns)
    const [distance, bearing] = [between(...kind.distance), between(0, 2 * Math.PI)]
    const centre = {
      lng: town.lng + (Math.cos(bearing) * distance) / (M_PER_DEG * Math.cos((town.lat * Math.PI) / 180)),
      lat: town.lat + (Math.sin(bearing) * distance) / M_PER_DEG,
    }
    const shape = polygon(centre, area)
    const metres = (other) => Math.hypot((other.lng - centre.lng) * M_PER_DEG * Math.cos((centre.lat * Math.PI) / 180), (other.lat - centre.lat) * M_PER_DEG)
    // Plots must not overlap: keep whole "reach" circles apart.
    if (placed.every((other) => metres(other.centre) > other.reach + shape.reach + 40)) {
      placed.push({ centre, reach: shape.reach })
      return { town, ring: shape.ring }
    }
  }
  throw new Error('could not place a plot without overlap')
}

const listings = []
for (const [landUse, kind] of Object.entries(kinds)) {
  for (const title of kind.titles) {
    const area = logBetween(...kind.area)
    const { town, ring } = place(kind, area)
    const access = weighted(kind.access)
    const water = rand() < kind.water
    const power = rand() < kind.power
    listings.push({
      title,
      landUse,
      place: `near ${town.name}`,
      price: Math.max(1000, Math.round((area * between(...kind.ppm)) / 500) * 500),
      visibility: rand() < 0.25 ? 'approximate' : 'exact',
      access,
      water,
      power,
      verified: rand() < 0.4,
      owner: pick(sellers).id,
      ageHours: Math.round(between(2, 75 * 24)),
      wkt: `SRID=4326;POLYGON((${ring.map(([lng, lat]) => `${lng.toFixed(6)} ${lat.toFixed(6)}`).join(', ')}))`,
      description: [
        kind.intro,
        accessText[access],
        water ? 'Water is available on site.' : 'There is no water connection on site.',
        power ? 'Power is available on site.' : 'There is no power connection on site.',
        'This is a fictional demo listing: the plot, the price and the seller are invented.',
      ].join(' '),
    })
  }
}
// Mixed order, so land uses are spread over time and over the list.
listings.sort((a, b) => a.ageHours - b.ageHours)

const out = `-- Generated by scripts/generate-seed.mjs (npm run seed). Do not edit by hand.
-- Fictional demo data: the people, the plots and the prices are invented, and every listing carries the
-- "Demo listing" label. The demo people cannot sign in: they have no password and an address that cannot exist.

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
values
${people
  .map(
    (p, i) =>
      `  ('00000000-0000-0000-0000-000000000000', '${p.id}', 'authenticated', 'authenticated', 'demo-person-${i + 1}@parcela.invalid', '', now(), '{"provider":"email","providers":["email"]}', ${sql(JSON.stringify({ role: p.role, display_name: p.name }))}, now(), now(), '', '', '', '')`,
  )
  .join(',\n')}
on conflict (id) do nothing;

update public.profiles set is_demo = true where id in (${people.map((p) => `'${p.id}'`).join(', ')});

insert into public.listings (id, owner, status, title, description, place, land_use, price, location_visibility, access, water, power,
  boundary, verified_at, is_demo, published_at, created_at)
values
${listings
  .map(
    (l, i) =>
      `  ('${uuid('1', i + 1)}', '${l.owner}', 'published', ${sql(l.title)}, ${sql(l.description)}, ${sql(l.place)}, '${l.landUse}', ${l.price}, '${l.visibility}', '${l.access}', ${l.water}, ${l.power},\n   '${l.wkt}'::extensions.geography, ${l.verified ? `now() - interval '${l.ageHours} hours'` : 'null'}, true, now() - interval '${l.ageHours} hours', now() - interval '${l.ageHours + 30} hours')`,
  )
  .join(',\n')}
on conflict (id) do nothing;
`
writeFileSync(new URL('../supabase/seed.sql', import.meta.url), out)
console.log(`supabase/seed.sql: ${people.length} demo people, ${listings.length} demo listings`)
