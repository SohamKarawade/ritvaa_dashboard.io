import CITIES from './cities.json';
import type { rng } from './random';

const FIRST = ['Aanya', 'Ishita', 'Kavya', 'Meher', 'Ritika', 'Sanya', 'Tanvi', 'Anika', 'Pooja', 'Neha', 'Divya', 'Shreya', 'Riya', 'Nandini', 'Aditi', 'Simran', 'Bhavna', 'Kiran', 'Leela', 'Madhavi', 'Sneha', 'Varsha', 'Zoya', 'Farah', 'Gayatri',
  'Rohan', 'Arjun', 'Vikram', 'Karan', 'Aman', 'Nikhil', 'Siddharth', 'Rahul', 'Manish', 'Deepak', 'Harsh', 'Yash', 'Tarun', 'Imran', 'Joseph', 'Lata', 'Usha', 'Rekha', 'Sunita', 'Vaishnavi', 'Charu', 'Jaya', 'Mitali', 'Payal', 'Hema'];
const LAST = ['Sharma', 'Verma', 'Iyer', 'Nair', 'Reddy', 'Patel', 'Shah', 'Mehta', 'Kapoor', 'Khanna', 'Bose', 'Ghosh', 'Das', 'Rao', 'Kulkarni', 'Joshi', 'Desai', 'Chawla', 'Malhotra', 'Bhatt', 'Pillai', 'Menon', 'Gupta', 'Agarwal', 'Singh', 'Gill',
  'Saxena', 'Mishra', 'Tiwari', 'Chauhan', 'Rathore', 'Shetty', 'Hegde', 'Naidu', 'Banerjee', 'Dutta', 'Sinha', 'Thakur', 'Pawar', 'Shinde'];

export interface Person { name: string; phone: string; email: string; city: string; state: string; pin: string }
export function person(r: ReturnType<typeof rng>, home?: [string, string]): Person {
  const f = r.pick(FIRST), l = r.pick(LAST);
  const c = home ? CITIES.find((x) => x[0] === home[0])! : r.weighted(CITIES, (x) => x[2] as number);
  return {
    name: `${f} ${l}`, phone: `+91 5${r.int(1000, 9999)} ${r.int(10000, 99999)}`, email: `${f}.${l}${r.int(1, 99)}@example.com`.toLowerCase(),
    city: c[0] as string, state: c[1] as string, pin: r.weighted(c[3] as string[], (p) => ((c[3] as string[]).indexOf(p) < 2 ? 3 : 1)),
  };
}
