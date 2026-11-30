import { Student, Teacher, SchoolClass, Subject, Mark, SchoolSettings, ActivityLog } from '../types';

export const initialSettings: SchoolSettings = {
  schoolName: 'DADAYA HIGH SCHOOL',
  motto: 'DISCIPLINE • EXCELLENCE • FUTURE',
  currentTerm: 'Term 1',
  currentAcademicYear: '2025/2026',
  address: 'Dadaya Mission, P. Bag 650, Zvishavane, Zimbabwe',
  phone: '+263 51 2234 / 2235',
  email: 'admin@dadaya.ac.zw',
  firebaseConfigured: false,
  gradeBoundaries: [
    { grade: 'A', minMark: 80, maxMark: 100, remark: 'Distinction / Excellent effort', category: 'Excellent' },
    { grade: 'B', minMark: 70, maxMark: 79, remark: 'Very good performance. Keep it up', category: 'Good' },
    { grade: 'C', minMark: 60, maxMark: 69, remark: 'Credit pass. Good progress', category: 'Fair' },
    { grade: 'D', minMark: 50, maxMark: 59, remark: 'Pass. Room for improvement', category: 'Fair' },
    { grade: 'E', minMark: 40, maxMark: 49, remark: 'Marginal pass. More effort needed', category: 'Needs Improvement' },
    { grade: 'O', minMark: 30, maxMark: 39, remark: 'Ordinary pass. Remedial support advised', category: 'Needs Improvement' },
    { grade: 'F', minMark: 0, maxMark: 29, remark: 'Fail. Urgent academic intervention needed', category: 'Needs Improvement' },
  ],
};

