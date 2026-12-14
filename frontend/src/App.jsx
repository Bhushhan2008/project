import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  clearStoredAuth,
  createApiClient,
  getStoredToken,
  getStoredUser,
  setStoredAuth
} from './api';
import { useToast } from './components/Toast';
import Layout from './components/Layout';
import LoginPage from './pages/LoginPage';
import PasswordChangePage from './pages/PasswordChangePage';
import DashboardPage from './pages/DashboardPage';
import StudentsPage from './pages/StudentsPage';
import FacultyPage from './pages/FacultyPage';
import CoursesPage from './pages/CoursesPage';
import ClassesPage from './pages/ClassesPage';
import AttendancePage from './pages/AttendancePage';
import RecordsPage from './pages/RecordsPage';
import FaceRegistrationPage from './pages/FaceRegistrationPage';
import ReportsPage from './pages/ReportsPage';
import UsersPage from './pages/UsersPage';
import AnalyticsPage from './pages/AnalyticsPage';
import NotificationsPage from './pages/NotificationsPage';
import ProfilePage from './pages/ProfilePage';
import SettingsPage from './pages/SettingsPage';

export default function App() {
  const toast = useToast();
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() => getStoredUser());
  const [page, setPage] = useState('dashboard');
  const [searchQuery, setSearchQuery] = useState('');
  const [accessNotice, setAccessNotice] = useState('');
  const [loadingWorkspace, setLoadingWorkspace] = useState(Boolean(getStoredToken()));

  const [students, setStudents] = useState([]);
  const [faculty, setFaculty] = useState([]);
  const [attendance, setAttendance] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [classes, setClasses] = useState([]);
  const [studentProfile, setStudentProfile] = useState(null);

  const handleLogout = useCallback(() => {
    clearStoredAuth();
    setToken(null);
    setUser(null);
    setPage('dashboard');
    setStudents([]);
    setFaculty([]);
    setAttendance([]);
    setSubjects([]);
    setClasses([]);
    setStudentProfile(null);
  }, []);

  const api = useMemo(
    () =>
      createApiClient({
        onUnauthorized: handleLogout,
        onPasswordChangeRequired: (updatedUser) => {
          setUser(updatedUser);
          setPage('change-password');
        }
      }),
    [handleLogout]
  );

  const loadWorkspace = useCallback(async () => {
    if (!getStoredToken()) {
      setLoadingWorkspace(false);
      return;
    }
    setLoadingWorkspace(true);
    try {
      const verifiedUser = await api('/api/auth/me');
      const normalizedUser =
        verifiedUser.role === 'admin'
          ? { ...verifiedUser, name: 'Pavan Sir' }
          : verifiedUser;
      setUser(normalizedUser);
      setStoredAuth(getStoredToken(), normalizedUser);

      if (normalizedUser.must_change_password) {
        setPage('change-password');
        setLoadingWorkspace(false);
        return;
      }

      if (normalizedUser.role === 'student') {
        const [profile, records] = await Promise.all([
          api('/api/student/me'),
          api('/api/attendance')
        ]);
        setStudentProfile(profile);
        setAttendance(Array.isArray(records) ? records : []);
        setStudents([]);
        setFaculty([]);
        setSubjects([]);
        setClasses([]);
        setLoadingWorkspace(false);
        return;
      }

      setStudentProfile(null);
      const [studs, att, subjs, cls] = await Promise.all([
        api('/api/students'),
        api('/api/attendance'),
        api('/api/subjects'),
        api('/api/classes')
      ]);
      setStudents(Array.isArray(studs) ? studs : []);
      setAttendance(Array.isArray(att) ? att : []);
      setSubjects(Array.isArray(subjs) ? subjs : []);
      setClasses(Array.isArray(cls) ? cls : []);

      if (normalizedUser.role === 'admin') {
        const fac = await api('/api/faculty');
        setFaculty(Array.isArray(fac) ? fac : []);
      } else {
        setFaculty([]);
      }
    } catch (err) {
      if (err.code !== 'PASSWORD_CHANGE_REQUIRED') {
        toast(err.message, true);
      }
    } finally {
      setLoadingWorkspace(false);
    }
  }, [api, toast]);

  useEffect(() => {
    document.title = 'GP Valsad';
    if (token) {
      loadWorkspace();
    } else {
      setLoadingWorkspace(false);
    }
  }, [token, loadWorkspace]);

  const handleLoginSuccess = (newToken, newUser) => {
    setStoredAuth(newToken, newUser);
    setToken(newToken);
    setUser(newUser);
    setPage('dashboard');
  };

  const handleNavigate = useCallback(
    (targetPage, query = '') => {
      if (user?.role === 'student' && !['dashboard', 'profile'].includes(targetPage)) {
        setPage('dashboard');
        setAccessNotice(
          'Access restricted. Students can view only their own dashboard and profile.'
        );
        return;
      }
      if (query) setSearchQuery(query);
      setPage(targetPage);
    },
    [user?.role]
  );

  const refreshStudents = useCallback(async () => {
    const data = await api('/api/students');
    setStudents(Array.isArray(data) ? data : []);
  }, [api]);

  const refreshFaculty = useCallback(async () => {
    const data = await api('/api/faculty');
    setFaculty(Array.isArray(data) ? data : []);
  }, [api]);

  const refreshSubjects = useCallback(async () => {
    const data = await api('/api/subjects');
    setSubjects(Array.isArray(data) ? data : []);
  }, [api]);

  const refreshClasses = useCallback(async () => {
    const data = await api('/api/classes');
    setClasses(Array.isArray(data) ? data : []);
  }, [api]);

  const refreshAttendance = useCallback(async () => {
    const data = await api('/api/attendance');
    setAttendance(Array.isArray(data) ? data : []);
  }, [api]);

  if (!token) {
    return <LoginPage api={api} onLoginSuccess={handleLoginSuccess} />;
  }

  if (user?.must_change_password || page === 'change-password') {
    return (
      <PasswordChangePage
        api={api}
        onLogout={handleLogout}
        onUpdated={() => {
          const updated = { ...user, must_change_password: false };
          setUser(updated);
          setStoredAuth(token, updated);
          setPage('dashboard');
          loadWorkspace();
        }}
      />
    );
  }

  if (loadingWorkspace && !user) {
    return (
      <div className="login-page" style={{ placeItems: 'center' }}>
        <div className="panel">Loading workspace…</div>
      </div>
    );
  }

  const renderPage = () => {
    if (page === 'dashboard') {
      return (
        <DashboardPage
          user={user}
          studentProfile={studentProfile}
          attendance={attendance}
          accessNotice={accessNotice}
          onClearAccessNotice={() => setAccessNotice('')}
          onNavigate={handleNavigate}
          api={api}
        />
      );
    }
    if (page === 'students') {
      return (
        <StudentsPage
          user={user}
          students={students}
          onRefreshStudents={refreshStudents}
          initialSearch={searchQuery}
          onConsumeSearch={() => setSearchQuery('')}
          api={api}
        />
      );
    }
    if (page === 'faculty') {
      return (
        <FacultyPage
          faculty={faculty}
          onRefreshFaculty={refreshFaculty}
          initialSearch={searchQuery}
          onConsumeSearch={() => setSearchQuery('')}
          api={api}
        />
      );
    }
    if (page === 'subjects') {
      return (
        <CoursesPage
          user={user}
          subjects={subjects}
          faculty={faculty}
          onRefreshSubjects={refreshSubjects}
          initialSearch={searchQuery}
          onConsumeSearch={() => setSearchQuery('')}
          api={api}
        />
      );
    }
    if (page === 'classes') {
      return (
        <ClassesPage
          classes={classes}
          subjects={subjects}
          onRefreshClasses={refreshClasses}
          api={api}
        />
      );
    }
    if (page === 'attendance') {
      return (
        <AttendancePage
          students={students}
          subjects={subjects}
          classes={classes}
          onRefreshAttendance={refreshAttendance}
          api={api}
        />
      );
    }
    if (page === 'records') {
      return (
        <RecordsPage
          subjects={subjects}
          onNavigate={handleNavigate}
          initialSearch={searchQuery}
          onConsumeSearch={() => setSearchQuery('')}
          api={api}
        />
      );
    }
    if (page === 'face') {
      return (
        <FaceRegistrationPage
          students={students}
          onRefreshStudents={refreshStudents}
          api={api}
        />
      );
    }
    if (page === 'reports') {
      return (
        <ReportsPage
          user={user}
          attendance={attendance}
          students={students}
        />
      );
    }
    if (page === 'users' && user?.role === 'admin') {
      return <UsersPage api={api} />;
    }
    if (page === 'analytics') {
      return <AnalyticsPage api={api} />;
    }
    if (page === 'notifications') {
      return <NotificationsPage api={api} />;
    }
    if (page === 'profile') {
      return <ProfilePage user={user} />;
    }
    if (page === 'settings') {
      return <SettingsPage />;
    }
    return (
      <DashboardPage
        user={user}
        studentProfile={studentProfile}
        attendance={attendance}
        accessNotice={accessNotice}
        onClearAccessNotice={() => setAccessNotice('')}
        onNavigate={handleNavigate}
        api={api}
      />
    );
  };

  return (
    <Layout
      user={user}
      page={page}
      onNavigate={handleNavigate}
      onLogout={handleLogout}
      api={api}
    >
      {renderPage()}
    </Layout>
  );
}
