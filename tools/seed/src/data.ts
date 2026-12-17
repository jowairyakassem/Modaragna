/** Demo campus. Every name here is invented for the demo. */
export const PASSWORD = 'Modaragna-2026';

export const STAFF = [
  { key: 'it', email: 'it@modaragna.edu', fullName: 'Nour Hassan', fullNameAr: 'نور حسن', role: 'it_administrator' },
  { key: 'admin', email: 'admin@modaragna.edu', fullName: 'Mariam Fawzy', fullNameAr: 'مريم فوزي', role: 'administrator' },
  { key: 'facility', email: 'facility@modaragna.edu', fullName: 'Tarek Mansour', fullNameAr: 'طارق منصور', role: 'facility_manager' },
  { key: 'hana', email: 'hana.mostafa@modaragna.edu', fullName: 'Dr. Hana Mostafa', fullNameAr: 'د. هنا مصطفى', role: 'instructor' },
  { key: 'karim', email: 'karim.adel@modaragna.edu', fullName: 'Dr. Karim Adel', fullNameAr: 'د. كريم عادل', role: 'instructor' },
  { key: 'laila', email: 'laila.samir@modaragna.edu', fullName: 'Dr. Laila Samir', fullNameAr: 'د. ليلى سمير', role: 'instructor' },
  { key: 'omar', email: 'omar.fathy@modaragna.edu', fullName: 'Dr. Omar Fathy', fullNameAr: 'د. عمر فتحي', role: 'instructor' },
] as const;

const FIRST = [
  ['Ahmed', 'أحمد'], ['Salma', 'سلمى'], ['Youssef', 'يوسف'], ['Farida', 'فريدة'], ['Omar', 'عمر'], ['Nada', 'ندى'], ['Mostafa', 'مصطفى'],
  ['Habiba', 'حبيبة'], ['Ali', 'علي'], ['Malak', 'ملك'], ['Khaled', 'خالد'], ['Rana', 'رنا'], ['Hassan', 'حسن'], ['Jana', 'جنى'],
  ['Mahmoud', 'محمود'], ['Laila', 'ليلى'], ['Seif', 'سيف'], ['Menna', 'منة'], ['Ibrahim', 'إبراهيم'], ['Hana', 'هنا'],
] as const;
const LAST = [['Ali', 'علي'], ['Saad', 'سعد'], ['Gamal', 'جمال'], ['Nabil', 'نبيل'], ['Fouad', 'فؤاد'], ['Ezzat', 'عزت'], ['Ramzy', 'رمزي'], ['Kamel', 'كامل']] as const;

export const STUDENTS = Array.from({ length: 40 }, (_, i) => {
  const f = FIRST[i % FIRST.length]!;
  const l = LAST[(i * 3 + Math.floor(i / FIRST.length)) % LAST.length]!;
  return {
    key: `s${i}`,
    email: `${f[0].toLowerCase()}.${l[0].toLowerCase()}${i >= 20 ? i : ''}@modaragna.edu`,
    fullName: `${f[0]} ${l[0]}`,
    fullNameAr: `${f[1]} ${l[1]}`,
    role: 'student' as const,
    studentNumber: `2023${String(1001 + i)}`,
  };
});

export const BUILDINGS = [
  { code: 'ENG', name: 'Engineering Building', nameAr: 'مبنى الهندسة', latitude: 30.0262, longitude: 31.2105, planX: 120, planY: 150, planW: 300, planH: 150 },
  { code: 'LIB', name: 'Central Library', nameAr: 'المكتبة المركزية', latitude: 30.0271, longitude: 31.2122, planX: 520, planY: 110, planW: 190, planH: 190 },
  { code: 'SCI', name: 'Science Complex', nameAr: 'مجمع العلوم', latitude: 30.0249, longitude: 31.2098, planX: 120, planY: 420, planW: 220, planH: 250 },
  { code: 'STU', name: 'Student Center', nameAr: 'مركز الطلاب', latitude: 30.0252, longitude: 31.2125, planX: 450, planY: 420, planW: 280, planH: 170 },
  { code: 'ADM', name: 'Administration', nameAr: 'الإدارة', latitude: 30.0240, longitude: 31.2140, planX: 790, planY: 300, planW: 150, planH: 120 },
] as const;

