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
    studentCount: 17,
    status: 'Active',
  },
  {
    id: 'lower-six-arts',
    name: 'Lower Six Arts',
    formLevel: 'Lower 6',
    stream: 'Arts',
    academicYear: '2025/2026',
    studentCount: 16,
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
  // General & O-Level / Core
  { id: 'maths', code: 'MTH101', name: 'Mathematics', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },
  { id: 'english', code: 'ENG101', name: 'English Language', department: 'Languages & Humanities', passMark: 50, status: 'Active' },

  // A-Level Sciences: Pure Mathematics, Physics, Computer Science, Biology, Chemistry, Geography, Statistics
  { id: 'pure-maths', code: 'PMTH601', name: 'Pure Mathematics', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },
  { id: 'physics', code: 'PHY601', name: 'Physics', department: 'Pure Sciences', passMark: 50, status: 'Active' },
  { id: 'ict', code: 'CSC601', name: 'Computer Science', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },
  { id: 'biology', code: 'BIO601', name: 'Biology', department: 'Biological Sciences', passMark: 50, status: 'Active' },
  { id: 'chemistry', code: 'CHM601', name: 'Chemistry', department: 'Pure Sciences', passMark: 50, status: 'Active' },
  { id: 'geography', code: 'GEO601', name: 'Geography', department: 'Environmental Studies', passMark: 50, status: 'Active' },
  { id: 'statistics', code: 'STA601', name: 'Statistics', department: 'Mathematics & Computing', passMark: 50, status: 'Active' },

  // A-Level Arts: Literature in English, FRS (Family and Religious Studies), History, Shona
  { id: 'literature', code: 'LIT601', name: 'Literature in English', department: 'Languages & Humanities', passMark: 50, status: 'Active' },
  { id: 'frs', code: 'FRS601', name: 'Family and Religious Studies (FRS)', department: 'Languages & Humanities', passMark: 50, status: 'Active' },
  { id: 'history', code: 'HIS601', name: 'History', department: 'Languages & Humanities', passMark: 50, status: 'Active' },
  { id: 'shona', code: 'SHN601', name: 'Shona', department: 'Languages & Humanities', passMark: 50, status: 'Active' },

  // A-Level Commercials: Pure Mathematics, Business Studies, Computer Science, Principles of Accounting, Statistics, Geography
  { id: 'business', code: 'BUS601', name: 'Business Studies', department: 'Commercials', passMark: 50, status: 'Active' },
  { id: 'accounts', code: 'ACC601', name: 'Principles of Accounting', department: 'Commercials', passMark: 50, status: 'Active' },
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
  ['5101', 'Tadiwanashe', 'Ngazimbi', 'tadiwanashe@101'],
  ['5102', 'Ntokozo', 'Hove', 'ntokozo@102'],
  ['5103', 'Saymore', 'Watungwa', 'saymore@103'],
  ['5104', 'Navel', 'Shumba', 'navel@104'],
  ['5105', 'Antoney', 'Mugandi', 'antoney@105'],
  ['5106', 'Aliroy', 'Ngwenya', 'aliroy@106'],
  ['5107', 'Thabisile', 'Bongoziro', 'thabisile@107'],
  ['5108', 'Miriro', 'Chimuti', 'miriro@108'],
  ['5109', 'Lisa', 'Gumbo', 'lisa@109'],
  ['5110', 'Makanaka', 'Shoko', 'makanaka@110'],
  ['5111', 'Tiffany', 'Chikogoro', 'tiffany@111'],
  ['5112', 'Taonanyasha', 'Masiya', 'taonanyasha@112'],
  ['5113', 'Petronella', 'Mufarachisi', 'petronella@113'],
  ['5114', 'Immaculate', 'Dhliwayo', 'immaculate@114'],
  ['5115', 'Petunia', 'Nhike', 'petunia@115'],
  ['5116', 'Descartes', 'Mutamba', 'descartes@116'],
];

const lowerSixCommercialsRows: RegisterRow[] = [
  ['5201', 'Wayne', 'Dambudzo', 'wayne@201'],
  ['5202', 'Godfrey', 'Moyo', 'godfrey@202'],
  ['5203', 'Ephraim', 'Mupetedzi', 'ephraim@203'],
  ['5204', 'Anopa', 'Mutizwa', 'anopa@204'],
  ['5205', 'Tanatswa', 'Chitoro', 'tanatswa@205'],
  ['5206', 'Prince', 'Ngwenya', 'prince@206'],
  ['5207', 'Aiden', 'Murahwa', 'aiden@207'],
  ['5208', 'Tadiwanashe', 'Chokera', 'tadiwanashe@208'],
  ['5209', 'Arnold', 'Mkhosi', 'arnold@209'],
  ['5210', 'Karen', 'Mpofu', 'karen@210'],
  ['5211', 'Hulda', 'Machipisa', 'hulda@211'],
  ['5212', 'Trinity', 'Hove', 'trinity@212'],
  ['5213', 'Anashe', 'Mugandi', 'anashe@213'],
  ['5214', 'Gamuchirai', 'Manyasa', 'gamuchirai@214'],
  ['5215', 'Simbiso', 'Gundidza', 'simbiso@215'],
  ['5216', 'Angel', 'Dube', 'angel@216'],
  ['5217', 'Loraine', 'Gwenhamo', 'loraine@217'],
];

