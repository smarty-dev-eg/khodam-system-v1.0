import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './lib/auth';
import Landing from './pages/Landing';
import Login from './pages/Login';
import Apply from './pages/Apply';
import Layout from './components/Layout';
import Home from './pages/Home';
import Students from './pages/Students';
import StudentEditor from './pages/StudentEditor';
import Attendance from './pages/Attendance';
import NoteEntry from './pages/NoteEntry';
import NotesReview from './pages/NotesReview';
import SettingsView from './pages/SettingsView';
import Setup from './pages/Setup';
import Accounts from './pages/Accounts';
import Servants from './pages/Servants';
import ServantEditor from './pages/ServantEditor';
import Roles from './pages/Roles';
import Coursework from './pages/Coursework';
import Exams from './pages/Exams';
import TermResult from './pages/TermResult';
import ExamSchedule from './pages/ExamSchedule';
import MarkRequests from './pages/MarkRequests';
import MyRecord from './pages/MyRecord';
import Backup from './pages/Backup';
import ApprovalCenter from './pages/ApprovalCenter';
import DecisionsLog from './pages/DecisionsLog';
import Batches from './pages/Batches';
import MyAccount from './pages/MyAccount';
import MyAttendance from './pages/MyAttendance';
import FollowUp from './pages/FollowUp';
import Help from './pages/Help';
import StudentPath from './pages/StudentPath';
import Reports from './pages/Reports';
import Attempts from './pages/Attempts';
import Applications from './pages/Applications';
import ApplicationDetail from './pages/ApplicationDetail';
import CorrectionCenter from './pages/CorrectionCenter';
import Duties from './pages/Duties';
import ImportData from './pages/ImportData';
import Notifications from './pages/Notifications';
import MakeupExams from './pages/MakeupExams';
import Graduation from './pages/Graduation';
import Archive from './pages/Archive';
import Leaves from './pages/Leaves';
import Assignments from './pages/Assignments';
import Competitions from './pages/Competitions';
import { configError } from './lib/firebase';
import Icon from './components/Icon';

function RequireAuth({ children }: { children: ReactNode }) {
  const { firebaseUser, loading } = useAuth();
  const location = useLocation();
  if (loading)
    return (
      <div className="container">
        <div className="loading-state-box">
          <div className="state-box-icon"><Icon name="clock" size={30} /></div>
          <p>جاري التحميل…</p>
        </div>
      </div>
    );
  if (!firebaseUser) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return <>{children}</>;
}

export default function App() {
  if (configError) {
    return (
      <div className="container">
        <div className="empty-state-box">
          <div className="state-box-icon"><Icon name="settings" size={30} /></div>
          <h4>الإعدادات ناقصة</h4>
          <p>{configError}</p>
        </div>
      </div>
    );
  }
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/apply" element={<Apply />} />
      <Route
        path="/app"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Home />} />
        <Route path="students" element={<Students />} />
        <Route path="batches" element={<Batches />} />
        <Route path="students/new" element={<StudentEditor />} />
        <Route path="students/:id" element={<StudentEditor />} />
        <Route path="attendance" element={<Attendance />} />
        <Route path="note" element={<NoteEntry />} />
        <Route path="review" element={<NotesReview />} />
        <Route path="settings" element={<SettingsView />} />
        <Route path="setup" element={<Setup />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="servants" element={<Servants />} />
        <Route path="servants/new" element={<ServantEditor />} />
        <Route path="servants/:id" element={<ServantEditor />} />
        <Route path="roles" element={<Roles />} />
        <Route path="coursework" element={<Coursework />} />
        <Route path="exams" element={<Exams />} />
        <Route path="result" element={<TermResult />} />
        <Route path="schedule" element={<ExamSchedule />} />
        <Route path="requests" element={<MarkRequests />} />
        <Route path="my" element={<MyRecord />} />
        <Route path="path" element={<StudentPath />} />
        <Route path="account" element={<MyAccount />} />
        <Route path="my-attendance" element={<MyAttendance />} />
        <Route path="followup" element={<FollowUp />} />
        <Route path="help" element={<Help />} />
        <Route path="backup" element={<Backup />} />
        <Route path="approvals" element={<ApprovalCenter />} />
        <Route path="decisions" element={<DecisionsLog />} />
        <Route path="reports" element={<Reports />} />
        <Route path="attempts" element={<Attempts />} />
        <Route path="applications" element={<Applications />} />
        <Route path="applications/:code" element={<ApplicationDetail />} />
        <Route path="corrections" element={<CorrectionCenter />} />
        <Route path="duties" element={<Duties />} />
        <Route path="import" element={<ImportData />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="makeup" element={<MakeupExams />} />
        <Route path="graduation" element={<Graduation />} />
        <Route path="archive" element={<Archive />} />
        <Route path="leaves" element={<Leaves />} />
        <Route path="assignments" element={<Assignments />} />
        <Route path="competitions" element={<Competitions />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
