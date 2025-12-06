import React, { useState, useEffect, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInAnonymously, 
  signInWithCustomToken,
  onAuthStateChanged,
  updateProfile
} from 'firebase/auth';
import { 
  getFirestore, 
  collection, 
  doc, 
  setDoc, 
  addDoc, 
  deleteDoc, 
  onSnapshot,
  updateDoc,
  writeBatch
} from 'firebase/firestore';
import { 
  Calendar, 
  BookOpen, 
  Users, 
  Settings, 
  ChevronLeft, 
  ChevronRight, 
  Plus, 
  Clock,
  FileText,
  CheckSquare,
  X,
  Trash2,
  Briefcase,
  User,
  GraduationCap,
  Upload,
  GripVertical,
  CalendarDays,
  Ghost,
  Eye,
  Database,
  ArrowDownCircle,
  AlertCircle,
  CheckCircle,
  Undo2,
  StickyNote,
  BookOpenCheck,
  Layers,
  PenSquare,
  Library
} from 'lucide-react';

// --- Firebase Configuration & Initialization ---
const firebaseConfig = {
  apiKey: "AIzaSyDP9w2xaayd6XgoftvsUrdkvn0gBbCRr7s",
  authDomain: "ks3-planning.firebaseapp.com",
  projectId: "ks3-planning",
  storageBucket: "ks3-planning.firebasestorage.app",
  messagingSenderId: "639793549723",
  appId: "1:639793549723:web:597184ff1242cbac97913e",
  measurementId: "G-SLV5T8RFH5"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = typeof __app_id !== 'undefined' ? __app_id : 'default-app-id';

// --- Configuration & Constants ---

const SUBJECTS: Record<string, { bg: string, text: string, border: string }> = {
  'KS3': { bg: 'bg-yellow-100', text: 'text-yellow-800', border: 'border-yellow-200' },
  'Biology': { bg: 'bg-green-100', text: 'text-green-800', border: 'border-green-200' },
  'Chemistry': { bg: 'bg-orange-100', text: 'text-orange-800', border: 'border-orange-200' },
  'Physics': { bg: 'bg-blue-100', text: 'text-blue-800', border: 'border-blue-200' },
  '6th Form': { bg: 'bg-pink-100', text: 'text-pink-800', border: 'border-pink-200' }
};

const SUBJECT_KEYS = Object.keys(SUBJECTS);
const YEAR_GROUPS = ['7', '8', '9', '10', '11', '12', '13'];

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const PERIODS = [1, 2, 3, 4, 5, 6];

// --- Types & Interfaces ---

interface Teacher {
  id: string;
  name: string;
  email: string;
}

interface Term {
  id: number;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
}

interface TermSettings {
  terms: Term[]; // Array of 6 terms
  holidays: string[]; // Array of YYYY-MM-DD
}

interface Scheme {
  id: string;
  title: string;
  subject: string; 
  weeks: {
    weekNum: number;
    topic: string; // Used as "Lesson Title"
    mainTopic?: string; // Used as "Topic/Unit"
    objectives: string;
    resources: string;
  }[];
}

interface ClassEntity {
  id: string;
  name: string; // e.g. "10x/Ma1"
  subject: string;
  schemeId: string;
  yearGroup: string;
  overrides: Record<string, string>;
  customLessonOrder?: number[]; // Array of indices mapping scheme lessons to sequence. -1 = Placeholder
  placeholderReasons?: Record<string, string>; // Map sequence index (as string) to reason
}

interface Homework {
  id: string;
  classId: string;
  title: string;
  dueDate: string; // YYYY-MM-DD
  setDate: string; // YYYY-MM-DD - The date it was assigned
  setByUserId: string;
}

interface TimeSlot {
  id: string;
  userId: string; // This maps to Teacher ID
  week: 'A' | 'B';
  day: number; // 0=Mon, 4=Fri
  period: number; // 1-6
  type: 'class' | 'meeting' | 'duty';
  classId?: string;
  title?: string;
  room?: string;
  notes?: string;
}

interface ProjectedLesson {
  date: Date;
  period: number;
  teacherName: string;
  lessonTitle: string;
  mainTopic: string;
  room: string;
  weekType: 'A' | 'B';
  originalSchemeIndex: number; // Needed for tracking sort order
  sequenceIndex: number; // The index in the customLessonOrder array
  isPlaceholder: boolean;
  placeholderReason?: string;
}

// --- Helper Functions ---

const getWeekInfo = (date: Date, terms: Term[], holidays: string[]): { type: 'A' | 'B' | 'Holiday', termName: string } => {
  const dateStr = date.toISOString().split('T')[0];
  if (holidays.includes(dateStr)) return { type: 'Holiday', termName: 'Occasional Holiday' };

  const currentTerm = terms.find(t => {
    if (!t.startDate || !t.endDate) return false;
    const start = new Date(t.startDate);
    const end = new Date(t.endDate);
    end.setHours(23, 59, 59); 
    return date >= start && date <= end;
  });

  if (!currentTerm) {
    return { type: 'Holiday', termName: 'Break / Holiday' };
  }

  const sortedTerms = [...terms].sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
  
  let totalWeeksPrior = 0;

  for (const term of sortedTerms) {
    if (term.id === currentTerm.id) break; 
    if (!term.startDate || !term.endDate) continue;

    const tStart = new Date(term.startDate);
    const tEnd = new Date(term.endDate);
    
    const diffTime = Math.abs(tEnd.getTime() - tStart.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) + 1; 
    const weeksInTerm = Math.round(diffDays / 7);
    
    totalWeeksPrior += Math.max(1, weeksInTerm);
  }

  const termStart = new Date(currentTerm.startDate);
  const diffTimeCurrent = date.getTime() - termStart.getTime();
  const diffDaysCurrent = Math.floor(diffTimeCurrent / (1000 * 60 * 60 * 24));
  const currentWeekIndex = Math.floor(diffDaysCurrent / 7);

  const totalWeeksCount = totalWeeksPrior + currentWeekIndex;

  return {
    type: totalWeeksCount % 2 === 0 ? 'A' : 'B',
    termName: currentTerm.name
  };
};

const parseCSV = (text: string) => {
  return text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .map((line, index) => ({
      weekNum: index + 1,
      topic: line, 
      mainTopic: '',
      objectives: '',
      resources: ''
    }));
};

const generateClassSchedule = (
  classId: string, 
  classes: ClassEntity[], 
  slots: TimeSlot[], 
  schemes: Scheme[], 
  termSettings: TermSettings, 
  teachers: Teacher[]
): ProjectedLesson[] => {
  const cls = classes.find(c => c.id === classId);
  if (!cls) return [];

  const scheme = schemes.find(s => s.id === cls.schemeId);
  const schemeLessons = scheme?.weeks || [];
  
  const classSlots = slots.filter(s => s.classId === classId);
  if (classSlots.length === 0 || !termSettings.terms) return [];

  const schedule: ProjectedLesson[] = [];
  
  let currentSequenceIndex = 0;

  const sortedTerms = [...termSettings.terms].sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());

  for (const term of sortedTerms) {
    if (!term.startDate || !term.endDate) continue;
    
    let currentDate = new Date(term.startDate);
    const endDate = new Date(term.endDate);

    while (currentDate <= endDate) {
      const dayOfWeek = currentDate.getDay();
      if (dayOfWeek !== 0 && dayOfWeek !== 6) {
        
        const { type: weekType } = getWeekInfo(currentDate, sortedTerms, termSettings.holidays || []);
        
        if (weekType !== 'Holiday') {
          const dayIndex = dayOfWeek - 1; 
          const dailySlots = classSlots.filter(s => s.week === weekType && s.day === dayIndex).sort((a, b) => a.period - b.period);

          for (const slot of dailySlots) {
            let schemeIndex = currentSequenceIndex;
            let isPlaceholder = false;
            
            if (cls.customLessonOrder && cls.customLessonOrder.length > 0) {
               if (currentSequenceIndex < cls.customLessonOrder.length) {
                   schemeIndex = cls.customLessonOrder[currentSequenceIndex];
                   if (schemeIndex === -1) isPlaceholder = true;
               } else {
                   const maxUsed = Math.max(...cls.customLessonOrder.filter(x => x !== -1), -1);
                   schemeIndex = maxUsed + 1 + (currentSequenceIndex - cls.customLessonOrder.length);
               }
            }

            const lesson = schemeLessons[schemeIndex];
            const teacher = teachers.find(t => t.id === slot.userId);
            
            let lessonTitle = "No Scheme";
            let mainTopic = "";
            let placeholderReason = "";

            if (isPlaceholder) {
                placeholderReason = cls.placeholderReasons?.[currentSequenceIndex.toString()] || "Lesson Postponed";
                lessonTitle = placeholderReason;
                mainTopic = "Placeholder";
            } else if (lesson) {
                lessonTitle = lesson.topic;
                mainTopic = lesson.mainTopic || "";
            } else if (schemeIndex >= schemeLessons.length && schemeLessons.length > 0) {
                lessonTitle = "Revision / Free";
            }

            schedule.push({
              date: new Date(currentDate),
              period: slot.period,
              teacherName: teacher?.name || 'Unknown',
              lessonTitle: lessonTitle,
              mainTopic: mainTopic,
              room: slot.room || '',
              weekType: weekType as 'A' | 'B',
              originalSchemeIndex: schemeIndex,
              sequenceIndex: currentSequenceIndex,
              isPlaceholder,
              placeholderReason
            });

            currentSequenceIndex++;
          }
        }
      }
      currentDate.setDate(currentDate.getDate() + 1);
    }
  }

  return schedule;
};

// --- Components ---