const lowerSixSciencesRows: RegisterRow[] = [
  ['5301', 'Nyasha', 'Munda', 'nyasha@301'],
  ['5302', 'Russel', 'Mushipe', 'russel@302'],
  ['5303', 'Anesimba', 'Makandise', 'anesimba@303'],
  ['5304', 'Darryl', 'Mause', 'darryl@304'],
  ['5305', 'Raphael', 'Mwaruta', 'raphael@305'],
  ['5306', 'Nokutenda', 'Madongorere', 'nokutenda@306'],
  ['5307', 'Justice', 'Chivodza', 'justice@307'],
  ['5308', 'Kudzai', 'Changadzo', 'kudzai@308'],
  ['5309', 'Tinashe', 'Nyirenda', 'tinashe@309'],
  ['5310', 'Tafadzwa', 'Chebani', 'tafadzwa@310'],
  ['5311', 'Anotipanyasha', 'Matsheza', 'anotipanyasha@311'],
  ['5312', 'Troy', 'Mugadzi', 'troy@312'],
  ['5313', 'Tinashe', 'Bobo', 'tinashe@313'],
  ['5314', 'Jean', 'Gambiza', 'jean@314'],
  ['5315', 'Kudakwashe', 'Manhibi', 'kudakwashe@315'],
  ['5316', 'Munashe', 'Mushure', 'munashe@316'],
  ['5317', 'Nyasha', 'Gumbo', 'nyasha@317'],
  ['5318', 'Nigel', 'Sibanda', 'nigel@318'],
  ['5319', 'Tonganai', 'Mseva', 'tonganai@319'],
  ['5320', 'Ashley', 'Besterai', 'ashley@320'],
  ['5321', 'Anesu', 'Mahaso', 'anesu@321'],
  ['5322', 'Charles', 'Given', 'charles@322'],
  ['5323', 'Anotida', 'Paswani', 'anotida@323'],
  ['5324', 'Iscaac', 'Mangwiro', 'iscaac@324'],
  ['5325', 'Jameson', 'Ncube', 'jameson@325'],
  ['5326', 'Blessing', 'Zhou', 'blessing@326'],
  ['5327', 'Bukisenzo', 'Tshuma', 'bukisenzo@327'],
  ['5328', 'Bradley', 'Ndlovhu', 'bradley@328'],
  ['5329', 'Stephen', 'Hove', 'stephen@329'],
  ['5330', 'Alfred', 'Ndanga', 'alfred@330'],
  ['5331', 'Tadiwanashe', 'Nhira', 'tadiwanashe@331'],
  ['5332', 'Allan', 'Siziba', 'allan@332'],
  ['5333', 'Delroy', 'Mukwani', 'delroy@333'],
  ['5334', 'Audrina', 'Chikudo', 'audrina@334'],
  ['5335', 'Enipher', 'Mutandavari', 'enipher@335'],
  ['5336', 'Natasha', 'Katembo', 'natasha@336'],
  ['5337', 'Akudzwe', 'Nyoni', 'akudzwe@337'],
  ['5338', 'Hazel', 'Venge', 'hazel@338'],
  ['5339', 'Praise', 'Sibanda', 'praise@339'],
  ['5340', 'Bianca', 'Chinguwo', 'bianca@340'],
  ['5341', 'Diana', 'Mapiravana', 'diana@341'],
  ['5342', 'Trish', 'Mahachi', 'trish@342'],
  ['5343', 'Chantelle', 'Chikwanda', 'chantelle@343'],
  ['5344', 'Tadiwanashe', 'Goremusandu', 'tadiwanashe@344'],
  ['5345', 'Tererayi', 'Mudavanhu', 'tererayi@345'],
  ['5346', 'Loreta', 'Mabasa', 'loreta@346'],
  ['5347', 'Anna', 'Mufari', 'anna@347'],
  ['5348', 'Lucia', 'Chauke', 'lucia@348'],
  ['5349', 'Caroline', 'Zireva', 'caroline@349'],
  ['5350', 'Chidokwashe', 'Shumba', 'chidokwashe@350'],
  ['5351', 'Shalom', 'Goya', 'shalom@351'],
  ['5352', 'Alice', 'Musanhi', 'alice@352'],
  ['5353', 'Zoe', 'Makaza', 'zoe@353'],
  ['5354', 'Beauty', 'Gabaza', 'beauty@354'],
  ['5355', 'Elizabeth', 'Dzivakwi', 'elizabeth@355'],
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
