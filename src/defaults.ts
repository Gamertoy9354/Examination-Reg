import type { Config, Sport } from './domain.js'
export const artwork = [
  'Cricket',
  'Volleyball',
  'Kabaddi',
  'Tug of War',
  'Kho-Kho',
  'Chess',
  'Carrom',
  'Badminton',
  'Table Tennis',
  '100 Meter Race',
  '400 Meter Relay Race',
  'Shot Put',
  'Discus Throw',
  'Trophy',
  'Football',
  'Basketball',
]
export function makeSport(id: string, art = 13, n = 1, r = 0): Sport {
  return {
    id,
    art,
    name: art === 13 ? '' : artwork[art],
    category: art < 5 ? 'Outdoor' : art < 9 ? 'Indoor' : art < 13 ? 'Athletics' : 'Outdoor',
    min: n,
    max: n,
    rmin: r,
    rmax: r,
    open: true,
    hidden: false,
    divisions: art === 4 ? 'Girls' : 'Boys, Girls',
    unique: true,
    separate: false,
    teamName: n > 1,
    limit: 0,
    notes:
      art < 5 ? 'Submit a printed copy in the prescribed format to Mr. Sapan Joshi at D-001.' : '',
    fields: [
      {
        id: 'phone',
        label: n === 1 ? 'Phone number' : 'Captain phone',
        kind: 'tel',
        required: true,
        scope: 'entry',
        options: '',
      },
      {
        id: 'email',
        label: n === 1 ? 'Email address' : 'Captain email',
        kind: 'email',
        required: true,
        scope: 'entry',
        options: '',
      },
      {
        id: 'branch',
        label: 'Department',
        kind: 'text',
        required: true,
        scope: 'member',
        options: '',
      },
      {
        id: 'year',
        label: 'Year',
        kind: 'choice',
        required: true,
        scope: 'member',
        options: '1st, 2nd, 3rd, 4th, 5th, Other',
      },
    ],
    rules: [],
  }
}
export const defaults: Config = {
  college: 'RNGPIT, Bardoli',
  event: 'RNGPIT Sports Carnival 2k27',
  title: 'RNGPIT Sports Carnival 2027',
  dates: '',
  deadline: '',
  open: true,
  maxSports: 0,
  instructions:
    'For team events, only the captain submits the roster. Individual participants can register themselves. Check enrollment numbers carefully before submitting. No name changes after submission.',
  sports: [[11, 4], [6, 6], [7, 5], [10, 0], [9, 3], [1], [1], [1], [1], [1], [4], [1], [1]].map(
    ([n, r], i) => makeSport('sport-' + i, i, n, r),
  ),
}