type SpaceDef = { b: string; name: string; nameAr: string; kind: 'shared_area' | 'classroom' | 'laboratory'; areaType?: string; floor: number; capacity: number; camera?: 'occupancy' | 'attendance'; historyDays?: number };
export const SPACES: SpaceDef[] = [
  { b: 'ENG', name: 'Main Entrance', nameAr: 'المدخل الرئيسي', kind: 'shared_area', areaType: 'entrance', floor: 0, capacity: 80, camera: 'occupancy' },
  { b: 'ENG', name: 'Ground Corridor', nameAr: 'ممر الدور الأرضي', kind: 'shared_area', areaType: 'corridor', floor: 0, capacity: 60, camera: 'occupancy' },
  { b: 'ENG', name: 'Study Lounge', nameAr: 'استراحة المذاكرة', kind: 'shared_area', areaType: 'lounge', floor: 2, capacity: 70, camera: 'occupancy' },
  { b: 'LIB', name: 'Reading Hall', nameAr: 'قاعة القراءة', kind: 'shared_area', areaType: 'library', floor: 1, capacity: 220, camera: 'occupancy' },
  { b: 'LIB', name: 'Quiet Study Floor', nameAr: 'دور المذاكرة الهادئة', kind: 'shared_area', areaType: 'library', floor: 2, capacity: 120, camera: 'occupancy' },
  { b: 'LIB', name: 'Library Entrance', nameAr: 'مدخل المكتبة', kind: 'shared_area', areaType: 'entrance', floor: 0, capacity: 50, camera: 'occupancy' },
  { b: 'SCI', name: 'Atrium', nameAr: 'البهو', kind: 'shared_area', areaType: 'lounge', floor: 0, capacity: 90, camera: 'occupancy' },
  { b: 'SCI', name: 'Lab Corridor', nameAr: 'ممر المعامل', kind: 'shared_area', areaType: 'corridor', floor: 2, capacity: 60, camera: 'occupancy' },
  { b: 'STU', name: 'Cafeteria', nameAr: 'الكافتيريا', kind: 'shared_area', areaType: 'cafeteria', floor: 0, capacity: 260, camera: 'occupancy' },
  { b: 'STU', name: 'Food Court Terrace', nameAr: 'تراس المطاعم', kind: 'shared_area', areaType: 'cafeteria', floor: 1, capacity: 120, camera: 'occupancy', historyDays: 9 },
  { b: 'STU', name: 'Student Lounge', nameAr: 'استراحة الطلاب', kind: 'shared_area', areaType: 'lounge', floor: 1, capacity: 100, camera: 'occupancy' },
  { b: 'ADM', name: 'Registration Waiting Area', nameAr: 'انتظار التسجيل', kind: 'shared_area', areaType: 'waiting_area', floor: 0, capacity: 60, camera: 'occupancy', historyDays: 6 },
  { b: 'ADM', name: 'Lobby', nameAr: 'الردهة', kind: 'shared_area', areaType: 'entrance', floor: 0, capacity: 40, camera: 'occupancy' },
  { b: 'ENG', name: 'E101', nameAr: 'قاعة E101', kind: 'classroom', floor: 1, capacity: 60, camera: 'attendance' },
  { b: 'ENG', name: 'E102', nameAr: 'قاعة E102', kind: 'classroom', floor: 1, capacity: 40 },
  { b: 'ENG', name: 'Hall E201', nameAr: 'مدرج E201', kind: 'classroom', floor: 2, capacity: 120, camera: 'attendance' },
  { b: 'ENG', name: 'Networks Lab E301', nameAr: 'معمل الشبكات E301', kind: 'laboratory', floor: 3, capacity: 30, camera: 'attendance' },
  { b: 'SCI', name: 'S110', nameAr: 'قاعة S110', kind: 'classroom', floor: 1, capacity: 50 },
  { b: 'SCI', name: 'S120', nameAr: 'قاعة S120', kind: 'classroom', floor: 1, capacity: 80, camera: 'attendance' },
  { b: 'SCI', name: 'Computing Lab S210', nameAr: 'معمل الحاسب S210', kind: 'laboratory', floor: 2, capacity: 40 },
  { b: 'LIB', name: 'Seminar Room L301', nameAr: 'قاعة الندوات L301', kind: 'classroom', floor: 3, capacity: 30 },
];
/** The demo starts with this camera offline, so the alert and "unavailable" states can be seen. */
export const OFFLINE_AREA = 'Lab Corridor';

