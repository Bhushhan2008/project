import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarCheck2,
  ChartNoAxesCombined,
  CircleUser,
  FileBarChart2,
  GraduationCap,
  Layers3,
  LayoutDashboard,
  LogOut,
  Menu,
  ScanFace,
  Search,
  Settings,
  Users,
  X
} from 'lucide-react';
import { initials } from '../api';

const NAV_ITEMS = [
  ['dashboard', 'Overview', LayoutDashboard],
  ['students', 'Students', Users],
  ['faculty', 'Faculty', GraduationCap],
  ['subjects', 'Courses', BookOpen],
  ['classes', 'Classes', Layers3],
  ['attendance', 'Attendance', CalendarCheck2],
  ['records', 'Attendance Records', CalendarCheck2],
  ['face', 'Face Registration', ScanFace],
  ['reports', 'Reports', FileBarChart2],
  ['users', 'User Management', Users],
  ['analytics', 'Analytics', ChartNoAxesCombined],
  ['notifications', 'Notifications', Bell],
  ['profile', 'My profile', CircleUser]
];

export const PAGE_TITLES = {
  dashboard: 'Overview',
  students: 'Student management',
  faculty: 'Faculty management',
  subjects: 'Course management',
  classes: 'Class schedule',
  attendance: 'Attendance center',
  records: 'Attendance records',
  face: 'Face registration',
  reports: 'Attendance reports',
  users: 'User Management',
  analytics: 'Analytics',
  notifications: 'Notifications',
  profile: 'My profile',
  settings: 'Settings',
  'change-password': 'Change password'
};

