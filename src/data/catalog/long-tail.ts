import { foldForSearch } from '../../core/search-text.ts';
import { Stream } from '../generator/random.ts';

import type { DatasetId, TailMerchant } from './types.ts';

/**
 * The long tail (plan 6.3): 500 small merchants per dataset, built from templates such as
 * "Panadería {name}" or "{surname}'s Hardware", deterministically. The generator picks them for
 * part of everyday spending, so most appear a few times; they make merchant lookup a retrieval
 * problem. Sixteen per dataset are in the June trip's city and appear only during the trip.
 */

type Template = {
  /** Placeholders: {name} {surname} {street} {saint} {adjective} {animal} {place} */
  pattern: string;
  categoryId: string;
  /** Typical amount in major units. */
  typical: number;
  count: number;
  area?: 'home' | 'trip';
};

type Fillers = Record<string, readonly string[]>;

// prettier-ignore
const US_FILLERS: Fillers = {
  name: [
    'Joe', 'Maria', 'Rosa', 'Hank', 'Lupe', 'Rudy', 'Betty', 'Earl', 'Dolores', 'Sal', 'Frank',
    'Tina', 'Vic', 'Gus', 'Lola', 'Marty', 'Nina', 'Ray', 'Tony', 'Willie', 'Dot', 'Benny',
    'Carmen', 'Ollie', 'June', 'Louie', 'Pearl', 'Manny', 'Rita', 'Abe',
  ],
  surname: [
    'Garcia', 'Miller', 'Nguyen', 'Patel', 'Johnson', 'Hernandez', 'Schmidt', 'Kowalski',
    'Okafor', 'Brooks', 'Ramirez', 'Walker', 'Kim', 'Lopez', 'Fischer', 'Novak', 'Reyes',
    'Sullivan', 'Chen', 'Murphy', 'Baker', 'Castillo', 'Dubois', 'Iverson', 'Moreno',
  ],
  street: [
    'Lamar', 'Congress', 'Guadalupe', 'Burnet', 'Riverside', 'Cesar Chavez', 'Manor', 'Airport',
    'Oltorf', 'Rundberg', 'South First', 'East Sixth', 'Barton Springs', 'Mueller', 'Hyde Park',
    'Zilker', 'Bouldin', 'Tarrytown', 'Clarksville', 'Crestview', 'Windsor', 'Bee Cave',
    'Slaughter', 'Parmer', 'William Cannon', 'Anderson', 'Koenig', 'Rosedale', 'Travis Heights',
    'Holly', 'Montopolis', 'Brodie',
  ],
  adjective: [
    'Golden', 'Lucky', 'Blue', 'Rusty', 'Wild', 'Silver', 'Lazy', 'Little', 'Old', 'Red',
    'Velvet', 'Brave', 'Happy', 'Hidden', 'Jolly', 'Quiet',
  ],
  animal: [
    'Fox', 'Owl', 'Armadillo', 'Bison', 'Crow', 'Mule', 'Goat', 'Heron', 'Coyote', 'Bear',
    'Badger', 'Rabbit',
  ],
  place: ['Pacific Beach', 'Ocean Beach', 'La Jolla', 'Mission Beach', 'Coronado', 'Gaslamp'],
};