export const COURSES = [
  { sisId: 'SIS-CSE471-F26', code: 'CSE471', title: 'Machine Learning', titleAr: 'تعلم الآلة', instructor: 'hana', students: [0, 32], lecture: 'Federated learning and privacy' },
  { sisId: 'SIS-CSE352-F26', code: 'CSE352', title: 'Computer Networks', titleAr: 'شبكات الحاسب', instructor: 'karim', students: [6, 36], lecture: 'TCP congestion control' },
  { sisId: 'SIS-CSE331-F26', code: 'CSE331', title: 'Software Engineering', titleAr: 'هندسة البرمجيات', instructor: 'laila', students: [12, 40], lecture: 'Requirements and user stories' },
  { sisId: 'SIS-MTH201-F26', code: 'MTH201', title: 'Linear Algebra', titleAr: 'الجبر الخطي', instructor: 'omar', students: [0, 24], lecture: 'Eigenvalues and eigenvectors' },
] as const;

export const SESSIONS = [
  { course: 'CSE471', room: 'Hall E201', weekday: 'sun', start: '10:00', end: '11:30' },
  { course: 'CSE471', room: 'E102', weekday: 'tue', start: '10:00', end: '11:30' },
  { course: 'CSE352', room: 'E101', weekday: 'mon', start: '12:00', end: '13:30' },
  { course: 'CSE352', room: 'Networks Lab E301', weekday: 'wed', start: '09:00', end: '10:30' },
  { course: 'CSE331', room: 'S120', weekday: 'sun', start: '12:00', end: '13:30' },
  { course: 'CSE331', room: 'S110', weekday: 'wed', start: '12:00', end: '13:30' },
  { course: 'MTH201', room: 'S110', weekday: 'sat', start: '10:00', end: '11:30' },
  { course: 'MTH201', room: 'E102', weekday: 'thu', start: '10:00', end: '11:30' },
] as const;

/* ---------- smart campus (departments, room equipment, lab rules, teaching assistants) ---------- */
export const DEPARTMENTS = [
  { code: 'CSE', name: 'Computer Science and Engineering', nameAr: 'هندسة وعلوم الحاسب', buildings: ['ENG'], staff: ['hana', 'karim', 'laila'] },
  { code: 'BSC', name: 'Basic Sciences', nameAr: 'العلوم الأساسية', buildings: ['SCI'], staff: ['omar'] },
] as const;

export const EQUIPMENT: Record<string, string[]> = {
  E101: ['projector', 'whiteboard', 'wheelchair_access'],
  E102: ['projector', 'whiteboard'],
  'Hall E201': ['projector', 'smart_board', 'sound_system', 'video_conference', 'wheelchair_access'],
  'Networks Lab E301': ['computers', 'network_rack', 'projector', 'lab_benches'],
  S110: ['whiteboard', 'projector'],
  S120: ['projector', 'smart_board', 'sound_system', 'wheelchair_access'],
  'Computing Lab S210': ['computers', 'projector', 'printer_3d'],
  'Seminar Room L301': ['video_conference', 'smart_board'],
};

/** Teaching assistants. The first has been allowed to request rooms and labs; the second has not. */
export const TEACHING_ASSISTANTS = [
  { key: 'ta_cse', email: 'ta.yasmin@modaragna.edu', fullName: 'Yasmin Nabil', fullNameAr: 'ياسمين نبيل', dept: 'CSE', capabilities: ['rooms.request', 'labs.request'] },
  { key: 'ta_bsc', email: 'ta.sherif@modaragna.edu', fullName: 'Sherif Kamal', fullNameAr: 'شريف كمال', dept: 'BSC', capabilities: [] },
] as const;