export default function Layout({
  user,
  page,
  onNavigate,
  onLogout,
  api,
  children
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState('');
  const searchInputRef = useRef(null);

  const isStudent = user?.role === 'student';
  const visibleNav = NAV_ITEMS.filter(([id]) => {
    if (isStudent) return id === 'dashboard' || id === 'profile';
    if (id === 'faculty' && user?.role === 'faculty') return false;
    if (id === 'users' && user?.role !== 'admin') return false;
    return true;
  });

  const currentTitle = PAGE_TITLES[page] || 'Overview';

  useEffect(() => {
    if (searchOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return undefined;
    const term = searchQuery.trim();
    if (!term) {
      setSearchResults([]);
      setSearchError('');
      setSearchLoading(false);
      return undefined;
    }
    let cancelled = false;
    setSearchLoading(true);
    setSearchError('');
    const timer = setTimeout(async () => {
      try {
        const matches = await api(`/api/search?q=${encodeURIComponent(term)}`);
        if (!cancelled) {
          setSearchResults(Array.isArray(matches) ? matches : []);
        }
      } catch (err) {
        if (!cancelled) setSearchError(err.message);
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchOpen, searchQuery, api]);

  const toggleNotifications = async () => {
    if (notifOpen) {
      setNotifOpen(false);
      return;
    }
    setNotifOpen(true);
    setNotifLoading(true);
    setNotifError('');
    try {
      const data = await api('/api/notifications');
      setNotifications(Array.isArray(data) ? data : []);
    } catch (err) {
      setNotifError(err.message);
    } finally {
      setNotifLoading(false);
    }
  };

  const handleSelectSearchResult = (result) => {
    const targetPage =
      {
        Attendance: 'records',
        Faculty: 'faculty',
        Course: 'subjects',
        Student: 'students'
      }[result.type] || 'dashboard';
    setSearchOpen(false);
    setSearchQuery('');
    onNavigate(targetPage, result.label);
  };

  const handleNavClick = (targetPage) => {
    setSidebarOpen(false);
    onNavigate(targetPage);
  };

  return (
    <div className="shell">
      {sidebarOpen ? (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      ) : null}

      <aside className={`sidebar${sidebarOpen ? ' open' : ''}`} id="sidebar">
        <div className="brand">
          <span className="brand-mark">CA</span>
          <span>
            <strong>GP Valsad</strong>
            <small>SMART ACADEMIC OPERATIONS</small>
          </span>
        </div>

        <span className="nav-label">Workspace</span>
        <nav className="nav" aria-label="Workspace navigation">
          {visibleNav.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              className={page === id ? 'active' : ''}
              onClick={() => handleNavClick(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="side-bottom">
          <div className="nav-stack">
            <button
              type="button"
              className={`nav-footer-btn${page === 'settings' ? ' active' : ''}`}
              onClick={() => handleNavClick('settings')}
            >
              <Settings size={18} />
              <span>Settings</span>
            </button>
            <button
              type="button"
              className="nav-footer-btn"
              onClick={onLogout}
            >
              <LogOut size={18} />
              <span>Sign out</span>
            </button>
          </div>
          <div className="user-mini">
            <span className="avatar">{initials(user?.name)}</span>
            <span>
              <strong>{user?.name}</strong>
              <small>{user?.role}</small>
            </span>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="crumb">
            <div className="crumb-row">
              <button
                type="button"
                className="icon-btn mobile-menu"
                onClick={() => setSidebarOpen((prev) => !prev)}
                aria-label="Toggle navigation"
              >
                <Menu size={18} />
              </button>
              <div>
                <strong>{currentTitle}</strong>
                <span>Workspace / {currentTitle}</span>
              </div>
            </div>
          </div>

          <div className="top-actions">
            {!isStudent ? (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Search"
                  title="Search"
                  onClick={() => setSearchOpen(true)}
                >
                  <Search size={18} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Notifications"
                  title="Notifications"
                  onClick={toggleNotifications}
                >
                  <Bell size={18} />
                  <b className="dot" />
                </button>
              </>
            ) : null}
            <button
              type="button"
              className="avatar"
              aria-label="Open profile"
              title="Open profile"
              onClick={() => handleNavClick('profile')}
            >
              {initials(user?.name)}
            </button>
          </div>
        </header>

        <div className="content" id="content">
          {children}
        </div>
      </main>

      {searchOpen ? (
        <div
          className="search-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <section
            className="search-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="search-title"
          >
            <div className="panel-head">
              <h2 id="search-title" className="panel-title">
                Search workspace
              </h2>
              <button
                className="icon-btn"
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
              >
                <X size={18} />
              </button>
            </div>
            <input
              ref={searchInputRef}
              className="input"
              type="search"
              placeholder="Students, attendance, faculty or courses"
              autoComplete="off"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <div className="search-results">
              {!searchQuery.trim() ? (
                <div className="empty">Start typing to search the workspace.</div>
              ) : searchLoading ? (
                <div className="empty">Searching…</div>
              ) : searchError ? (
                <div className="empty">{searchError}</div>
              ) : searchResults.length ? (
                searchResults.map((result, idx) => (
                  <button
                    key={`${result.type}-${result.label}-${idx}`}
                    className="search-result"
                    type="button"
                    onClick={() => handleSelectSearchResult(result)}
                  >
                    <span className="pill neutral">{result.type}</span>
                    <strong>{result.label}</strong>
                    <small>{result.detail || ''}</small>
                  </button>
                ))
              ) : (
                <div className="empty">No matching records found.</div>
              )}
            </div>
          </section>
        </div>
      ) : null}

      {notifOpen ? (
        <section
          className="notification-panel"
          role="dialog"
          aria-label="Notifications"
        >
          <div className="panel-head">
            <strong>Notifications</strong>
            <button
              className="icon-btn"
              type="button"
              onClick={() => setNotifOpen(false)}
              aria-label="Close notifications"
            >
              <X size={18} />
            </button>
          </div>
          {notifLoading ? (
            <div className="empty">Loading notifications…</div>
          ) : notifError ? (
            <div className="empty">{notifError}</div>
          ) : notifications.length ? (
            notifications.map((item, idx) => (
              <article key={item.id || idx} className="notification-item">
                <strong>{item.title}</strong>
                <p>{item.message}</p>
                <small>{item.time}</small>
              </article>
            ))
          ) : (
            <div className="empty">You are all caught up. No notifications.</div>
          )}
          <button
            className="btn btn-light"
            type="button"
            onClick={() => {
              setNotifOpen(false);
              onNavigate('notifications');
            }}
          >
            View all notifications
          </button>
        </section>
      ) : null}
    </div>
  );
}