// prettier-ignore
const US_TEMPLATES: Template[] = [
  { pattern: "{name}'s Diner", categoryId: 'restaurants', typical: 24, count: 20 },
  { pattern: '{street} Taqueria', categoryId: 'restaurants', typical: 15, count: 25 },
  { pattern: "{name}'s BBQ", categoryId: 'restaurants', typical: 26, count: 15 },
  { pattern: '{street} Thai Kitchen', categoryId: 'restaurants', typical: 22, count: 15 },
  { pattern: '{street} Pho', categoryId: 'restaurants', typical: 18, count: 12 },
  { pattern: "{name}'s Pizza", categoryId: 'restaurants', typical: 21, count: 18 },
  { pattern: '{street} Burger Co.', categoryId: 'restaurants', typical: 17, count: 12 },
  { pattern: '{street} Deli', categoryId: 'restaurants', typical: 14, count: 12 },
  { pattern: '{street} Coffee', categoryId: 'coffee', typical: 6, count: 25 },
  { pattern: '{adjective} Bean Coffee', categoryId: 'coffee', typical: 6, count: 15 },
  { pattern: '{street} Bakery', categoryId: 'coffee', typical: 9, count: 15 },
  { pattern: "{name}'s Donuts", categoryId: 'coffee', typical: 7, count: 10 },
  { pattern: '{street} Market', categoryId: 'groceries', typical: 28, count: 25 },
  { pattern: "{name}'s Corner Store", categoryId: 'groceries', typical: 14, count: 20 },
  { pattern: "{name}'s Pub", categoryId: 'bars', typical: 32, count: 15 },
  { pattern: 'The {adjective} {animal}', categoryId: 'bars', typical: 36, count: 25 },
  { pattern: "{surname}'s Hardware", categoryId: 'home_maintenance', typical: 38, count: 20 },
  { pattern: '{surname} & Sons Plumbing', categoryId: 'home_maintenance', typical: 175, count: 12 },
  { pattern: '{street} Laundromat', categoryId: 'home_maintenance', typical: 12, count: 15 },
  { pattern: "{name}'s Barbershop", categoryId: 'hair_beauty', typical: 30, count: 20 },
  { pattern: '{street} Nail Spa', categoryId: 'hair_beauty', typical: 45, count: 12 },
  { pattern: '{surname} Family Pharmacy', categoryId: 'pharmacy', typical: 22, count: 12 },
  { pattern: '{surname} Dental', categoryId: 'doctor', typical: 140, count: 12 },
  { pattern: '{street} Urgent Care', categoryId: 'doctor', typical: 95, count: 8 },
  { pattern: '{street} Boutique', categoryId: 'clothing', typical: 65, count: 15 },
  { pattern: "{name}'s Vintage", categoryId: 'clothing', typical: 40, count: 10 },
  { pattern: "{name}'s Florist", categoryId: 'gifts_donations', typical: 55, count: 10 },
  { pattern: '{surname} Books', categoryId: 'books', typical: 22, count: 10 },
  { pattern: '{street} Home & Garden', categoryId: 'home_goods', typical: 45, count: 12 },
  { pattern: '{street} Parking', categoryId: 'parking_tolls', typical: 10, count: 15 },
  { pattern: '{street} Gas & Go', categoryId: 'fuel', typical: 38, count: 12 },
  { pattern: '{street} Live', categoryId: 'movies_events', typical: 35, count: 10 },
  // The June trip: San Diego.
  { pattern: "{name}'s Fish Tacos", categoryId: 'restaurants', typical: 19, count: 4, area: 'trip' },
  { pattern: '{place} Grill', categoryId: 'restaurants', typical: 34, count: 4, area: 'trip' },
  { pattern: '{place} Coffee', categoryId: 'coffee', typical: 7, count: 3, area: 'trip' },
  { pattern: '{place} Surf Bar', categoryId: 'bars', typical: 30, count: 3, area: 'trip' },
  { pattern: '{place} Surf Shop', categoryId: 'clothing', typical: 48, count: 2, area: 'trip' },
];

