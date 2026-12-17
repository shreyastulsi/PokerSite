// Blinds are in cents. Keep the same finishes everywhere a game appears.
export function finishFor(bigBlind: number) {
  return bigBlind >= 1000 ? 'summit' : bigBlind >= 100 ? 'sapphire' : 'walnut';
}

const rearPairs = [
  ['ivory', 'navy'],
  ['pine', 'ruby'],
  ['ivory', 'cream'],
  ['amber', 'navy'],
] as const;
const profiles = ['charcoal', 'copper', 'hunter', 'sky'] as const;

// Lobby data describes occupancy, not seat identities. These anonymous poses
// fill back to front, retaining their positions across directory refreshes.
export function seating(id: string, seats: number, occupied: number) {
  let hash = 0;
  for (const ch of id) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
  const pair = rearPairs[hash % rearPairs.length];
  const side = (hash >>> 4) % profiles.length;
  const guests = [
    ...(seats === 2
      ? []
      : ([
          { row: 'far', x: seats === 9 ? 0.275 : 0.356, guest: pair[0] },
          { row: 'far', x: seats === 9 ? 0.725 : 0.644, guest: pair[1] },
        ] as const)),
    { row: 'side', x: 0.142, guest: profiles[side] },
    { row: 'side', x: 0.858, guest: profiles[(side + 1) % profiles.length] },
    ...(seats === 9 ? ([{ row: 'far', x: 0.5, guest: pair[1] === 'cream' ? 'amber' : 'cream' }] as const) : []),
    ...(seats === 2 ? [] : seats === 9 ? [0.235, 0.765, 0.41, 0.59] : [0.356, 0.644]).map(
      (x, i) => ({ row: 'near', x, guest: (i + (hash >>> 8)) % 2 ? 'pearl' : 'indigo' }) as const,
    ),
  ] as const;
  return guests.map(({ row, x, guest }, i) => ({
    row,
    x,
    mirror: row !== 'far' && x > 0.5,
    filled: i < occupied,
    art: i < occupied ? guest : row,
  }));
}
