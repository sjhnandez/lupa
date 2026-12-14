import type { Category, CategoryFlow } from './types.ts';

type Child = [id: string, nameEn: string, nameEs: string];
type Parent = {
  id: string;
  nameEn: string;
  nameEs: string;
  flow: CategoryFlow;
  children: Child[];
};

/** Plan 6.2: two levels with stable ids. A parent id in a filter includes its children. */
const TREE: Parent[] = [
  {
    id: 'food',
    nameEn: 'Food and drink',
    nameEs: 'Comida y bebida',
    flow: 'expense',
    children: [
      ['groceries', 'Groceries', 'Mercado'],
      ['restaurants', 'Restaurants', 'Restaurantes'],
      ['coffee', 'Coffee', 'Café'],
      ['delivery', 'Food delivery', 'Domicilios'],
      ['bars', 'Bars', 'Bares'],
    ],
  },
  {
    id: 'transport',
    nameEn: 'Transport',
    nameEs: 'Transporte',
    flow: 'expense',
    children: [
      ['ride_hailing', 'Ride hailing', 'Viajes en app'],
      ['fuel', 'Fuel', 'Gasolina'],
      ['public_transit', 'Public transit', 'Transporte público'],
      ['parking_tolls', 'Parking and tolls', 'Parqueaderos y peajes'],
    ],
  },
  {
    id: 'housing',
    nameEn: 'Housing',
    nameEs: 'Vivienda',
    flow: 'expense',
    children: [
      ['rent', 'Rent', 'Arriendo'],
      ['electricity', 'Electricity', 'Energía'],
      ['water', 'Water', 'Agua'],
      ['gas_utility', 'Gas', 'Gas'],
      ['internet_phone', 'Internet and phone', 'Internet y celular'],
      ['home_maintenance', 'Home maintenance', 'Mantenimiento del hogar'],
    ],
  },
  {
    id: 'shopping',
    nameEn: 'Shopping',
    nameEs: 'Compras',
    flow: 'expense',
    children: [
      ['clothing', 'Clothing', 'Ropa'],
      ['electronics', 'Electronics', 'Tecnología'],
      ['home_goods', 'Home goods', 'Artículos para el hogar'],
      ['online_marketplaces', 'Online marketplaces', 'Compras en línea'],
    ],
  },
  {
    id: 'health',
    nameEn: 'Health',
    nameEs: 'Salud',
    flow: 'expense',
    children: [
      ['pharmacy', 'Pharmacy', 'Droguería'],
      ['doctor', 'Doctors', 'Médicos'],
      ['gym', 'Gym', 'Gimnasio'],
      ['insurance', 'Insurance', 'Seguros'],
    ],
  },
  {
    id: 'entertainment',
    nameEn: 'Entertainment',
    nameEs: 'Entretenimiento',
    flow: 'expense',
    children: [
      ['streaming', 'Streaming', 'Streaming'],
      ['movies_events', 'Movies and events', 'Cine y eventos'],
      ['games', 'Games', 'Videojuegos'],
    ],
  },
  {
    id: 'travel',
    nameEn: 'Travel',
    nameEs: 'Viajes',
    flow: 'expense',
    children: [
      ['flights', 'Flights', 'Vuelos'],
      ['lodging', 'Lodging', 'Alojamiento'],
      ['travel_other', 'Other travel', 'Otros gastos de viaje'],
    ],
  },
  {
    id: 'education',
    nameEn: 'Education',
    nameEs: 'Educación',
    flow: 'expense',
    children: [
      ['courses', 'Courses', 'Cursos'],
      ['books', 'Books', 'Libros'],
    ],
  },
  {
    id: 'personal',
    nameEn: 'Personal care',
    nameEs: 'Cuidado personal',
    flow: 'expense',
    children: [
      ['hair_beauty', 'Hair and beauty', 'Peluquería y belleza'],
      ['gifts_donations', 'Gifts and donations', 'Regalos y donaciones'],
    ],
  },
  {
    id: 'fees',
    nameEn: 'Fees and interest',
    nameEs: 'Comisiones e intereses',
    flow: 'expense',
    children: [
      ['bank_fees', 'Bank fees', 'Comisiones bancarias'],
      ['interest_charged', 'Interest charged', 'Intereses cobrados'],
    ],
  },
  {
    id: 'income',
    nameEn: 'Income',
    nameEs: 'Ingresos',
    flow: 'income',
    children: [
      ['salary', 'Salary', 'Salario'],
      ['freelance', 'Freelance', 'Trabajo independiente'],
      ['refunds', 'Refunds', 'Reembolsos'],
      ['interest_earned', 'Interest earned', 'Intereses ganados'],
    ],
  },
  {
    id: 'transfers',
    nameEn: 'Transfers',
    nameEs: 'Transferencias',
    flow: 'transfer',
    children: [
      ['card_payment', 'Card payment', 'Pago de tarjeta'],
      ['savings_transfer', 'Transfer to savings', 'Transferencia a ahorros'],
    ],
  },
];

/** Parents first, then children; `sort` orders siblings for the interface. */
export const CATEGORIES: Category[] = [
  ...TREE.map((parent, index) => ({
    id: parent.id,
    parentId: null,
    nameEn: parent.nameEn,
    nameEs: parent.nameEs,
    flow: parent.flow,
    sort: (index + 1) * 100,
  })),
  ...TREE.flatMap((parent, index) =>
    parent.children.map(([id, nameEn, nameEs], childIndex) => ({
      id,
      parentId: parent.id,
      nameEn,
      nameEs,
      flow: parent.flow,
      sort: (index + 1) * 100 + childIndex + 1,
    })),
  ),
];

export const PARENT_IDS = TREE.map((parent) => parent.id);
export const CHILD_IDS = TREE.flatMap((parent) => parent.children.map(([id]) => id));