const Sidebar = ({ view, setView, user }: { view: string, setView: (v: string) => void, user: any }) => (
  <div className="w-64 bg-slate-900 text-white flex flex-col h-screen fixed left-0 top-0 overflow-y-auto z-10">
    <div className="p-6 border-b border-slate-800">
      <h1 className="text-xl font-bold flex items-center gap-2">
        <BookOpen className="text-blue-400" />
        SciPlan Connect
      </h1>
      <p className="text-xs text-slate-400 mt-2">
        Welcome, {user?.displayName || 'Teacher'}
      </p>
    </div>
    
    <nav className="flex-1 p-4 space-y-2">
      <button 
        onClick={() => setView('timetable')}
        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${view === 'timetable' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-300'}`}
      >
        <Calendar size={20} />
        Timetable
      </button>
      <button 
        onClick={() => setView('classes')}
        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${view === 'classes' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-300'}`}
      >
        <Users size={20} />
        My Classes
      </button>
      <button 
        onClick={() => setView('settings')}
        className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg transition-colors ${view === 'settings' ? 'bg-blue-600 text-white' : 'hover:bg-slate-800 text-slate-300'}`}
      >
        <Settings size={20} />
        Settings
      </button>
    </nav>

    <div className="p-4 border-t border-slate-800 text-xs text-slate-500">
      App ID: {appId.slice(0, 8)}...
    </div>
  </div>
);

const TimetableView = ({ user, termSettings, classes, slots, schemes, teachers, homework, setModal, selectedTeacherId, setSelectedTeacherId }: any) => {
  const [currentDate, setCurrentDate] = useState(new Date());

  // Pre-calculate lesson mapping for the timetable view
  const lessonLookup = useMemo(() => {
    const lookup: Record<string, string> = {};
    if (!termSettings || !classes.length || !schemes.length || !slots.length) return lookup;

    classes.forEach((cls: ClassEntity) => {
        const schedule = generateClassSchedule(cls.id, classes, slots, schemes, termSettings, teachers);
        schedule.forEach(lesson => {
            const dateKey = lesson.date.toISOString().split('T')[0];
            const key = `${cls.id}-${dateKey}-${lesson.period}`;
            lookup[key] = lesson.lessonTitle;
        });
    });
    return lookup;
  }, [classes, slots, schemes, termSettings, teachers]);

  const allTeacherOptions = useMemo(() => {
      const options = teachers.map((t: Teacher) => ({ id: t.id, name: t.name, type: 'registered' }));
      const slotUserIds = new Set(slots.map((s: TimeSlot) => s.userId));
      slotUserIds.forEach((uid: string) => {
          if (!teachers.find((t: Teacher) => t.id === uid) && uid !== user?.uid) {
              options.push({ id: uid, name: `Unlisted (${uid.slice(0,4)}...)`, type: 'ghost' });
          }
      });
      // Add current user if not present
      if (!options.find((o: any) => o.id === user.uid)) {
          options.unshift({ id: user.uid, name: 'Me (Current Session)', type: 'current' });
      }
      return options;
  }, [teachers, slots, user]);

  const { type: currentWeekType, termName } = getWeekInfo(
    currentDate, 
    termSettings?.terms || [], 
    termSettings?.holidays || []
  );

  const handlePrev = () => {
    const newDate = new Date(currentDate);
    newDate.setDate(currentDate.getDate() - 7);
    setCurrentDate(newDate);
  };

  const handleNext = () => {
    const newDate = new Date(currentDate);
    newDate.setDate(currentDate.getDate() + 7);
    setCurrentDate(newDate);
  };

  const displayedSlots = slots.filter((s: TimeSlot) => s.userId === selectedTeacherId);

  const getSlot = (dayIdx: number, period: number) => {
    if (currentWeekType === 'Holiday') return null;
    return displayedSlots.find((s: TimeSlot) => s.day === dayIdx && s.period === period && s.week === currentWeekType);
  };

  const getMonday = (d: Date) => {
    const day = d.getDay(),
    diff = d.getDate() - day + (day === 0 ? -6 : 1);
    return new Date(d.setDate(diff));
  }
  const mondayDate = getMonday(new Date(currentDate));

  if (!user) return <div className="p-6">Loading user profile...</div>;

  return (
    <div className="p-6 h-full overflow-y-auto bg-slate-50">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-end mb-6 gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-800">Timetable</h2>
          <div className="flex flex-wrap items-center gap-2 text-slate-600 mt-1">
             {currentWeekType === 'Holiday' ? (
                <span className="px-2 py-0.5 rounded text-sm font-medium bg-slate-200 text-slate-600">Break / Holiday</span>
             ) : (
                <span className={`px-2 py-0.5 rounded text-sm font-medium ${currentWeekType === 'A' ? 'bg-emerald-100 text-emerald-800' : 'bg-purple-100 text-purple-800'}`}>
                  Week {currentWeekType}
                </span>
             )}
             <span className="font-medium text-slate-400">|</span>
             <span className="text-slate-700 font-medium">{termName}</span>
             <span className="hidden sm:inline">• Week of {mondayDate.toLocaleDateString()}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 bg-white p-2 rounded-lg border border-slate-200 shadow-sm">
                <div className="bg-blue-100 p-1.5 rounded text-blue-600"><Eye size={16} /></div>
                <div>
                    <div className="text-[10px] font-bold text-slate-400 uppercase leading-none">Editing As</div>
                    <select 
                        className="text-sm font-bold text-slate-700 bg-transparent outline-none cursor-pointer w-48"
                        value={selectedTeacherId}
                        onChange={(e) => setSelectedTeacherId(e.target.value)}
                    >
                        {allTeacherOptions.map((t: any) => (
                            <option key={t.id} value={t.id}>
                                {t.name}
                            </option>
                        ))}
                    </select>
                </div>
            </div>
            
            <div className="flex items-center bg-white rounded-lg shadow-sm border border-slate-200 p-1 self-end">
              <button onClick={handlePrev} className="p-2 hover:bg-slate-100 rounded-md"><ChevronLeft size={20}/></button>
              <button onClick={() => setCurrentDate(new Date())} className="px-4 text-sm font-medium">Today</button>
              <button onClick={handleNext} className="p-2 hover:bg-slate-100 rounded-md"><ChevronRight size={20}/></button>
            </div>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow border border-slate-200 overflow-hidden">
        <div className="grid grid-cols-6 border-b border-slate-200 bg-slate-50">
          <div className="p-4 font-semibold text-slate-400 text-center border-r">Per</div>
          {DAYS.map((day, idx) => (
             <div key={day} className={`p-4 font-semibold text-slate-700 text-center border-r last:border-r-0 ${new Date().getDay() === idx + 1 ? 'bg-blue-50 text-blue-700' : ''}`}>
               {day}
             </div>
          ))}
        </div>

        {PERIODS.map(period => (
          <div key={period} className="grid grid-cols-6 border-b border-slate-200 last:border-b-0 min-h-[120px]">
            <div className="p-4 flex items-center justify-center border-r border-slate-100 text-slate-400 font-mono text-xl">
              {period}
            </div>
            {DAYS.map((_, dayIdx) => {
              const slot = getSlot(dayIdx, period);
              const assignedClass = slot?.classId ? classes.find((c: ClassEntity) => c.id === slot.classId) : null;
              const cellDate = new Date(mondayDate);
              cellDate.setDate(mondayDate.getDate() + dayIdx);
              const dateStr = cellDate.toISOString().split('T')[0];
              const lessonTitle = slot?.classId ? lessonLookup[`${slot.classId}-${dateStr}-${period}`] : null;
              
              // Check for homework DUE
              const hwDue = homework.find((h: Homework) => h.classId === slot?.classId && h.dueDate === dateStr);
              // Check for homework SET
              const hwSet = homework.find((h: Homework) => h.classId === slot?.classId && h.setDate === dateStr);

              // Get Subject styles
              const subjStyle = assignedClass?.subject && SUBJECTS[assignedClass.subject] 
                                ? SUBJECTS[assignedClass.subject] 
                                : { bg: 'bg-slate-100', text: 'text-slate-800', border: 'border-slate-200' };

              if (currentWeekType === 'Holiday') {
                 return (
                   <div key={`${dayIdx}-${period}`} className="bg-slate-50/30 border-r border-slate-100 p-2 flex items-center justify-center">
                     <div className="w-1 h-1 bg-slate-200 rounded-full"></div>
                   </div>
                 );
              }

              return (
                <div 
                  key={`${dayIdx}-${period}`} 
                  className="border-r border-slate-100 last:border-r-0 relative group transition-all hover:bg-slate-50"
                  onClick={() => {
                      setModal({ type: slot ? 'edit_slot' : 'new_slot', data: { slot, dayIdx, period, week: currentWeekType, teacherId: selectedTeacherId, dateStr } })
                  }}
                >
                  {slot ? (
                    <div className={`h-full p-3 flex flex-col border-l-4 ${subjStyle.bg} ${subjStyle.border} ${subjStyle.text.replace('text', 'border')}`}>
                      <div className="flex justify-between items-start">
                        <span className={`font-bold text-sm ${subjStyle.text}`}>
                           {slot.type === 'class' ? assignedClass?.name || 'Unknown Class' : slot.title}
                        </span>
                        {slot.room && <span className="text-xs bg-white/50 px-1.5 rounded">{slot.room}</span>}
                      </div>
                      
                      {slot.type === 'class' && (
                        <div className="mt-2 flex-1 flex flex-col justify-center">
                           {lessonTitle && (
                               <div className="text-xs font-semibold bg-white/60 p-1 rounded line-clamp-2 leading-tight mb-1">
                                   {lessonTitle}
                               </div>
                           )}
                           <div className="flex flex-wrap gap-1">
                               {hwSet && (
                                   <div className="flex items-center gap-1 text-[9px] font-bold text-blue-700 bg-blue-100 p-1 rounded" title={`Homework Set: ${hwSet.title}`}>
                                       <PenSquare size={10} />
                                       <span className="truncate max-w-[50px]">HW Set</span>
                                   </div>
                               )}
                               {hwDue && (
                                   <div className="flex items-center gap-1 text-[9px] font-bold text-purple-700 bg-purple-100 p-1 rounded" title={`Homework Due: ${hwDue.title}`}>
                                       <BookOpenCheck size={10} />
                                       <span className="truncate max-w-[50px]">HW Due</span>
                                   </div>
                               )}
                           </div>
                           {slot.notes && (
                             <div className="text-[10px] bg-yellow-50 text-yellow-700 p-1 rounded border border-yellow-100 leading-tight mt-1">
                               {slot.notes}
                             </div>
                           )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="h-full w-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                       <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center cursor-pointer">
                         <Plus size={16} />
                       </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};

const ClassesView = ({ schemes, classes, onCreateScheme, onCreateClass, onUpdateScheme, onDeleteScheme, onUpdateClass, setModal }: any) => {
  // Group classes by Year Group
  const groupedClasses = useMemo(() => {
    const groups: Record<string, ClassEntity[]> = {};
    const sorted = [...classes].sort((a, b) => {
      const yearA = parseInt(a.yearGroup) || 99;
      const yearB = parseInt(b.yearGroup) || 99;
      if (yearA !== yearB) return yearA - yearB;
      if (a.subject !== b.subject) return a.subject.localeCompare(b.subject);
      return a.name.localeCompare(b.name);
    });

    sorted.forEach(cls => {
      const key = cls.yearGroup ? `Year ${cls.yearGroup}` : 'Ungrouped Classes';
      if (!groups[key]) groups[key] = [];
      groups[key].push(cls);
    });
    
    return groups;
  }, [classes]);

  return (
    <div className="p-6 h-full overflow-y-auto bg-slate-50">
      <div className="mb-6 flex justify-between items-center">
        <h2 className="text-2xl font-bold text-slate-800">My Classes</h2>
        <button 
          onClick={onCreateClass}
          className="bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 text-sm"
        >
          <Plus size={16} /> Create Class
        </button>
      </div>

      <div className="space-y-8">
        {Object.keys(groupedClasses).length === 0 && (
            <div className="py-12 text-center text-slate-400">
              No classes found. Create one to get started!
            </div>
        )}

        {Object.keys(groupedClasses).map((groupName) => (
          <div key={groupName}>
            <h3 className="text-lg font-bold text-slate-700 mb-4 flex items-center gap-2 border-b pb-2">
                <Layers size={20} className="text-blue-500" />
                {groupName}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {groupedClasses[groupName].map((cls: ClassEntity) => {
                const scheme = schemes.find((s: Scheme) => s.id === cls.schemeId);
                const style = cls.subject && SUBJECTS[cls.subject] ? SUBJECTS[cls.subject] : { bg: 'bg-white', text: 'text-slate-800', border: 'border-slate-200' };
                
                return (
                  <div key={cls.id} className={`p-5 rounded-xl shadow-sm border relative group ${style.bg} ${style.border}`}>
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <h3 className={`text-xl font-bold ${style.text}`}>{cls.name}</h3>
                        <p className={`text-sm opacity-75 ${style.text}`}>{cls.subject}</p>
                      </div>
                      <div className="h-8 w-8 rounded-full bg-white/50 flex items-center justify-center font-bold text-sm">
                        {cls.name.substring(0, 2)}
                      </div>
                    </div>
                    
                    <div className="mb-4 bg-white/50 p-3 rounded-lg border border-transparent">
                      <span className={`text-xs uppercase tracking-wider font-semibold ${style.text} opacity-60`}>Active Scheme</span>
                      <p className={`text-sm font-medium ${style.text} truncate`}>{scheme?.title || 'No Scheme Assigned'}</p>
                    </div>

                    <div className="flex gap-2">
                      <button 
                        onClick={() => setModal({ type: 'edit_class', data: { classEntity: cls } })}
                        className={`flex-1 py-2 text-sm border bg-white rounded flex items-center justify-center gap-2 hover:bg-slate-50 ${style.text} ${style.border}`}
                      >
                        <Settings size={14}/> Settings & Schedule
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const SettingsView = ({ termSettings, setTermSettings, handleSaveTerm, teachers, onAddTeacher, onDeleteTeacher, onConfirmGenerate, schemes, onCreateScheme, onUpdateScheme, onDeleteScheme }: any) => {
    const [subTab, setSubTab] = useState<'terms' | 'teachers' | 'schemes'>('terms');
    const [teacherInput, setTeacherInput] = useState("");

    // -- Scheme Manager State --
    const [editingScheme, setEditingScheme] = useState<Scheme | null>(null);
    const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

    const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>, schemeId: string) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async (e) => {
        const text = e.target?.result as string;
        const newWeeks = parseCSV(text);
        if (newWeeks.length > 0) {
            await onUpdateScheme(schemeId, { weeks: newWeeks });
            alert(`Successfully imported ${newWeeks.length} lessons.`);
        } else {
            alert("File appeared empty. Please check the CSV.");
        }
      };
      reader.readAsText(file);
    };

    const handleDragStart = (e: React.DragEvent, index: number) => {
      setDraggedIndex(index);
      e.dataTransfer.setData('text/plain', index.toString());
      e.dataTransfer.effectAllowed = 'move';
    };

    const handleDrop = async (e: React.DragEvent, dropIndex: number, scheme: Scheme) => {
      e.preventDefault();
      if (draggedIndex === null || draggedIndex === dropIndex) return;
      const newWeeks = [...scheme.weeks];
      const [movedItem] = newWeeks.splice(draggedIndex, 1);
      newWeeks.splice(dropIndex, 0, movedItem);
      const updatedWeeks = newWeeks.map((week, i) => ({ ...week, weekNum: i + 1 }));
      await onUpdateScheme(scheme.id, { weeks: updatedWeeks });
      setDraggedIndex(null);
    };

    return (
        <div className="p-8 max-w-4xl mx-auto h-full overflow-y-auto">
             <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl font-bold">Settings</h2>
                
                {/* Sub-Navigation */}
                <div className="flex bg-white p-1 rounded-lg border border-slate-200 shadow-sm">
                   <button onClick={() => setSubTab('terms')} className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${subTab === 'terms' ? 'bg-blue-100 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>
                      Term Dates
                   </button>
                   <button onClick={() => setSubTab('teachers')} className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${subTab === 'teachers' ? 'bg-blue-100 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>
                      Teachers
                   </button>
                   <button onClick={() => setSubTab('schemes')} className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${subTab === 'schemes' ? 'bg-blue-100 text-blue-700' : 'text-slate-500 hover:bg-slate-50'}`}>
                      Schemes of Work
                   </button>
                </div>
             </div>
             
             {/* --- Term Dates Sub-Tab --- */}
             {subTab === 'terms' && (
               <div className="bg-white p-6 rounded-xl shadow border border-slate-200 mb-6 animate-in fade-in slide-in-from-bottom-4">
                  <div className="flex justify-between items-center mb-4">
                      <h3 className="font-bold text-lg text-slate-800 flex items-center gap-2">
                         <Calendar size={20} className="text-blue-600"/> Term Dates
                      </h3>
                      <button 
                          onClick={onConfirmGenerate}
                          className="flex items-center gap-2 bg-purple-100 text-purple-700 px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-purple-200"
                      >
                          <Database size={14}/> Generate Test Data
                      </button>
                  </div>
                  <div className="space-y-4">
                    {termSettings?.terms?.map((term: Term, idx: number) => (
                      <div key={idx} className="bg-slate-50 p-3 rounded-lg border border-slate-200 grid grid-cols-12 gap-3 items-end">
                         <div className="col-span-12 md:col-span-3">
                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Name</label>
                            <input 
                              type="text" 
                              className="w-full text-sm font-medium border rounded px-2 py-1"
                              value={term.name}
                              onChange={(e) => {
                                 const newTerms = [...(termSettings.terms || [])];
                                 newTerms[idx] = { ...newTerms[idx], name: e.target.value };
                                 handleSaveTerm({ ...termSettings, terms: newTerms });
                              }}
                            />
                         </div>
                         <div className="col-span-6 md:col-span-4">
                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Start</label>
                            <input 
                              type="date"
                              className="w-full text-sm border rounded px-2 py-1"
                              value={term.startDate}
                              onChange={(e) => {
                                 const newTerms = [...(termSettings.terms || [])];
                                 newTerms[idx] = { ...newTerms[idx], startDate: e.target.value };
                                 handleSaveTerm({ ...termSettings, terms: newTerms });
                              }}
                            />
                         </div>
                         <div className="col-span-6 md:col-span-4">
                            <label className="text-xs font-semibold text-slate-400 uppercase tracking-wide">End</label>
                            <input 
                              type="date"
                              className="w-full text-sm border rounded px-2 py-1"
                              value={term.endDate || ''}
                              onChange={(e) => {
                                 const newTerms = [...(termSettings.terms || [])];
                                 newTerms[idx] = { ...newTerms[idx], endDate: e.target.value };
                                 handleSaveTerm({ ...termSettings, terms: newTerms });
                              }}
                            />
                         </div>
                      </div>
                    ))}
                  </div>
               </div>
             )}

             {/* --- Teachers Sub-Tab --- */}
             {subTab === 'teachers' && (
               <div className="bg-white p-6 rounded-xl shadow border border-slate-200 mb-6 animate-in fade-in slide-in-from-bottom-4">
                  <h3 className="font-bold text-lg text-slate-800 mb-4 flex items-center gap-2">
                     <User size={20} className="text-blue-600"/> Teachers
                  </h3>
                  <p className="text-sm text-slate-500 mb-4">
                    Manage the teaching staff. You can assign classes to these teachers in the Class Editor.
                  </p>
                  
                  <div className="flex gap-2 mb-6">
                      <input 
                          className="flex-1 border rounded-lg px-3 py-2 text-sm"
                          placeholder="Teacher Name (e.g. Mr. Smith)"
                          value={teacherInput}
                          onChange={(e) => setTeacherInput(e.target.value)}
                          onKeyDown={(e) => {
                              if (e.key === 'Enter' && teacherInput) {
                                  onAddTeacher({ name: teacherInput, email: '' });
                                  setTeacherInput("");
                              }
                          }}
                      />
                      <button 
                          onClick={() => {
                              if(teacherInput) {
                                  onAddTeacher({ name: teacherInput, email: '' });
                                  setTeacherInput("");
                              }
                          }}
                          className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700"
                      >
                          Add Teacher
                      </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                      {teachers.map((t: Teacher) => (
                          <div key={t.id} className="flex justify-between items-center p-3 bg-slate-50 rounded-lg border border-slate-100">
                              <div className="flex items-center gap-3">
                                  <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-600 font-bold text-xs">
                                      {t.name.charAt(0)}
                                  </div>
                                  <span className="text-sm font-medium text-slate-700">{t.name}</span>
                              </div>
                              <button onClick={() => onDeleteTeacher(t.id)} className="text-slate-400 hover:text-red-500">
                                  <Trash2 size={16} />
                              </button>
                          </div>
                      ))}
                  </div>
               </div>
             )}

             {/* --- Schemes Sub-Tab --- */}
             {subTab === 'schemes' && (
               <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4">
                 <div className="flex justify-between items-center">
                    <p className="text-slate-500">Define curricula here to assign to classes.</p>
                    <button onClick={onCreateScheme} className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 flex items-center gap-2">
                       <Plus size={16}/> New Scheme
                    </button>
                 </div>

                 {schemes.map((scheme: Scheme) => (
                   <div key={scheme.id} className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                     <div className="p-4 bg-slate-50 border-b border-slate-200 flex justify-between items-center">
                       <div>
                          <h3 className="font-bold text-slate-800">{scheme.title}</h3>
                          <p className="text-xs text-slate-500">{scheme.weeks?.length || 0} Lessons defined</p>
                       </div>
                       <div className="flex gap-2">
                         <button onClick={() => setEditingScheme(editingScheme?.id === scheme.id ? null : scheme)} className="text-slate-500 hover:text-blue-600 p-2"><Settings size={18} /></button>
                         <button onClick={() => onDeleteScheme(scheme.id)} className="text-slate-500 hover:text-red-600 p-2"><Trash2 size={18} /></button>
                       </div>
                     </div>
                     
                     {editingScheme?.id === scheme.id && (
                       <div className="p-4 bg-blue-50 border-b border-blue-100">
                          <div className="flex justify-between items-center mb-4">
                              <h4 className="font-semibold text-sm text-blue-800">Edit Scheme Content</h4>
                              <div className="relative">
                                  <input 
                                      type="file" 
                                      id={`csv-${scheme.id}`} 
                                      className="hidden" 
                                      accept=".csv,.txt"
                                      onChange={(e) => handleFileUpload(e, scheme.id)}
                                  />
                                  <label 
                                      htmlFor={`csv-${scheme.id}`}
                                      className="flex items-center gap-2 px-3 py-1.5 bg-white border border-blue-200 text-blue-600 rounded-lg text-xs font-medium cursor-pointer hover:bg-blue-50"
                                  >
                                      <Upload size={14} /> Import Lesson List (CSV)
                                  </label>
                              </div>
                          </div>
                          
                          <div className="space-y-3 max-h-64 overflow-y-auto pr-2">
                            {scheme.weeks?.map((week, idx) => (
                              <div 
                                  key={idx} 
                                  className={`flex gap-2 items-center p-2 rounded transition-colors ${draggedIndex === idx ? 'bg-blue-100 opacity-50' : 'hover:bg-blue-50'}`}
                                  draggable
                                  onDragStart={(e) => handleDragStart(e, idx)}
                                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                                  onDrop={(e) => handleDrop(e, idx, scheme)}
                              >
                                 <div className="cursor-move text-slate-400 hover:text-slate-600" title="Drag to reorder">
                                     <GripVertical size={16} />
                                 </div>
                                 <span className="w-8 pt-2 text-xs font-mono text-slate-500">#{week.weekNum}</span>
                                 <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-2">
                                      <input 
                                          type="text" 
                                          value={week.topic} 
                                          onChange={(e) => {
                                              const newWeeks = [...scheme.weeks];
                                              newWeeks[idx] = { ...newWeeks[idx], topic: e.target.value };
                                              onUpdateScheme(scheme.id, { weeks: newWeeks });
                                          }}
                                          className="border rounded px-2 py-1 text-sm font-medium" 
                                          placeholder="Lesson Title"
                                      />
                                      <input 
                                          type="text" 
                                          value={week.mainTopic || ''} 
                                          onChange={(e) => {
                                              const newWeeks = [...scheme.weeks];
                                              newWeeks[idx] = { ...newWeeks[idx], mainTopic: e.target.value };
                                              onUpdateScheme(scheme.id, { weeks: newWeeks });
                                          }}
                                          className="border rounded px-2 py-1 text-sm text-slate-600" 
                                          placeholder="Topic/Unit (Optional)"
                                      />
                                      <input 
                                          type="text" 
                                          value={week.objectives} 
                                          onChange={(e) => {
                                              const newWeeks = [...scheme.weeks];
                                              newWeeks[idx] = { ...newWeeks[idx], objectives: e.target.value };
                                              onUpdateScheme(scheme.id, { weeks: newWeeks });
                                          }}
                                          className="border rounded px-2 py-1 text-sm md:col-span-2" 
                                          placeholder="Objectives (Optional)"
                                      />
                                 </div>
                              </div>
                            ))}
                          </div>
                          
                          <div className="flex justify-between mt-3 pt-3 border-t border-blue-200">
                             <span className="text-xs text-blue-400 italic">Drag items to reorder</span>
                             <button 
                              onClick={() => {
                                const newWeekNum = (scheme.weeks?.length || 0) + 1;
                                onUpdateScheme(scheme.id, { weeks: [...(scheme.weeks || []), { weekNum: newWeekNum, topic: 'New Lesson', mainTopic: '', objectives: '', resources: '' }] });
                              }}
                              className="text-xs text-blue-600 font-medium hover:underline"
                            >
                              + Add Manual Entry
                            </button>
                          </div>
                       </div>
                     )}

                     <div className="p-4">
                       <div className="text-sm text-slate-600">
                          {scheme.weeks && scheme.weeks.length > 0 ? (
                            <ul className="list-disc pl-4 space-y-1">
                              {scheme.weeks.slice(0, 3).map((w, i) => (
                                <li key={i}>
                                    <span className="font-semibold">{w.topic}</span>
                                    {w.mainTopic && <span className="ml-2 px-1.5 py-0.5 bg-slate-100 text-slate-500 text-[10px] rounded uppercase tracking-wider">{w.mainTopic}</span>}
                                </li>
                              ))}
                              {scheme.weeks.length > 3 && <li className="list-none text-slate-400 italic text-xs pt-1">+ {scheme.weeks.length - 3} more</li>}
                            </ul>
                          ) : (
                            <span className="italic text-slate-400">No curriculum defined yet.</span>
                          )}
                       </div>
                     </div>
                   </div>
                 ))}
               </div>
             )}
        </div>
    );
};

