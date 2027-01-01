import { usesTeamSheet, type Config, type Field, type Sport } from './domain.js'

export const departments = [
  'Mechanical Engineering',
  'Electrical Engineering',
  'Civil Engineering',
  'Chemical Engineering',
  'Computer Science and Engineering',
  'Information Technology',
  'Production Technology',
  'Software Development',
  'Animation and VFX',
  'Solar and Renewable Engineering',
  'Building and Construction Technology',
  'M.Sc. IT',
  'IMBA/MBA',
  'Pharmacy',
  'Industrial Chemistry',
  'Wealth Management',
]

export function setTeamSheet(s: Sport, teamSheet: Sport['teamSheet']): Sport {
  const sport = { ...s, teamSheet, fields: [...s.fields] }
  if (usesTeamSheet(sport)) {
    const phone = sport.fields.find((f) => f.id === 'phone')
    if (
      !phone ||
      (phone.scope === 'entry' && !s.rules.some((r) => r.condition?.field === 'phone'))
    ) {
      sport.fields = sport.fields.filter((f) => f !== phone)
      sport.fields.push({
        id: 'phone',
        label: 'Mobile number',
        kind: 'tel',
        scope: 'member',
        required: true,
        options: '',
      })
    }
  }
  if (teamSheet === 'cricket' && !sport.fields.some((f) => f.id === 'cricheroes')) {
    sport.fields.push({
      id: 'cricheroes',
      label: 'CricHeroes ID',
      kind: 'text',
      scope: 'member',
      required: false,
      options: '',
    })
  }
  if (
    s.teamSheet === 'cricket' &&
    teamSheet !== 'cricket' &&
    !s.rules.some((r) => r.field === 'cricheroes' || r.condition?.field === 'cricheroes')
  ) {
    sport.fields = sport.fields.filter((f) => f.id !== 'cricheroes')
  }
  return sport
}

export function shirtField(): Field {
  return {
    id: 'shirt',
    label: 'T-shirt size',
    kind: 'choice',
    scope: 'member',
    required: true,
    options: 'S, M, L, XL, XXL, Other',
  }
}

export function academicFields(): Field[] {
  const dropdown = (id: string, label: string, options: string): Field => ({
    id,
    label,
    kind: 'choice',
    scope: 'member',
    required: true,
    options,
  })
  return [
    dropdown('branch', 'Department', departments.join(', ')),
    dropdown('class', 'Class', '23, 24, 25, 26'),
    dropdown('section', 'Division', 'A, B, C, NA'),
  ]
}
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
  return setTeamSheet(
    {
      teamSheet: 'standard',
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
        art < 5
          ? 'Submit a printed copy in the prescribed format to Mr. Sapan Joshi at D-001.'
          : '',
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
        ...academicFields(),
        shirtField(),
      ],
      rules: [],
    },
    art === 0 ? 'cricket' : art < 5 ? 'outdoor' : 'standard',
  )
}
export const defaults: Config = {
  college: 'RNGPIT, Bardoli',
  event: 'RNGPIT Sports Carnival 2k27',
  title: 'RNGPIT Sports Carnival 2027',
  dates: '',
  deadline: '',
  open: true,
  maxSports: 0,
  committee: [
    { name: 'Prof. S. H. Joshi', role: 'Ex-Officio, Outdoor Sports' },
    { name: 'Prof. G. P. Barot', role: 'Ex-Officio, Indoor Sports' },
    { name: 'Dr. M. H. Mangrola', role: 'Ex-Officio, Athletics' },
    { name: 'Dr. M. B. Desai', role: 'Ex-Officio, Girls Sports' },
    { name: 'Dr. K. B. Rathod', role: 'Vice-President, Gym Khana' },
    { name: 'Dr. L. B. Chaudhari', role: 'President, Gym Khana & Director, RNGPIT' },
  ],
  instructions:
    'For team events, only the captain submits the roster. Individual participants can register themselves. Check enrollment numbers carefully before submitting. No name changes after submission.',
  sports: [[11, 4], [6, 6], [7, 5], [10, 0], [9, 3], [1], [1], [1], [1], [1], [4], [1], [1]].map(
    ([n, r], i) => makeSport('sport-' + i, i, n, r),
  ),
}