// prettier-ignore
const CO_FILLERS: Fillers = {
  name: [
    'Doña Rosa', 'El Progreso', 'La Esperanza', 'Don Pedro', 'La 72', 'El Prado', 'La Bendición',
    'El Buen Sabor', 'Mi Ranchito', 'Los Andes', 'La Fe', 'El Triunfo', 'San José', 'La Victoria',
    'Doña Marta', 'El Paisa', 'La Costeña', 'El Porvenir', 'Las Delicias', 'Don Chepe',
    'La Única', 'El Sol', 'La Palma', 'Los Robles', 'Alto Prado', 'Riomar', 'El Recreo',
    'Boston', 'La Concepción', 'Las Flores', 'El Bosque', 'Santa Mónica', 'Ciudad Jardín',
    'La Campiña', 'El Golf', 'Los Nogales', 'Miramar', 'El Carmen', 'Bellavista', 'La Cumbre',
    'El Rosario', 'Villa Santos', 'Don Toño', 'La Bonga', 'El Edén',
  ],
  surname: [
    'Pérez', 'Gómez', 'Rodríguez', 'Martínez', 'Herrera', 'Barrios', 'Charris', 'Mendoza',
    'Torres', 'Castro', 'Polo', 'De la Hoz', 'Ospino', 'Cantillo', 'Salcedo', 'Pacheco',
    'Navarro', 'Molina', 'Rojas', 'Vargas', 'Fontalvo', 'Altamar', 'Bolaño', 'Escorcia',
  ],
  saint: [
    'San Jorge', 'San Rafael', 'Santa Ana', 'San Martín', 'Santa Lucía', 'San Antonio',
    'San Nicolás', 'Santa Teresa', 'San Judas', 'San Miguel', 'Santa Rita', 'San Pablo',
    'San Juan', 'Santa Clara', 'San Francisco', 'Santa Marta', 'San Roque', 'Santo Tomás',
    'San Lucas', 'San Benito', 'Santa Isabel', 'San Gabriel', 'Santa Cecilia', 'San Pedro',
    'Santa Elena', 'San Vicente', 'Santa Inés', 'San Andrés', 'Santa Rosa', 'San Cristóbal',
    'San Ignacio', 'Santa Bárbara',
  ],
  place: ['Spratt Bight', 'Rocky Cay', 'San Luis', 'Johnny Cay', 'El Cove', 'La Loma', 'Sound Bay'],
};

// prettier-ignore
const CO_TEMPLATES: Template[] = [
  { pattern: 'Restaurante {name}', categoryId: 'restaurants', typical: 32000, count: 30 },
  { pattern: 'Asadero {name}', categoryId: 'restaurants', typical: 28000, count: 20 },
  { pattern: 'Comidas Rápidas {name}', categoryId: 'restaurants', typical: 18000, count: 15 },
  { pattern: 'Fritos {name}', categoryId: 'restaurants', typical: 9000, count: 15 },
  { pattern: 'Restaurante Típico {name}', categoryId: 'restaurants', typical: 30000, count: 10 },
  { pattern: 'Pizzería {name}', categoryId: 'restaurants', typical: 35000, count: 12 },
  { pattern: 'Sancochos {name}', categoryId: 'restaurants', typical: 22000, count: 10 },
  { pattern: 'Cafetería {name}', categoryId: 'coffee', typical: 7000, count: 25 },
  { pattern: 'Panadería {name}', categoryId: 'coffee', typical: 9000, count: 30 },
  { pattern: 'Tienda {name}', categoryId: 'groceries', typical: 15000, count: 30 },
  { pattern: 'Frutería {name}', categoryId: 'groceries', typical: 18000, count: 15 },
  { pattern: 'Carnicería {name}', categoryId: 'groceries', typical: 35000, count: 12 },
  { pattern: 'Minimercado {name}', categoryId: 'groceries', typical: 25000, count: 18 },
  { pattern: 'Droguería {saint}', categoryId: 'pharmacy', typical: 24000, count: 30 },
  { pattern: 'Licorera {name}', categoryId: 'bars', typical: 45000, count: 12 },
  { pattern: 'Estanco {name}', categoryId: 'bars', typical: 30000, count: 12 },
  { pattern: 'Billares {name}', categoryId: 'bars', typical: 25000, count: 8 },
  { pattern: 'Ferretería {surname}', categoryId: 'home_maintenance', typical: 45000, count: 20 },
  { pattern: 'Lavandería {name}', categoryId: 'home_maintenance', typical: 25000, count: 10 },
  { pattern: 'Cerrajería {surname}', categoryId: 'home_maintenance', typical: 60000, count: 8 },
  { pattern: 'Peluquería {name}', categoryId: 'hair_beauty', typical: 25000, count: 20 },
  { pattern: 'Barbería {name}', categoryId: 'hair_beauty', typical: 20000, count: 18 },
  { pattern: 'Spa de Uñas {name}', categoryId: 'hair_beauty', typical: 35000, count: 8 },
  { pattern: 'Miscelánea {name}', categoryId: 'home_goods', typical: 20000, count: 15 },
  { pattern: 'Papelería {name}', categoryId: 'home_goods', typical: 12000, count: 12 },
  { pattern: 'Almacén {surname}', categoryId: 'clothing', typical: 90000, count: 12 },
  { pattern: 'Zapatería {name}', categoryId: 'clothing', typical: 120000, count: 10 },
  { pattern: 'Óptica {name}', categoryId: 'doctor', typical: 150000, count: 6 },
  { pattern: 'Consultorio Odontológico {surname}', categoryId: 'doctor', typical: 120000, count: 8 },
  { pattern: 'Floristería {name}', categoryId: 'gifts_donations', typical: 60000, count: 8 },
  { pattern: 'Parqueadero {name}', categoryId: 'parking_tolls', typical: 5000, count: 15 },
  { pattern: 'Estación de Servicio {name}', categoryId: 'fuel', typical: 90000, count: 10 },
  // The June trip: San Andrés.
  { pattern: 'Restaurante {place}', categoryId: 'restaurants', typical: 60000, count: 5, area: 'trip' },
  { pattern: 'Pescadería {place}', categoryId: 'restaurants', typical: 55000, count: 4, area: 'trip' },
  { pattern: 'Café {place}', categoryId: 'coffee', typical: 9000, count: 3, area: 'trip' },
  { pattern: 'Kiosko {place}', categoryId: 'bars', typical: 40000, count: 4, area: 'trip' },
];

