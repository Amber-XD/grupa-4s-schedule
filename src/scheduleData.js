export const SCHEDULE_META = {
  group: '4S',
  title: 'PLAN ZAJĘĆ — GRUPA 4S',
  semester: 'Semestr 1',
  academicYear: '2026/2027',
};

export const DAYS_SCHEDULE = [
  {
    key: 'monday',
    dayIndex: 1,
    plName: 'PONIEDZIAŁEK',
    ukName: 'Понеділок',
    shortUk: 'Пн',
    entries: [
      {
        type: 'class',
        startTime: '09:50',
        endTime: '11:20',
        subject: 'Gramatyka polska',
        room: 'Kraków (15)',
        instructor: 'JK',
      },
      {
        type: 'break',
        startTime: '11:20',
        endTime: '18:00',
        label: 'Wolne: 11:20–18:00',
      },
      {
        type: 'class',
        startTime: '18:00',
        endTime: '20:15',
        subject: 'DKF — wszystkie grupy',
        room: 'Gdańsk (16)',
        instructor: '—',
      },
    ],
  },
  {
    key: 'tuesday',
    dayIndex: 2,
    plName: 'WTOREK',
    ukName: 'Вівторок',
    shortUk: 'Вт',
    entries: [
      {
        type: 'class',
        startTime: '08:00',
        endTime: '09:30',
        subject: 'Wiedza o Polsce',
        room: 'Gdańsk (16)',
        instructor: 'EG',
      },
      {
        type: 'class',
        startTime: '09:50',
        endTime: '11:20',
        subject: 'Język naukowy (II)',
        room: 'Łódź (13)',
        instructor: 'IKA',
      },
      {
        type: 'class',
        startTime: '11:40',
        endTime: '13:10',
        subject: 'Gramatyka polska',
        room: 'Sala projektowa',
        instructor: 'JK',
      },
      {
        type: 'class',
        startTime: '13:30',
        endTime: '15:00',
        subject: 'Matematyka B inżynierska',
        room: 'Kraków (15)',
        instructor: 'AB',
      },
    ],
  },
  {
    key: 'wednesday',
    dayIndex: 3,
    plName: 'ŚRODA',
    ukName: 'Середа',
    shortUk: 'Ср',
    entries: [
      {
        type: 'class',
        startTime: '09:50',
        endTime: '11:20',
        subject: 'Kształcenie, słuchanie, czytanie',
        room: 'Gdańsk (16)',
        instructor: 'IKA',
      },
      {
        type: 'class',
        startTime: '11:40',
        endTime: '13:10',
        subject: 'Konwersacje',
        room: 'Łódź (13)',
        instructor: 'EG',
      },
      {
        type: 'class',
        startTime: '13:30',
        endTime: '15:00',
        subject: 'Informatyka B (II)',
        room: 'Sala komputerowa (16)',
        instructor: 'AN',
      },
    ],
  },
  {
    key: 'thursday',
    dayIndex: 4,
    plName: 'CZWARTEK',
    ukName: 'Четвер',
    shortUk: 'Чт',
    entries: [
      {
        type: 'class',
        startTime: '08:00',
        endTime: '09:30',
        subject: 'Gramatyka polska',
        room: 'Kraków (15)',
        instructor: 'JK',
      },
      {
        type: 'class',
        startTime: '09:50',
        endTime: '11:20',
        subject: 'Informatyka B (II)',
        room: 'Sala komputerowa (16)',
        instructor: 'AN',
      },
      {
        type: 'class',
        startTime: '11:40',
        endTime: '13:10',
        subject: 'Kształcenie, słuchanie, czytanie',
        room: 'Gdańsk (16)',
        instructor: 'IKA',
      },
      {
        type: 'break',
        startTime: '13:10',
        endTime: '17:00',
        label: 'Wolne: 13:10–17:00',
      },
      {
        type: 'class',
        startTime: '17:00',
        endTime: '18:30',
        subject: 'Fizyka B (II)',
        room: 'Gdańsk (16)',
        instructor: 'MD',
      },
    ],
  },
  {
    key: 'friday',
    dayIndex: 5,
    plName: 'PIĄTEK',
    ukName: 'П’ятниця',
    shortUk: 'Пт',
    entries: [
      {
        type: 'class',
        startTime: '08:00',
        endTime: '09:30',
        subject: 'Kształcenie, słuchanie, czytanie',
        room: 'Gdańsk (16)',
        instructor: 'IKA',
      },
      {
        type: 'break',
        startTime: '09:30',
        endTime: '11:40',
        label: 'Wolne: 09:30–11:40',
      },
      {
        type: 'class',
        startTime: '11:40',
        endTime: '13:10',
        subject: 'Fizyka B (II)',
        room: 'Gdańsk (16)',
        instructor: 'MD',
      },
      {
        type: 'break',
        startTime: '13:10',
        endTime: '14:45',
        label: 'Wolne: 13:10–14:45',
      },
      {
        type: 'class',
        startTime: '14:45',
        endTime: '16:15',
        subject: 'Matematyka B inżynierska',
        room: 'Łódź (13)',
        instructor: 'AB',
      },
    ],
  },
];

export const SUBJECTS = Array.from(
  new Set(
    DAYS_SCHEDULE.flatMap((day) =>
      day.entries.filter((entry) => entry.type === 'class').map((entry) => entry.subject)
    )
  )
);
