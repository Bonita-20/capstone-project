// Reference mock dataset from Build 6 (the live app now talks to the real REST API via api.js).
export const MOCK_EVENTS = [
  {
    id: 'mock-evt-1',
    title: 'Lagos Tech Summit',
    city: 'Lagos',
    venue: 'Landmark Centre',
    startsAt: '2026-12-20T09:00:00.000Z',
    published: true,
    tiers: [
      { id: 'mock-t1', name: 'General', priceCents: 250000, capacity: 100, sold: 42, seatsLeft: 58 },
      { id: 'mock-t2', name: 'VIP', priceCents: 750000, capacity: 20, sold: 20, seatsLeft: 0 },
    ],
  },
  {
    id: 'mock-evt-2',
    title: 'Abuja Jazz Night',
    city: 'Abuja',
    venue: 'Transcorp Hilton Gardens',
    startsAt: '2026-12-22T18:30:00.000Z',
    published: true,
    tiers: [
      { id: 'mock-t3', name: 'Standard', priceCents: 150000, capacity: 80, sold: 15, seatsLeft: 65 },
    ],
  },
];