const Modal = ({ isOpen, onClose, title, children }: any) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in duration-200 flex flex-col max-h-[90vh]">
        <div className="p-4 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
          <h3 className="font-bold text-slate-800">{title}</h3>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X size={20}/></button>
        </div>
        <div className="p-4 overflow-y-auto flex-1">
          {children}
        </div>
      </div>
    </div>
  );
};

// --- Main App Component ---

export default function App() {
  const [user, setUser] = useState<any>(null);
  const [view, setView] = useState('timetable');
  const [loading, setLoading] = useState(true);
  const [activeModal, setActiveModal] = useState<{ type: string, data: any } | null>(null);

  const [termSettings, setTermSettings] = useState<TermSettings | null>(null);
  const [classes, setClasses] = useState<ClassEntity[]>([]);
  const [schemes, setSchemes] = useState<Scheme[]>([]);
  const [slots, setSlots] = useState<TimeSlot[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [homework, setHomework] = useState<Homework[]>([]);

  // Drag and Drop State for Schedule Reordering
  const [draggedLessonIndex, setDraggedLessonIndex] = useState<number | null>(null);

  // Persistent User Selection State
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');

  useEffect(() => {
    const initAuth = async () => {
      try {
        if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
           await signInWithCustomToken(auth, __initial_auth_token);
        } else {
           await signInAnonymously(auth);
        }
      } catch (error) {
        console.error("Auth failed", error);
      }
    };
    initAuth();
    
    return onAuthStateChanged(auth, async (u) => {
      if (u) {
         if (!u.displayName) await updateProfile(u, { displayName: 'Teacher ' + u.uid.slice(0, 4) });
         setUser(u);
      }
      setLoading(false);
    });
  }, []);

  // --- Sticky Identity Logic ---
  useEffect(() => {
      const storedId = localStorage.getItem('eduplan_selected_teacher');
      if (storedId) {
          setSelectedTeacherId(storedId);
      } else if (user) {
          setSelectedTeacherId(user.uid);
      }
  }, [user]);

  useEffect(() => {
      if (selectedTeacherId) {
          localStorage.setItem('eduplan_selected_teacher', selectedTeacherId);
      }
  }, [selectedTeacherId]);

  useEffect(() => {
    if (!user) return;
    
    const settingsUnsub = onSnapshot(doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'term'), (doc) => {
       if (doc.exists()) {
         const data = doc.data();
         if (!data.terms || !Array.isArray(data.terms)) {
           setTermSettings({ ...data, terms: [], holidays: data.holidays || [] } as TermSettings);
         } else {
           setTermSettings(data as TermSettings);
         }
       } else {
         setTermSettings({
            terms: Array.from({length: 6}, (_, i) => ({ 
              id: i+1, 
              name: `Term ${i+1}`, 
              startDate: '', 
              endDate: '' 
            })),
            holidays: []
         });
       }
    }, (err) => console.log(err));

    const classesUnsub = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'classes'), (snap) => setClasses(snap.docs.map(d => ({ id: d.id, ...d.data() } as ClassEntity))));
    const schemesUnsub = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'schemes'), (snap) => setSchemes(snap.docs.map(d => ({ id: d.id, ...d.data() } as Scheme))));
    const slotsUnsub = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'slots'), (snap) => setSlots(snap.docs.map(d => ({ id: d.id, ...d.data() } as TimeSlot))));
    const teachersUnsub = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'teachers'), (snap) => setTeachers(snap.docs.map(d => ({ id: d.id, ...d.data() } as Teacher))));
    const homeworkUnsub = onSnapshot(collection(db, 'artifacts', appId, 'public', 'data', 'homework'), (snap) => setHomework(snap.docs.map(d => ({ id: d.id, ...d.data() } as Homework))));

    return () => {
      settingsUnsub();
      classesUnsub();
      schemesUnsub();
      slotsUnsub();
      teachersUnsub();
      homeworkUnsub();
    };
  }, [user]);

  const handleSaveTerm = async (data: TermSettings) => {
    await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'term'), data);
  };

  const handleAddSlot = async (type: 'class' | 'meeting', data: any) => {
    if (!user || !activeModal) return;
    const { dayIdx, period, week, teacherId } = activeModal.data;
    const targetUserId = teacherId || user.uid;

    const newSlot: any = { userId: targetUserId, day: dayIdx, period, week, type, ...data };
    
    const existing = slots.find(s => s.userId === targetUserId && s.day === dayIdx && s.period === period && s.week === week);
    if (existing) await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'slots', existing.id));

    await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'slots'), newSlot);
    setActiveModal(null);
  };

  const handleRemoveSlot = async (slotId: string) => {
    await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'slots', slotId));
    if (activeModal?.type === 'edit_slot') setActiveModal(null);
  };

  const handleCreateScheme = () => {
    setActiveModal({ type: 'create_scheme', data: {} });
  };

  const handleCreateClass = () => {
    setActiveModal({ type: 'create_class', data: {} });
  };

  const handleAddTeacher = async (teacher: Omit<Teacher, 'id'>) => {
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'teachers'), teacher);
  }

  const handleDeleteTeacher = async (id: string) => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'teachers', id));
  }

  const handleLessonDragStart = (e: React.DragEvent, index: number) => {
    setDraggedLessonIndex(index);
    e.dataTransfer.setData('text/plain', index.toString());
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleLessonDrop = async (e: React.DragEvent, dropIndex: number, classId: string) => {
    e.preventDefault();
    if (draggedLessonIndex === null || draggedLessonIndex === dropIndex) return;

    const cls = classes.find(c => c.id === classId);
    const scheme = schemes.find(s => s.id === cls?.schemeId);
    if (!cls || !scheme) return;

    // Initialize custom order if empty
    let currentOrder = cls.customLessonOrder ? [...cls.customLessonOrder] : Array.from({length: Math.max(scheme.weeks.length, 100)}, (_, i) => i);
    
    // Ensure sufficient length
    if (currentOrder.length < scheme.weeks.length + 20) {
        const extra = Array.from({length: (scheme.weeks.length + 20) - currentOrder.length}, (_, i) => currentOrder.length + i);
        currentOrder = [...currentOrder, ...extra];
    }

    // Perform the move
    const [movedItem] = currentOrder.splice(draggedLessonIndex, 1);
    currentOrder.splice(dropIndex, 0, movedItem);

    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', classId), {
        customLessonOrder: currentOrder
    });
    setDraggedLessonIndex(null);
  };

  // --- Insert Placeholder Function ---
  const handleInsertPlaceholder = async (classId: string, insertIndex: number, reason: string) => {
    const cls = classes.find(c => c.id === classId);
    const scheme = schemes.find(s => s.id === cls?.schemeId);
    if (!cls || !scheme) return;

    let currentOrder = cls.customLessonOrder ? [...cls.customLessonOrder] : Array.from({length: Math.max(scheme.weeks.length, 100)}, (_, i) => i);
    
    if (currentOrder.length < scheme.weeks.length + 20) {
        const extra = Array.from({length: (scheme.weeks.length + 20) - currentOrder.length}, (_, i) => currentOrder.length + i);
        currentOrder = [...currentOrder, ...extra];
    }

    currentOrder.splice(insertIndex, 0, -1);

    const newReasons = { ...(cls.placeholderReasons || {}) };
    const shiftedReasons: Record<string, string> = {};
    
    Object.keys(newReasons).forEach(key => {
        const idx = parseInt(key);
        if (idx >= insertIndex) {
            shiftedReasons[(idx + 1).toString()] = newReasons[key];
        } else {
            shiftedReasons[key] = newReasons[key];
        }
    });
    
    shiftedReasons[insertIndex.toString()] = reason;

    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', classId), {
        customLessonOrder: currentOrder,
        placeholderReasons: shiftedReasons
    });
    
    setActiveModal({ ...activeModal, type: 'edit_class' } as any); // Revert to class view
  };

  // --- Delete Placeholder Function ---
  const handleDeletePlaceholder = async (classId: string, removeIndex: number) => {
    const cls = classes.find(c => c.id === classId);
    if (!cls || !cls.customLessonOrder) return;

    const currentOrder = [...cls.customLessonOrder];
    currentOrder.splice(removeIndex, 1);

    const newReasons = { ...(cls.placeholderReasons || {}) };
    const shiftedReasons: Record<string, string> = {};

    Object.keys(newReasons).forEach(key => {
        const idx = parseInt(key);
        if (idx === removeIndex) return; // Skip deleted one
        
        if (idx > removeIndex) {
            shiftedReasons[(idx - 1).toString()] = newReasons[key];
        } else {
            shiftedReasons[key] = newReasons[key];
        }
    });

    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', classId), {
        customLessonOrder: currentOrder,
        placeholderReasons: shiftedReasons
    });
  };

  const handleUpdateSlotNote = async (slotId: string, note: string) => {
    await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'slots', slotId), {
        notes: note
    });
    const slot = slots.find(s => s.id === slotId);
    if (slot) {
        setActiveModal({ type: 'edit_slot', data: { ...activeModal?.data, slot: { ...slot, notes: note } } });
    } else {
        setActiveModal(null);
    }
  };

  const handleSetHomework = async (classId: string, title: string, dueDate: string, setDate: string, homeworkId?: string) => {
    if (homeworkId) {
      await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework', homeworkId), {
        title,
        dueDate
      });
    } else {
      await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'homework'), {
          classId,
          title,
          dueDate,
          setDate, // Ensure setDate is saved
          setByUserId: user.uid
      });
    }
    setActiveModal(null);
  };

  const handleDeleteHomework = async (homeworkId: string) => {
      await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'homework', homeworkId));
      // Return to the Lesson Details modal instead of closing everything
      // This allows user to verify the homework is gone
      if (activeModal?.data?.slot) {
          setActiveModal({ type: 'edit_slot', data: { ...activeModal.data } });
      } else {
          setActiveModal(null);
      }
  }

  const executeGenerateTestData = async () => {
      const batch = writeBatch(db);
      const termsRef = doc(db, 'artifacts', appId, 'public', 'data', 'settings', 'term');
      const now = new Date();
      const currentYear = now.getFullYear();
      batch.set(termsRef, {
          holidays: [],
          terms: [
              { id: 1, name: "Autumn 1", startDate: `${currentYear}-09-04`, endDate: `${currentYear}-10-20` },
              { id: 2, name: "Autumn 2", startDate: `${currentYear}-10-30`, endDate: `${currentYear}-12-15` },
              { id: 3, name: "Spring 1", startDate: `${currentYear+1}-01-04`, endDate: `${currentYear+1}-02-16` },
              { id: 4, name: "Spring 2", startDate: `${currentYear+1}-02-26`, endDate: `${currentYear+1}-03-28` },
              { id: 5, name: "Summer 1", startDate: `${currentYear+1}-04-15`, endDate: `${currentYear+1}-05-24` },
              { id: 6, name: "Summer 2", startDate: `${currentYear+1}-06-03`, endDate: `${currentYear+1}-07-19` },
          ]
      });
      const schemeRef = doc(collection(db, 'artifacts', appId, 'public', 'data', 'schemes'));
      batch.set(schemeRef, {
          title: "KS3 Science Beta",
          subject: "",
          weeks: [
              { weekNum: 1, topic: "Cells", objectives: "Know parts of a cell", resources: "" },
              { weekNum: 2, topic: "Tissues", objectives: "Understand hierarchy", resources: "" },
              { weekNum: 3, topic: "Organs", objectives: "Identify major organs", resources: "" },
              { weekNum: 4, topic: "Systems", objectives: "Digestive system", resources: "" }
          ]
      });
      const classRef = doc(collection(db, 'artifacts', appId, 'public', 'data', 'classes'));
      batch.set(classRef, {
          name: "9y/Sc2",
          subject: "KS3",
          yearGroup: "9",
          schemeId: schemeRef.id,
          overrides: {}
      });
      const teacherRef = doc(collection(db, 'artifacts', appId, 'public', 'data', 'teachers'));
      batch.set(teacherRef, {
          name: "Mr. Test Teacher",
          email: "test@school.com"
      });
      const slot1 = doc(collection(db, 'artifacts', appId, 'public', 'data', 'slots'));
      batch.set(slot1, {
          userId: user.uid, // Assign to YOU so you see it
          week: 'A',
          day: 0, // Mon
          period: 1,
          type: 'class',
          classId: classRef.id,
          room: 'S1'
      });
      const slot2 = doc(collection(db, 'artifacts', appId, 'public', 'data', 'slots'));
      batch.set(slot2, {
          userId: user.uid,
          week: 'A',
          day: 1, // Tue
          period: 3,
          type: 'class',
          classId: classRef.id,
          room: 'S1'
      });
      await batch.commit();
      setActiveModal({ type: 'test_data_success', data: {} });
  };

  if (loading) return <div className="h-screen flex items-center justify-center bg-slate-100 text-slate-400">Loading EduPlan...</div>;
  if (!user) return <div className="h-screen flex items-center justify-center bg-slate-100 text-slate-400">Initializing User...</div>;

  return (
    <div className="flex h-screen bg-slate-100 font-sans text-slate-900">
      <Sidebar view={view} setView={setView} user={user} />
      
      <main className="ml-64 flex-1 h-full overflow-hidden">
        {view === 'timetable' && (
          <TimetableView 
            user={user} 
            termSettings={termSettings} 
            classes={classes} 
            slots={slots}
            teachers={teachers} 
            schemes={schemes}
            homework={homework}
            setModal={setActiveModal} 
            selectedTeacherId={selectedTeacherId}
            setSelectedTeacherId={setSelectedTeacherId}
          />
        )}
        
        {view === 'classes' && (
          <ClassesView 
            schemes={schemes} 
            classes={classes} 
            onCreateScheme={handleCreateScheme}
            onCreateClass={handleCreateClass}
            onUpdateScheme={async (id: string, data: any) => await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'schemes', id), data)}
            onDeleteScheme={async (id: string) => await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'schemes', id))}
            onUpdateClass={async (id: string, data: any) => await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', id), data)}
            setModal={setActiveModal}
          />
        )}

        {view === 'settings' && (
            <SettingsView 
                termSettings={termSettings} 
                setTermSettings={setTermSettings} 
                handleSaveTerm={handleSaveTerm}
                teachers={teachers}
                onAddTeacher={handleAddTeacher}
                onDeleteTeacher={handleDeleteTeacher}
                onConfirmGenerate={() => setActiveModal({ type: 'confirm_test_data', data: {} })}
                schemes={schemes}
                onCreateScheme={handleCreateScheme}
                onUpdateScheme={async (id: string, data: any) => await updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'schemes', id), data)}
                onDeleteScheme={async (id: string) => await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'schemes', id))}
            />
        )}
      </main>

      {/* --- Modals --- */}

      <Modal 
        isOpen={activeModal?.type === 'test_data_success'} 
        onClose={() => setActiveModal(null)} 
        title="Success"
      >
        <div className="text-center py-6">
            <div className="mx-auto w-12 h-12 bg-green-100 text-green-600 rounded-full flex items-center justify-center mb-4">
                <CheckCircle size={24} />
            </div>
            <h3 className="text-lg font-bold text-slate-800 mb-2">Test Data Created!</h3>
            <p className="text-slate-500 mb-6">Default terms, classes, and schemes have been generated.</p>
            <button 
                onClick={() => setActiveModal(null)}
                className="bg-green-600 text-white px-6 py-2 rounded-lg font-medium hover:bg-green-700"
            >
                Awesome
            </button>
        </div>
      </Modal>

      <Modal 
        isOpen={activeModal?.type === 'confirm_test_data'} 
        onClose={() => setActiveModal(null)} 
        title="Confirm Data Generation"
      >
        <div className="p-2">
            <div className="bg-amber-50 text-amber-800 p-4 rounded-lg mb-4 text-sm">
                <strong>Warning:</strong> This will create new data visible to all users sharing this App ID. It creates Term Dates, a Scheme, a Class, and assigns Timetable slots to <strong>you</strong>.
            </div>
            <div className="flex gap-3">
                <button 
                    onClick={() => setActiveModal(null)}
                    className="flex-1 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-50"
                >
                    Cancel
                </button>
                <button 
                    onClick={() => executeGenerateTestData()}
                    className="flex-1 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 font-medium"
                >
                    Yes, Generate Data
                </button>
            </div>
        </div>
      </Modal>

      <Modal 
        isOpen={activeModal?.type === 'bump_reason_input'} 
        onClose={() => setActiveModal({...activeModal, type: 'edit_class'} as any)} 
        title="Bump Lesson Down"
      >
        <div className="p-2">
            <p className="text-sm text-slate-600 mb-4">
                This will insert a placeholder at this slot and shift all subsequent lessons down by one.
            </p>
            <form onSubmit={async (e) => {
                e.preventDefault();
                const reason = (e.target as HTMLFormElement)['reason'].value;
                await handleInsertPlaceholder(activeModal?.data?.classId, activeModal?.data?.index, reason);
                setActiveModal({...activeModal, type: 'edit_class', data: {...activeModal.data, tab: 'calendar'}} as any);
            }}>
                <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">Reason for bump</label>
                <input 
                    name="reason" 
                    className="w-full border rounded px-3 py-2 text-sm mb-4" 
                    placeholder="e.g. Teacher Sick, Snow Day, Bank Holiday" 
                    required 
                    autoFocus
                />
                <div className="flex gap-2">
                    <button type="button" onClick={() => setActiveModal({...activeModal, type: 'edit_class'} as any)} className="flex-1 py-2 border rounded">Cancel</button>
                    <button type="submit" className="flex-1 py-2 bg-blue-600 text-white rounded font-medium">Confirm Bump</button>
                </div>
            </form>
        </div>
      </Modal>

      <Modal 
        isOpen={activeModal?.type === 'new_slot'} 
        onClose={() => setActiveModal(null)} 
        title="Add to Timetable"
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-500 mb-4">
             Adding for <strong>Week {activeModal?.data?.week}</strong>, {DAYS[activeModal?.data?.dayIdx]} Period {activeModal?.data?.period}
          </p>
          <button 
             onClick={() => setActiveModal({ ...activeModal, type: 'add_class_details' })}
             className="w-full p-4 border border-slate-200 rounded-lg hover:bg-blue-50 hover:border-blue-200 flex items-center gap-3 transition-colors"
          >
             <div className="bg-blue-100 p-2 rounded text-blue-600"><Users size={20}/></div>
             <div className="text-left">
                <div className="font-bold text-slate-800">Add Class</div>
                <div className="text-xs text-slate-500">Assign a teaching group</div>
             </div>
          </button>
          <button 
             onClick={() => setActiveModal({ ...activeModal, type: 'add_meeting_details' })}
             className="w-full p-4 border border-slate-200 rounded-lg hover:bg-amber-50 hover:border-amber-200 flex items-center gap-3 transition-colors"
          >
             <div className="bg-amber-100 p-2 rounded text-amber-600"><Briefcase size={20}/></div>
             <div className="text-left">
                <div className="font-bold text-slate-800">Add Meeting / Duty</div>
                <div className="text-xs text-slate-500">Staff briefing, break duty, etc.</div>
             </div>
          </button>
        </div>
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'add_class_details'}
        onClose={() => setActiveModal(null)}
        title="Select Class"
      >
         <form onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.target as HTMLFormElement);
            handleAddSlot('class', { classId: formData.get('classId'), room: formData.get('room') });
         }}>
            <div className="space-y-4">
               <div>
                  <label className="block text-sm font-medium mb-1">Class</label>
                  <select name="classId" className="w-full border rounded p-2 bg-white" required>
                     {classes.map(c => <option key={c.id} value={c.id}>{c.name} ({c.subject})</option>)}
                  </select>
               </div>
               <div>
                  <label className="block text-sm font-medium mb-1">Room</label>
                  <input name="room" type="text" className="w-full border rounded p-2" placeholder="e.g. 3B" />
               </div>
               <button type="submit" className="w-full bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700">
                  Assign Class
               </button>
            </div>
         </form>
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'add_meeting_details'}
        onClose={() => setActiveModal(null)}
        title="Meeting Details"
      >
         <form onSubmit={(e) => {
            e.preventDefault();
            const formData = new FormData(e.target as HTMLFormElement);
            handleAddSlot('meeting', { title: formData.get('title'), room: formData.get('room'), notes: formData.get('notes') });
         }}>
            <div className="space-y-4">
               <div>
                  <label className="block text-sm font-medium mb-1">Title</label>
                  <input name="title" type="text" className="w-full border rounded p-2" placeholder="e.g. Staff Briefing" required />
               </div>
               <div>
                  <label className="block text-sm font-medium mb-1">Location</label>
                  <input name="room" type="text" className="w-full border rounded p-2" placeholder="e.g. Staff Room" />
               </div>
               <div>
                  <label className="block text-sm font-medium mb-1">Notes</label>
                  <textarea name="notes" className="w-full border rounded p-2" placeholder="Recurring every week..." />
               </div>
               <button type="submit" className="w-full bg-amber-600 text-white py-2 rounded-lg font-medium hover:bg-amber-700">
                  Save Meeting
               </button>
            </div>
         </form>
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'edit_slot'}
        onClose={() => setActiveModal(null)}
        title="Lesson Details"
      >
         {activeModal?.data?.slot && (() => {
           const existingHomework = homework.find((h: Homework) => h.classId === activeModal.data.slot.classId && h.setDate === activeModal.data.dateStr);
           
           return (
           <div className="space-y-4">
             <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 mb-4">
                <h4 className="font-bold text-lg text-slate-800">
                   {activeModal.data.slot.type === 'class' 
                     ? classes.find(c => c.id === activeModal.data.slot.classId)?.name 
                     : activeModal.data.slot.title}
                </h4>
                <p className="text-sm text-slate-500 flex gap-2 mt-1">
                   <Clock size={16}/> {DAYS[activeModal.data.slot.day]} P{activeModal.data.slot.period} (Wk {activeModal.data.slot.week})
                </p>
                 {homework.filter((h: Homework) => h.classId === activeModal.data.slot.classId && h.dueDate === activeModal.data.dateStr).map((h: Homework) => (
                    <div key={h.id} className="mt-2 text-xs font-bold text-purple-700 bg-purple-100 p-2 rounded border border-purple-200 flex items-center gap-2">
                        <BookOpenCheck size={14} />
                        <span>Homework Due: {h.title}</span>
                    </div>
                 ))}
             </div>

             {activeModal.data.slot.type === 'class' && (
                <>
                  <button 
                    onClick={() => setActiveModal({ type: 'view_class_schedule', data: { classId: activeModal.data.slot.classId } })}
                    className="w-full py-2 px-4 bg-white border border-slate-200 rounded hover:bg-slate-50 text-left flex items-center gap-2"
                  >
                     <CalendarDays size={16} className="text-purple-500" />
                     View Full Schedule
                  </button>
                  <button
                    onClick={() => setActiveModal({ type: 'edit_slot_note', data: { slotId: activeModal.data.slot.id, currentNote: activeModal.data.slot.notes || '' } })}
                    className="w-full py-2 px-4 bg-white border border-slate-200 rounded hover:bg-slate-50 text-left flex items-center gap-2 mt-2"
                  >
                    <StickyNote size={16} className="text-amber-500" />
                    Add/Edit Note
                  </button>
                   <div className="flex gap-2 mt-2">
                       <button
                        onClick={() => setActiveModal({ 
                            type: 'set_homework', 
                            data: { 
                                classId: activeModal.data.slot.classId, 
                                currentDate: activeModal.data.dateStr,
                                homeworkId: existingHomework?.id,
                                initialTitle: existingHomework?.title,
                                initialDueDate: existingHomework?.dueDate
                            } 
                        })}
                        className={`flex-1 py-2 px-4 border rounded text-left flex items-center gap-2 ${existingHomework ? 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100' : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'}`}
                      >
                        <BookOpenCheck size={16} className={existingHomework ? "text-amber-600" : "text-blue-600"} />
                        {existingHomework ? 'Edit HW' : 'Set HW'}
                      </button>
                      {existingHomework && (
                          <button 
                              onClick={() => handleDeleteHomework(existingHomework.id)}
                              className="px-3 border border-red-200 bg-red-50 text-red-600 rounded hover:bg-red-100"
                              title="Delete Homework"
                          >
                              <Trash2 size={16} />
                          </button>
                      )}
                   </div>
                </>
             )}
             
             {activeModal.data.slot.type !== 'class' && (
                <div className="border-t pt-4 mt-4">
                    <button 
                    onClick={() => handleRemoveSlot(activeModal.data.slot.id)}
                    className="w-full py-2 text-red-600 bg-red-50 hover:bg-red-100 rounded flex items-center justify-center gap-2 font-medium"
                    >
                    <Trash2 size={16} /> Clear Slot
                    </button>
                </div>
             )}
           </div>
         );
         })()}
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'edit_slot_note'}
        onClose={() => setActiveModal({ type: 'edit_slot', data: { ...activeModal?.data, slot: slots.find(s => s.id === activeModal?.data?.slotId) } } as any)}
        title="Add Note to Slot"
      >
        <form onSubmit={(e) => {
            e.preventDefault();
            const note = (e.target as HTMLFormElement)['note'].value;
            handleUpdateSlotNote(activeModal?.data?.slotId, note);
        }}>
            <textarea 
                name="note" 
                className="w-full border rounded p-2 h-32 text-sm" 
                placeholder="Enter note here..." 
                defaultValue={activeModal?.data?.currentNote}
                autoFocus
            />
            <div className="flex gap-2 mt-4">
                <button 
                    type="button" 
                    onClick={() => setActiveModal({ type: 'edit_slot', data: { ...activeModal?.data, slot: slots.find(s => s.id === activeModal?.data?.slotId) } } as any)}
                    className="flex-1 py-2 border rounded"
                >
                    Cancel
                </button>
                <button type="submit" className="flex-1 py-2 bg-blue-600 text-white rounded font-medium">
                    Save Note
                </button>
            </div>
        </form>
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'set_homework'}
        onClose={() => setActiveModal(null)}
        title={activeModal?.data?.homeworkId ? "Edit Homework" : "Set Homework"}
      >
        {activeModal?.data?.classId && (() => {
            const futureLessons = generateClassSchedule(activeModal.data.classId, classes, slots, schemes, termSettings || { terms: [], holidays: []}, teachers)
                .filter(l => l.date >= new Date(activeModal.data.currentDate));
            
            return (
                <form onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.target as HTMLFormElement);
                    handleSetHomework(activeModal.data.classId, fd.get('title') as string, fd.get('dueDate') as string, activeModal.data.currentDate, activeModal.data.homeworkId);
                }}>
                    <div className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium mb-1">Homework Title</label>
                            <input name="title" type="text" className="w-full border rounded p-2" placeholder="e.g. Research Project" defaultValue={activeModal.data.initialTitle} required autoFocus />
                        </div>
                        <div>
                            <label className="block text-sm font-medium mb-1">Due Date (Select Lesson)</label>
                            <select name="dueDate" className="w-full border rounded p-2 bg-white" defaultValue={activeModal.data.initialDueDate} required>
                                {futureLessons.map((l, i) => (
                                    <option key={i} value={l.date.toISOString().split('T')[0]}>
                                        {l.date.toLocaleDateString()} - {l.lessonTitle} (P{l.period})
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div className="flex gap-2 pt-2">
                            {activeModal.data.homeworkId && (
                                <button 
                                    type="button"
                                    onClick={() => handleDeleteHomework(activeModal.data.homeworkId)}
                                    className="flex-1 bg-red-50 text-red-600 py-2 rounded-lg font-medium hover:bg-red-100 border border-red-200"
                                >
                                    Delete
                                </button>
                            )}
                            <button type="submit" className="flex-[2] bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700">
                                {activeModal.data.homeworkId ? "Update Assignment" : "Assign Homework"}
                            </button>
                        </div>
                    </div>
                </form>
            );
        })()}
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'create_scheme'}
        onClose={() => setActiveModal(null)}
        title="Create New Scheme"
      >
        <form onSubmit={async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target as HTMLFormElement);
            const title = formData.get('title') as string;
            if (!title) return;
            
            await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'schemes'), {
              title,
              subject: '', // No longer selected
              weeks: []
            });
            setActiveModal(null);
        }}>
           <div className="space-y-4">
              <div>
                 <label className="block text-sm font-medium mb-1">Scheme Title</label>
                 <input name="title" type="text" className="w-full border rounded p-2" placeholder="e.g. Year 9 Chemistry" required autoFocus />
              </div>
              <button type="submit" className="w-full bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700">
                 Create Scheme
              </button>
           </div>
        </form>
      </Modal>

      <Modal
        isOpen={activeModal?.type === 'create_class'}
        onClose={() => setActiveModal(null)}
        title="Create New Class"
      >
        <form onSubmit={async (e) => {
            e.preventDefault();
            const formData = new FormData(e.target as HTMLFormElement);
            const name = formData.get('name') as string;
            const subject = formData.get('subject') as string; // From button
            const yearGroup = formData.get('yearGroup') as string;
            if (!name) return;

            await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'classes'), {
              name,
              subject: subject || 'KS3',
              yearGroup: yearGroup || '9',
              schemeId: '',
              overrides: {}
            });
            setActiveModal(null);
        }}>
           <div className="space-y-4">
              <div>
                 <label className="block text-sm font-medium mb-1">Class Name</label>
                 <input name="name" type="text" className="w-full border rounded p-2" placeholder="e.g. 10x/En1" required autoFocus />
              </div>
              
              <div>
                 <label className="block text-sm font-medium mb-1">Year Group</label>
                 <select name="yearGroup" className="w-full border rounded p-2 bg-white">
                    {YEAR_GROUPS.map(y => <option key={y} value={y}>Year {y}</option>)}
                 </select>
              </div>

              <div>
                 <label className="block text-sm font-medium mb-1">Subject</label>
                 <div className="flex gap-2 flex-wrap">
                    {SUBJECT_KEYS.map(subj => (
                        <label key={subj} className="cursor-pointer">
                            <input type="radio" name="subject" value={subj} className="peer sr-only" defaultChecked={subj === 'KS3'} />
                            <div className={`px-3 py-1 rounded text-xs font-bold border peer-checked:ring-2 peer-checked:ring-offset-1 ${SUBJECTS[subj].bg} ${SUBJECTS[subj].text} ${SUBJECTS[subj].border}`}>
                                {subj}
                            </div>
                        </label>
                    ))}
                 </div>
              </div>
              <button type="submit" className="w-full bg-blue-600 text-white py-2 rounded-lg font-medium hover:bg-blue-700">
                 Create Class
              </button>
           </div>
        </form>
      </Modal>

      {/* --- Edit Class & Schedule Modal --- */}
      <Modal
        isOpen={activeModal?.type === 'edit_class'}
        onClose={() => setActiveModal(null)}
        title="Class Settings & Schedule"
      >
        {activeModal?.data?.classEntity && (
            <div className="space-y-6">
                <div className="flex gap-2 border-b border-slate-200">
                    <button 
                        className={`pb-2 px-1 text-sm font-medium border-b-2 ${!activeModal.data.tab || activeModal.data.tab === 'settings' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'}`}
                        onClick={() => setActiveModal({...activeModal, data: {...activeModal.data, tab: 'settings'}})}
                    >
                        Settings & Timetable
                    </button>
                    <button 
                        className={`pb-2 px-1 text-sm font-medium border-b-2 ${activeModal.data.tab === 'calendar' ? 'border-blue-600 text-blue-600' : 'border-transparent text-slate-500'}`}
                        onClick={() => setActiveModal({...activeModal, data: {...activeModal.data, tab: 'calendar'}})}
                    >
                        Projected Schedule
                    </button>
                </div>

                {(!activeModal.data.tab || activeModal.data.tab === 'settings') && (
                    <>
                        <div className="space-y-3 p-4 bg-slate-50 rounded-lg border border-slate-200">
                            <h4 className="font-bold text-slate-800 text-sm uppercase tracking-wide">Class Details</h4>
                            <div className="grid grid-cols-1 gap-4">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-500 mb-1">Name</label>
                                    <input 
                                        className="w-full border rounded px-2 py-1 text-sm" 
                                        defaultValue={activeModal.data.classEntity.name}
                                        onBlur={(e) => updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', activeModal.data.classEntity.id), { name: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-500 mb-1">Year Group</label>
                                    <select 
                                        className="w-full border rounded px-2 py-1 text-sm bg-white"
                                        defaultValue={activeModal.data.classEntity.yearGroup}
                                        onChange={(e) => updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', activeModal.data.classEntity.id), { yearGroup: e.target.value })}
                                    >
                                        {YEAR_GROUPS.map(y => <option key={y} value={y}>Year {y}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-500 mb-1">Subject</label>
                                    <div className="flex gap-2 flex-wrap">
                                        {SUBJECT_KEYS.map(subj => (
                                            <button 
                                                key={subj}
                                                onClick={() => updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', activeModal.data.classEntity.id), { subject: subj })}
                                                className={`px-3 py-1 rounded text-xs font-bold border transition-all ${activeModal.data.classEntity.subject === subj ? `ring-2 ring-offset-1 ${SUBJECTS[subj].bg} ${SUBJECTS[subj].text} ${SUBJECTS[subj].border}` : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}
                                            >
                                                {subj}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-500 mb-1">Assigned Scheme</label>
                                <select 
                                    className="w-full border rounded px-2 py-1 text-sm bg-white"
                                    defaultValue={activeModal.data.classEntity.schemeId}
                                    onChange={(e) => updateDoc(doc(db, 'artifacts', appId, 'public', 'data', 'classes', activeModal.data.classEntity.id), { schemeId: e.target.value })}
                                >
                                    <option value="">-- No Scheme --</option>
                                    {schemes.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}
                                </select>
                            </div>
                        </div>

                        {/* Schedule Section */}
                        <div>
                            <h4 className="font-bold text-slate-800 text-sm uppercase tracking-wide mb-3 flex justify-between items-center">
                                Timetable
                            </h4>
                            <div className="space-y-2 mb-4">
                                {slots.filter(s => s.classId === activeModal.data.classEntity.id).map(s => {
                                    const teacher = teachers.find(t => t.id === s.userId) || (s.userId === user.uid ? { name: 'Me' } : { name: 'Unknown' });
                                    return (
                                        <div key={s.id} className="flex items-center justify-between p-2 bg-white border border-slate-200 rounded text-sm">
                                            <div className="flex items-center gap-2">
                                                <span className={`px-1.5 py-0.5 rounded text-xs font-bold ${s.week === 'A' ? 'bg-emerald-100 text-emerald-700' : 'bg-purple-100 text-purple-700'}`}>
                                                    Wk {s.week}
                                                </span>
                                                <span className="font-medium text-slate-700">{DAYS[s.day]} P{s.period}</span>
                                                <span className="text-slate-400">→</span>
                                                <span className="text-slate-600 flex items-center gap-1"><User size={12}/> {teacher.name}</span>
                                                {s.room && <span className="text-xs bg-slate-100 px-1 rounded text-slate-500">{s.room}</span>}
                                            </div>
                                            <button onClick={() => handleRemoveSlot(s.id)} className="text-slate-400 hover:text-red-500"><X size={14}/></button>
                                        </div>
                                    )
                                })}
                                {slots.filter(s => s.classId === activeModal.data.classEntity.id).length === 0 && (
                                    <p className="text-sm text-slate-400 italic text-center py-2">No periods assigned yet.</p>
                                )}
                            </div>

                            <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg">
                                <div className="text-xs font-bold text-blue-800 mb-2 uppercase">Assign Period</div>
                                <form onSubmit={(e) => {
                                    e.preventDefault();
                                    const fd = new FormData(e.target as HTMLFormElement);
                                    const teacherId = fd.get('teacherId') as string;
                                    if(!teacherId) return;

                                    const add = async () => {
                                        const dayIdx = parseInt(fd.get('day') as string);
                                        const period = parseInt(fd.get('period') as string);
                                        const week = fd.get('week') as 'A'|'B';
                                        
                                        const newSlot: any = { 
                                            userId: teacherId, 
                                            day: dayIdx, 
                                            period, 
                                            week, 
                                            type: 'class', 
                                            classId: activeModal.data.classEntity.id,
                                            room: fd.get('room')
                                        };

                                        const existing = slots.find(s => s.userId === teacherId && s.day === dayIdx && s.period === period && s.week === week);
                                        if (existing) {
                                            if(!confirm("This teacher already has a slot then. Overwrite?")) return;
                                            await deleteDoc(doc(db, 'artifacts', appId, 'public', 'data', 'slots', existing.id));
                                        }
                                        await addDoc(collection(db, 'artifacts', appId, 'public', 'data', 'slots'), newSlot);
                                        (e.target as HTMLFormElement).reset();
                                    }
                                    add();
                                }}>
                                    <div className="grid grid-cols-4 gap-2 mb-2">
                                        <select name="week" className="border rounded px-1 py-1 text-sm bg-white col-span-1">
                                            <option value="A">Week A</option>
                                            <option value="B">Week B</option>
                                        </select>
                                        <select name="day" className="border rounded px-1 py-1 text-sm bg-white col-span-2">
                                            {DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
                                        </select>
                                        <select name="period" className="border rounded px-1 py-1 text-sm bg-white col-span-1">
                                            {PERIODS.map(p => <option key={p} value={p}>P{p}</option>)}
                                        </select>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 mb-2">
                                        <select name="teacherId" className="border rounded px-1 py-1 text-sm bg-white col-span-2">
                                            <option value={user.uid}>Me ({user.displayName})</option>
                                            {teachers.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                                        </select>
                                        <input name="room" placeholder="Room" className="border rounded px-1 py-1 text-sm col-span-1" />
                                    </div>
                                    <button type="submit" className="w-full bg-blue-600 text-white py-1 rounded text-sm font-medium hover:bg-blue-700">Add to Timetable</button>
                                </form>
                            </div>
                        </div>
                    </>
                )}

                {activeModal.data.tab === 'calendar' && (
                    <div className="space-y-4">
                        <div className="bg-amber-50 text-amber-800 p-3 rounded-lg text-xs flex justify-between items-center">
                            <span>Drag to reorder lessons. Use the bump button to insert a cover lesson/holiday placeholder.</span>
                        </div>
                        <div className="space-y-2">
                            {generateClassSchedule(activeModal.data.classEntity.id, classes, slots, schemes, termSettings || { terms: [], holidays: []}, teachers).map((lesson, i) => (
                                <div 
                                    key={i} 
                                    className={`relative group/row flex gap-3 items-start p-3 border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors ${draggedLessonIndex === i ? 'bg-blue-50 opacity-50' : ''}`}
                                    draggable
                                    onDragStart={(e) => handleLessonDragStart(e, i)}
                                    onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                                    onDrop={(e) => handleLessonDrop(e, i, activeModal.data.classEntity.id)}
                                >
                                    <div className="flex flex-col items-center justify-center text-slate-300 hover:text-slate-500 cursor-move pr-2">
                                        <GripVertical size={16}/>
                                    </div>
                                    <div className="flex flex-col items-center min-w-[3.5rem]">
                                        <span className="text-xs font-bold text-slate-400 uppercase">{lesson.date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                        <span className="text-lg font-bold text-slate-700">{lesson.date.getDate()}</span>
                                        <span className="text-[10px] text-slate-400">{lesson.date.toLocaleDateString('en-US', { month: 'short' })}</span>
                                    </div>
                                    <div className="flex-1">
                                        <div className="flex justify-between items-start">
                                            <h5 className={`font-bold text-sm ${lesson.isPlaceholder ? 'text-amber-600 italic' : 'text-slate-800'}`}>
                                                {lesson.isPlaceholder && <AlertCircle size={12} className="inline mr-1"/>}
                                                {lesson.lessonTitle}
                                            </h5>
                                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${lesson.weekType === 'A' ? 'bg-emerald-100 text-emerald-700' : 'bg-purple-100 text-purple-700'}`}>
                                                Wk {lesson.weekType}
                                            </span>
                                        </div>
                                        {lesson.mainTopic && <div className="text-xs text-blue-600 font-medium mb-1">{lesson.mainTopic}</div>}
                                        <div className="flex gap-3 text-xs text-slate-500 mt-1">
                                            <span className="flex items-center gap-1"><Clock size={12}/> P{lesson.period}</span>
                                            <span className="flex items-center gap-1"><User size={12}/> {lesson.teacherName}</span>
                                            {lesson.room && <span className="flex items-center gap-1 bg-slate-100 px-1 rounded">{lesson.room}</span>}
                                        </div>
                                    </div>
                                    
                                    {lesson.isPlaceholder ? (
                                        <button
                                            onClick={() => handleDeletePlaceholder(activeModal.data.classEntity.id, lesson.sequenceIndex)}
                                            className="absolute right-2 top-9 bg-red-50 border border-red-200 shadow-sm p-1.5 rounded-full text-red-500 hover:bg-red-100 hover:border-red-300 transition-all"
                                            title="Undo / Remove Placeholder"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    ) : (
                                        <button
                                            onClick={() => setActiveModal({...activeModal, type: 'bump_reason_input', data: {...activeModal.data, index: lesson.sequenceIndex, classId: activeModal.data.classEntity.id}})}
                                            className="absolute right-2 top-9 opacity-0 group-hover/row:opacity-100 bg-white border border-slate-200 shadow-sm p-1.5 rounded-full text-slate-400 hover:text-blue-600 hover:border-blue-300 transition-all"
                                            title="Bump Down / Insert Placeholder"
                                        >
                                            <ArrowDownCircle size={16} />
                                        </button>
                                    )}
                                </div>
                            ))}
                            {generateClassSchedule(activeModal.data.classEntity.id, classes, slots, schemes, termSettings || { terms: [], holidays: []}, teachers).length === 0 && (
                                <div className="text-center py-8 text-slate-400 text-sm">
                                    No lessons projected. Check that you have defined Term Dates, a Timetable, and assigned a Scheme.
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        )}
      </Modal>

      {/* --- View Projected Schedule Modal (From Timetable Click) --- */}
      <Modal
        isOpen={activeModal?.type === 'view_class_schedule'}
        onClose={() => setActiveModal(null)}
        title="Full Schedule"
      >
        {activeModal?.data?.classId && (() => {
            const cls = classes.find(c => c.id === activeModal.data.classId);
            const schedule = generateClassSchedule(activeModal.data.classId, classes, slots, schemes, termSettings || { terms: [], holidays: []}, teachers);
            
            return (
                <div className="space-y-4">
                    <div className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border border-slate-100">
                        <div>
                            <h4 className="font-bold text-lg text-slate-800">{cls?.name}</h4>
                            <p className="text-xs text-slate-500">{cls?.subject}</p>
                        </div>
                        <div className="text-right">
                            <div className="text-xs font-bold text-blue-600 uppercase">Total Lessons</div>
                            <div className="text-xl font-bold text-slate-800">{schedule.length}</div>
                        </div>
                    </div>
                    
                    <div className="bg-amber-50 text-amber-800 p-2 rounded text-xs text-center">
                        Drag items to reorder sequence for this class only.
                    </div>

                    <div className="space-y-2">
                        {schedule.map((lesson, i) => (
                            <div 
                                key={i} 
                                className={`relative group/row flex gap-3 items-start p-3 border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors ${draggedLessonIndex === i ? 'bg-blue-50 opacity-50' : ''}`}
                                draggable
                                onDragStart={(e) => handleLessonDragStart(e, i)}
                                onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }}
                                onDrop={(e) => handleLessonDrop(e, i, activeModal.data.classId)}
                            >
                                <div className="flex flex-col items-center justify-center text-slate-300 hover:text-slate-500 cursor-move pr-2">
                                    <GripVertical size={16}/>
                                </div>
                                <div className="flex flex-col items-center min-w-[3.5rem]">
                                    <span className="text-xs font-bold text-slate-400 uppercase">{lesson.date.toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                    <span className="text-lg font-bold text-slate-700">{lesson.date.getDate()}</span>
                                    <span className="text-[10px] text-slate-400">{lesson.date.toLocaleDateString('en-US', { month: 'short' })}</span>
                                </div>
                                <div className="flex-1">
                                    <div className="flex justify-between items-start">
                                        <h5 className={`font-bold text-sm ${lesson.isPlaceholder ? 'text-amber-600 italic' : 'text-slate-800'}`}>
                                            {lesson.isPlaceholder && <AlertCircle size={12} className="inline mr-1"/>}
                                            {lesson.lessonTitle}
                                        </h5>
                                        <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${lesson.weekType === 'A' ? 'bg-emerald-100 text-emerald-700' : 'bg-purple-100 text-purple-700'}`}>
                                            Wk {lesson.weekType}
                                        </span>
                                    </div>
                                    {lesson.mainTopic && <div className="text-xs text-blue-600 font-medium mb-1">{lesson.mainTopic}</div>}
                                    <div className="flex gap-3 text-xs text-slate-500 mt-1">
                                        <span className="flex items-center gap-1"><Clock size={12}/> P{lesson.period}</span>
                                        <span className="flex items-center gap-1"><User size={12}/> {lesson.teacherName}</span>
                                        {lesson.room && <span className="flex items-center gap-1 bg-slate-100 px-1 rounded">{lesson.room}</span>}
                                    </div>
                                </div>

                                {lesson.isPlaceholder ? (
                                    <button
                                        onClick={() => handleDeletePlaceholder(activeModal.data.classId, lesson.sequenceIndex)}
                                        className="absolute right-2 top-9 bg-red-50 border border-red-200 shadow-sm p-1.5 rounded-full text-red-500 hover:bg-red-100 hover:border-red-300 transition-all"
                                        title="Undo / Remove Placeholder"
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                ) : (
                                    <button
                                        onClick={() => setActiveModal({...activeModal, type: 'bump_reason_input_simple', data: {...activeModal.data, index: lesson.sequenceIndex, classId: activeModal.data.classId}})}
                                        className="absolute right-2 top-9 opacity-0 group-hover/row:opacity-100 bg-white border border-slate-200 shadow-sm p-1.5 rounded-full text-slate-400 hover:text-blue-600 hover:border-blue-300 transition-all"
                                        title="Bump Down / Insert Placeholder"
                                    >
                                        <ArrowDownCircle size={16} />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                </div>
            );
        })()}
      </Modal>

      {/* Re-use the same input modal but route back to simple schedule view */}
      <Modal 
        isOpen={activeModal?.type === 'bump_reason_input_simple'} 
        onClose={() => setActiveModal({...activeModal, type: 'view_class_schedule'} as any)} 
        title="Bump Lesson Down"
      >
        <div className="p-2">
            <p className="text-sm text-slate-600 mb-4">
                This will insert a placeholder at this slot and shift all subsequent lessons down by one.
            </p>
            <form onSubmit={async (e) => {
                e.preventDefault();
                const reason = (e.target as HTMLFormElement)['reason'].value;
                await handleInsertPlaceholder(activeModal?.data?.classId, activeModal?.data?.index, reason);
                setActiveModal({...activeModal, type: 'view_class_schedule'} as any);
            }}>
                <label className="block text-xs font-bold text-slate-500 mb-1 uppercase">Reason for bump</label>
                <input 
                    name="reason" 
                    className="w-full border rounded px-3 py-2 text-sm mb-4" 
                    placeholder="e.g. Teacher Sick, Snow Day, Bank Holiday" 
                    required 
                    autoFocus
                />
                <div className="flex gap-2">
                    <button type="button" onClick={() => setActiveModal({...activeModal, type: 'view_class_schedule'} as any)} className="flex-1 py-2 border rounded">Cancel</button>
                    <button type="submit" className="flex-1 py-2 bg-blue-600 text-white rounded font-medium">Confirm Bump</button>
                </div>
            </form>
        </div>
      </Modal>

    </div>
  );
}