export const initialClasses: SchoolClass[] = [
  // Form 1
  { id: 'form-1-red', name: 'Form 1 Red', formLevel: 'Form 1', stream: 'Red', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-1-green', name: 'Form 1 Green', formLevel: 'Form 1', stream: 'Green', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-1-yellow', name: 'Form 1 Yellow', formLevel: 'Form 1', stream: 'Yellow', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-1-blue', name: 'Form 1 Blue', formLevel: 'Form 1', stream: 'Blue', academicYear: '2025/2026', studentCount: 0, status: 'Active' },

  // Form 2
  { id: 'form-2-red', name: 'Form 2 Red', formLevel: 'Form 2', stream: 'Red', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-2-green', name: 'Form 2 Green', formLevel: 'Form 2', stream: 'Green', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-2-white', name: 'Form 2 White', formLevel: 'Form 2', stream: 'White', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-2-yellow', name: 'Form 2 Yellow', formLevel: 'Form 2', stream: 'Yellow', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-2-blue', name: 'Form 2 Blue', formLevel: 'Form 2', stream: 'Blue', academicYear: '2025/2026', studentCount: 0, status: 'Active' },

  // Form 3
  { id: 'form-3-sciences-1', name: 'Form 3 Sciences 1', formLevel: 'Form 3', stream: 'Sciences 1', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-3-sciences-2', name: 'Form 3 Sciences 2', formLevel: 'Form 3', stream: 'Sciences 2', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-3-commercials', name: 'Form 3 Commercials', formLevel: 'Form 3', stream: 'Commercials', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-3-arts-ict', name: 'Form 3 Arts/ICT', formLevel: 'Form 3', stream: 'Arts/ICT', academicYear: '2025/2026', studentCount: 0, status: 'Active' },

  // Form 4
  { id: 'form-4-sciences-1', name: 'Form 4 Sciences 1', formLevel: 'Form 4', stream: 'Sciences 1', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-4-sciences-2', name: 'Form 4 Sciences 2', formLevel: 'Form 4', stream: 'Sciences 2', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-4-commercials', name: 'Form 4 Commercials', formLevel: 'Form 4', stream: 'Commercials', academicYear: '2025/2026', studentCount: 0, status: 'Active' },
  { id: 'form-4-arts-ict', name: 'Form 4 Arts/ICT', formLevel: 'Form 4', stream: 'Arts/ICT', academicYear: '2025/2026', studentCount: 0, status: 'Active' },

  // A-Level (Preserved and Enhanced)
  {
    id: 'lower-six-sciences',
    name: 'Lower Six Sciences',
    formLevel: 'Lower 6',
    stream: 'Sciences',
    academicYear: '2025/2026',
    studentCount: 55,
    status: 'Active',
  },
  {
    id: 'lower-six-commercials',
    name: 'Lower Six Commercials',
    formLevel: 'Lower 6',
    stream: 'Commercials',
    academicYear: '2025/2026',
    studentCount: 19,
    status: 'Active',
  },
  {
    id: 'lower-six-arts',
    name: 'Lower Six Arts',
    formLevel: 'Lower 6',
    stream: 'Arts',
    academicYear: '2025/2026',
    studentCount: 17,
    status: 'Active',
  },
  {
    id: 'upper-six-sciences',
    name: 'Upper Six Sciences',
    formLevel: 'Upper 6',
    stream: 'Sciences',
    academicYear: '2025/2026',
    studentCount: 0,
    status: 'Active',
  },
  {
    id: 'upper-six-commercials',
    name: 'Upper Six Commercials',
    formLevel: 'Upper 6',
    stream: 'Commercials',
    academicYear: '2025/2026',
    studentCount: 0,
    status: 'Active',
  },
  {
    id: 'upper-six-arts',
    name: 'Upper Six Arts',
    formLevel: 'Upper 6',
    stream: 'Arts',
    academicYear: '2025/2026',
    studentCount: 0,
    status: 'Active',
  },
];

export const initialSubjects: Subject[] = [
  // General & O-Level / Core (Official ZIMSEC Syllabus Codes)
  { id: 'maths', code: '4004', name: 'Mathematics', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },
  { id: 'english', code: '4005', name: 'English Language', department: 'Languages & Humanities', passMark: 50, status: 'Active' },

  // A-Level Sciences: Pure Mathematics, Physics, Computer Science, Biology, Chemistry, Geography, Statistics
  { id: 'pure-maths', code: '6042', name: 'Pure Mathematics', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },
  { id: 'physics', code: '6032', name: 'Physics', department: 'Pure Sciences', passMark: 50, status: 'Active' },
  { id: 'ict', code: '6023', name: 'Computer Science', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },
  { id: 'biology', code: '6030', name: 'Biology', department: 'Biological Sciences', passMark: 50, status: 'Active' },
  { id: 'chemistry', code: '6031', name: 'Chemistry', department: 'Pure Sciences', passMark: 50, status: 'Active' },
  { id: 'geography', code: '6037', name: 'Geography', department: 'Environmental Studies', passMark: 50, status: 'Active' },
  { id: 'statistics', code: '6046', name: 'Statistics', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },

  // A-Level Arts: Literature in English, FRS (Family and Religious Studies), History, Shona
  { id: 'literature', code: '6039', name: 'Literature in English', department: 'Languages & Humanities', passMark: 50, status: 'Active' },
  { id: 'frs', code: '6074', name: 'Family and Religious Studies (FRS)', department: 'Languages & Humanities', passMark: 50, status: 'Active' },
  { id: 'history', code: '6006', name: 'History', department: 'Languages & Humanities', passMark: 50, status: 'Active' },
  { id: 'shona', code: '6054', name: 'Shona', department: 'Languages & Humanities', passMark: 50, status: 'Active' },

  // A-Level Commercials: Pure Mathematics, Business Studies, Computer Science, Principles of Accounting, Statistics, Geography
  { id: 'business', code: '6025', name: 'Business Studies', department: 'Commercials', passMark: 50, status: 'Active' },
  { id: 'accounts', code: '6001', name: 'Principles of Accounting', department: 'Commercials', passMark: 50, status: 'Active' },
];

export const initialTeachers: Teacher[] = [
  {
    id: 'tch-gunda',
    name: 'Gunda',
    surname: 'Nyasha',
    title: 'Mr. Gunda',
    email: 'gunda@gmail.com',
    password: 'gunda',
    ecNumber: 'EC-GUNDA-01',
    assignedClassIds: [
      'form-1-red',
      'form-1-green',
      'form-1-yellow',
      'form-1-blue',
      'form-2-red',
      'form-2-green',
      'form-2-white',
      'form-2-yellow',
      'form-2-blue',
      'form-3-sciences-1',
      'form-3-sciences-2',
      'form-3-commercials',
      'form-3-arts-ict',
      'form-4-sciences-1',
      'form-4-sciences-2',
      'form-4-commercials',
      'form-4-arts-ict',
      'lower-six-sciences',
      'lower-six-commercials',
      'lower-six-arts',
      'upper-six-sciences',
      'upper-six-commercials',
      'upper-six-arts',
    ],
    assignedSubjectIds: [
      'pure-maths',
      'physics',
      'computer-science',
      'biology',
      'chemistry',
      'geography',
      'statistics',
      'maths',
      'literature',
      'frs',
      'history',
      'shona',
      'english',
      'business',
      'accounts',
      'ict',
    ],
    status: 'Active',
    phone: '+263 77 100 2000',
  },
];

type RegisterRow = [numId: string, name: string, surname: string, password: string];

const buildClassStudents = (
  classId: string,
  className: string,
  rows: RegisterRow[]
): Student[] =>
  rows.map(([numId, name, surname, password]) => ({
    id: `DHS${numId}`,
    name,
    surname,
    classId,
    className,
    status: 'Active',
    email: `${name.toLowerCase()}.${surname.toLowerCase()}@student.dadaya.ac.zw`,
    password,
  }));

const lowerSixArtsRows: RegisterRow[] = [
  ['101', 'Tadiwanashe', 'Ngazimbi', 'tadiwanashe@101'],
  ['102', 'Ntokozo', 'Hove', 'ntokozo@102'],
  ['103', 'Saymore', 'Watungwa', 'saymore@103'],
  ['104', 'Navel', 'Shumba', 'navel@104'],
  ['105', 'Antoney', 'Mugandi', 'antoney@105'],
  ['106', 'Aliroy', 'Ngwenya', 'aliroy@106'],
  ['107', 'Thabisile', 'Bongoziro', 'thabisile@107'],
  ['108', 'Miriro', 'Chimuti', 'miriro@108'],
  ['109', 'Lisa', 'Gumbo', 'lisa@109'],
  ['110', 'Makanaka', 'Shoko', 'makanaka@110'],
  ['111', 'Tiffany', 'Chikogoro', 'tiffany@111'],
  ['112', 'Taonanyasha', 'Masiya', 'taonanyasha@112'],
  ['113', 'Petronella', 'Mufarachisi', 'petronella@113'],
  ['114', 'Immaculate', 'Dhliwayo', 'immaculate@114'],
  ['115', 'Petunia', 'Nhike', 'petunia@115'],
  ['116', 'Descartes', 'Mutamba', 'descartes@116'],
  ['117', 'Liberty', 'Chibaya', 'liberty@117'],
];

const lowerSixCommercialsRows: RegisterRow[] = [
  ['201', 'Wayne', 'Dambudzo', 'wayne@201'],
  ['202', 'Godfrey', 'Moyo', 'godfrey@202'],
  ['203', 'Ephraim', 'Mupetedzi', 'ephraim@203'],
  ['204', 'Anopa', 'Mutizwa', 'anopa@204'],
  ['205', 'Tanatswa', 'Chitoro', 'tanatswa@205'],
  ['206', 'Prince', 'Ngwenya', 'prince@206'],
  ['207', 'Aiden', 'Murahwa', 'aiden@207'],
  ['208', 'Tadiwanashe', 'Chokera', 'tadiwanashe@208'],
  ['209', 'Arnold', 'Mkhosi', 'arnold@209'],
  ['210', 'Karen', 'Mpofu', 'karen@210'],
  ['211', 'Hulda', 'Machipisa', 'hulda@211'],
  ['212', 'Trinity', 'Hove', 'trinity@212'],
  ['213', 'Anashe', 'Mugandi', 'anashe@213'],
  ['214', 'Gamuchirai', 'Manyasa', 'gamuchirai@214'],
  ['215', 'Simbiso', 'Gundidza', 'simbiso@215'],
  ['216', 'Angel', 'Dube', 'angel@216'],
  ['217', 'Loraine', 'Gwenhamo', 'loraine@217'],
  ['218', 'Nokutenda', 'Murwira', 'nokutenda@218'],
  ['219', 'Ashley', 'Chikove', 'ashley@219'],
];

const lowerSixSciencesRows: RegisterRow[] = [
  ['301', 'Nyasha', 'Munda', 'nyasha@301'],
  ['302', 'Russel', 'Mushipe', 'russel@302'],
  ['303', 'Anesimba', 'Makandise', 'anesimba@303'],
  ['304', 'Darryl', 'Mause', 'darryl@304'],
  ['305', 'Raphael', 'Mwaruta', 'raphael@305'],
  ['306', 'Nokutenda', 'Madongorere', 'nokutenda@306'],
  ['307', 'Justice', 'Chivodza', 'justice@307'],
  ['308', 'Kudzai', 'Changadzo', 'kudzai@308'],
  ['309', 'Tinashe', 'Nyirenda', 'tinashe@309'],
  ['310', 'Tafadzwa', 'Chebani', 'tafadzwa@310'],
  ['311', 'Anotipanyasha', 'Matsheza', 'anotipanyasha@311'],
  ['312', 'Troy', 'Mugadzi', 'troy@312'],
  ['313', 'Tinashe', 'Bobo', 'tinashe@313'],
  ['314', 'Jean', 'Gambiza', 'jean@314'],
  ['315', 'Kudakwashe', 'Manhibi', 'kudakwashe@315'],
  ['316', 'Munashe', 'Mushure', 'munashe@316'],
  ['317', 'Nyasha', 'Gumbo', 'nyasha@317'],
  ['318', 'Nigel', 'Sibanda', 'nigel@318'],
  ['319', 'Tonganai', 'Mseva', 'tonganai@319'],
  ['320', 'Ashley', 'Besterai', 'ashley@320'],
  ['321', 'Anesu', 'Mahaso', 'anesu@321'],
  ['322', 'Charles', 'Given', 'charles@322'],
  ['323', 'Anotida', 'Paswani', 'anotida@323'],
  ['324', 'Iscaac', 'Mangwiro', 'iscaac@324'],
  ['325', 'Jameson', 'Ncube', 'jameson@325'],
  ['326', 'Blessing', 'Zhou', 'blessing@326'],
  ['327', 'Bukisenzo', 'Tshuma', 'bukisenzo@327'],
  ['328', 'Bradley', 'Ndlovhu', 'bradley@328'],
  ['329', 'Stephen', 'Hove', 'stephen@329'],
  ['330', 'Alfred', 'Ndanga', 'alfred@330'],
  ['331', 'Tadiwanashe', 'Nhira', 'tadiwanashe@331'],
  ['332', 'Allan', 'Siziba', 'allan@332'],
  ['333', 'Delroy', 'Mukwani', 'delroy@333'],
  ['334', 'Audrina', 'Chikudo', 'audrina@334'],
  ['335', 'Enipher', 'Mutandavari', 'enipher@335'],
  ['336', 'Natasha', 'Katembo', 'natasha@336'],
  ['337', 'Akudzwe', 'Nyoni', 'akudzwe@337'],
  ['338', 'Hazel', 'Venge', 'hazel@338'],
  ['339', 'Praise', 'Sibanda', 'praise@339'],
  ['340', 'Bianca', 'Chinguwo', 'bianca@340'],
  ['341', 'Diana', 'Mapiravana', 'diana@341'],
  ['342', 'Trish', 'Mahachi', 'trish@342'],
  ['343', 'Chantelle', 'Chikwanda', 'chantelle@343'],
  ['344', 'Tadiwanashe', 'Goremusandu', 'tadiwanashe@344'],
  ['345', 'Tererayi', 'Mudavanhu', 'tererayi@345'],
  ['346', 'Loreta', 'Mabasa', 'loreta@346'],
  ['347', 'Anna', 'Mufari', 'anna@347'],
  ['348', 'Lucia', 'Chauke', 'lucia@348'],
  ['349', 'Caroline', 'Zireva', 'caroline@349'],
  ['350', 'Chidokwashe', 'Shumba', 'chidokwashe@350'],
  ['351', 'Shalom', 'Goya', 'shalom@351'],
  ['352', 'Alice', 'Musanhi', 'alice@352'],
  ['353', 'Zoe', 'Makaza', 'zoe@353'],
  ['354', 'Beauty', 'Gabaza', 'beauty@354'],
  ['355', 'Elizabeth', 'Dzivakwi', 'elizabeth@355'],
];

export const initialStudents: Student[] = [
  ...buildClassStudents('lower-six-arts', 'Lower Six Arts', lowerSixArtsRows),
  ...buildClassStudents('lower-six-commercials', 'Lower Six Commercials', lowerSixCommercialsRows),
  ...buildClassStudents('lower-six-sciences', 'Lower Six Sciences', lowerSixSciencesRows),
];

export const initialMarks: Mark[] = [];

export const initialActivityLogs: ActivityLog[] = [
  {
    id: 'act-1',
    user: 'Administrator',
    role: 'admin',
    action: 'Lower 6 Student Register imported',
    details: 'Loaded 88 Lower Six learners (Arts: 16, Commercials: 17, Sciences: 55) exclusively from official register.',
    timestamp: '24 Oct 2026, 08:00 AM',
  },
];