const SETUP: Record<
  DatasetId,
  { fillers: Fillers; templates: Template[]; home: string; trip: string }
> = {
  us: { fillers: US_FILLERS, templates: US_TEMPLATES, home: 'AUSTIN TX', trip: 'SAN DIEGO CA' },
  co: { fillers: CO_FILLERS, templates: CO_TEMPLATES, home: 'BARRANQUILLA', trip: 'SAN ANDRES' },
};

const PLACEHOLDER = /\{(\w+)\}/g;

/** Every way to fill the pattern's placeholders, in a fixed order. */
function fillings(pattern: string, fillers: Fillers): string[] {
  const keys = [...pattern.matchAll(PLACEHOLDER)].map((m) => m[1] ?? '');
  let results = [pattern];
  for (const key of keys) {
    const options = fillers[key];
    if (!options) throw new Error(`No fillers for {${key}} in "${pattern}"`);
    results = results.flatMap((partial) =>
      options.map((option) => partial.replace(`{${key}}`, option)),
    );
  }
  // English possessive of a name ending in s: "Dolores' Diner".
  return results.map((name) => name.replace(/s's\b/g, "s'"));
}

/** Upper-case ASCII, as bank descriptors print it, cut to 22 characters before the place. */
function descriptorName(name: string): string {
  return foldForSearch(name).toUpperCase().slice(0, 22).trim();
}

export function longTailMerchants(datasetId: DatasetId): TailMerchant[] {
  const { fillers, templates, home, trip } = SETUP[datasetId];
  const stream = Stream.of(datasetId, 'long-tail');
  const ids = new Set<string>();
  const result: TailMerchant[] = [];
  for (const template of templates) {
    const area = template.area ?? 'home';
    let added = 0;
    for (const name of stream.shuffle(fillings(template.pattern, fillers))) {
      if (added === template.count) break;
      const id = `${datasetId}_lt_${foldForSearch(name).replace(/[^a-z0-9]+/g, '_')}`;
      if (ids.has(id)) continue;
      ids.add(id);
      added += 1;
      const prefix = datasetId === 'us' && area === 'home' && stream.chance(0.5) ? 'SQ *' : '';
      result.push({
        id,
        datasetId,
        name,
        aliases: [],
        descriptor: `${prefix}${descriptorName(name)} ${area === 'trip' ? trip : home}`,
        categoryId: template.categoryId,
        typical: template.typical,
        area,
      });
    }
    if (added < template.count) {
      throw new Error(`"${template.pattern}" has only ${String(added)} distinct names`);
    }
  }
  return result;
}
