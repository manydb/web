import { latest } from './latest'

// Where the page goes: the latest choice of the user wins. What takes a request first (a connection that opens) asks again when
// the answer is there, and goes nowhere if the user has chosen another place or gone to another page since (main.tsx tells it of every page).
const going = latest()
export const choose = going.start // the user picks a place
export const unlessChosen = going.now // the page does something by itself: any choice from now on ends it
