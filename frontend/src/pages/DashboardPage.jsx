import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  ChartNoAxesCombined,
  Check,
  Plus,
  Users
} from 'lucide-react';
import StatCard from '../components/StatCard';
import { initials } from '../api';
import { useToast } from '../components/Toast';

export default function DashboardPage({
  user,
  studentProfile,
  attendance,
  accessNotice,
  onClearAccessNotice,
  onNavigate,
  api
}) {
  const toast = useToast();
  const [dashData, setDashData] = useState(null);
  const [loading, setLoading] = useState(user?.role !== 'student');
  const [dateFilter, setDateFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');

  useEffect(() => {
    if (accessNotice && onClearAccessNotice) {
      // Notice is displayed once on first render; clear parent state on unmount
      return () => onClearAccessNotice();
    }
    return undefined;
  }, [accessNotice, onClearAccessNotice]);

  useEffect(() => {
    if (user?.role === 'student') return undefined;
    let cancelled = false;
    setLoading(true);
    api('/api/dashboard')
      .then((data) => {
        if (!cancelled) setDashData(data);
      })
      .catch((err) => {
        if (!cancelled) toast(err.message, true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.role, api, toast]);

  if (user?.role === 'student') {
    const profile = studentProfile || {};
    const records = attendance || [];
    const present = records.filter((r) => r.status === 'Present').length;
    const absent = records.filter((r) => r.status === 'Absent').length;
    const total = present + absent;
    const percentage = total ? Math.round((present / total) * 100) : 0;

    const filtered = records.filter(
      (r) =>
        (!dateFilter || r.date === dateFilter) &&
        (!monthFilter || String(r.date).startsWith(monthFilter))
    );

    return (
      <>
        <div className="welcome">
          <div>
            <span className="eyebrow">
              Student portal · {profile.student_id || ''}
            </span>
            <h1 className="title">Welcome, {profile.name || user.name}.</h1>
            <p className="subtitle">
              Your attendance history and current standing.
            </p>
          </div>
        </div>

        {accessNotice ? (
          <div className="notice" role="status">
            {accessNotice}
          </div>
        ) : null}

        <section className="stats">
          <StatCard
            label="Present"
            value={present}
            trend="Classes attended"
            icon={Check}
          />
          <StatCard
            label="Absent"
            value={absent}
            trend="Classes missed"
            icon={AlertTriangle}
          />
          <StatCard
            label="Total classes"
            value={total}
            trend="Recorded sessions"
            icon={CalendarCheck2}
          />
          <StatCard
            label="Attendance"
            value={`${percentage}%`}
            trend={
              percentage >= 75 ? 'Above 75% threshold' : 'Below 75% threshold'
            }
            icon={ChartNoAxesCombined}
          />
        </section>

        <section className="panel table-panel">
          <div className="table-head">
            <div>
              <div className="panel-title">My attendance history</div>
              <span className="muted">
                Student ID: {profile.student_id || ''}
              </span>
            </div>
            <div className="report-controls">
              <input
                className="input"
                type="date"
                aria-label="Filter attendance by date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
              />
              <input
                className="input"
                type="month"
                aria-label="Filter attendance by month"
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
              />
            </div>
          </div>

          <div className="table-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Status</th>
                  <th>Subject</th>
                  <th>Class</th>
                  <th>Method</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length ? (
                  filtered.map((record, idx) => (
                    <tr key={record.id || idx}>
                      <td>{record.date}</td>
                      <td>
                        <span
                          className={`pill ${
                            record.status === 'Present' ? 'present' : 'absent'
                          }`}
                        >
                          {record.status}
                        </span>
                      </td>
                      <td>{record.subject || ''}</td>
                      <td>{record.class_name || ''}</td>
                      <td>{record.method || ''}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty">
                        No attendance records match these filters.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </>
    );
  }

  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  });

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">GP Valsad · {todayLabel}</span>
          <h1 className="title">
            Good morning, {(user?.name || '').split(' ')[0]}.
          </h1>
          <p className="subtitle">
            Live attendance data from the GP Valsad records database.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onNavigate('attendance')}
        >
          <Plus size={18} /> New Record
        </button>
      </div>

      {loading || !dashData ? (
        <section className="panel">
          <div className="empty">Loading dashboard…</div>
        </section>
      ) : (
        <>
          <section className="stats">
            <StatCard
              label="Total students"
              value={dashData.totalStudents}
              trend="From student records"
              icon={Users}
            />
            <StatCard
              label="Present today"
              value={dashData.presentToday}
              trend="Live records"
              icon={Check}
            />
            <StatCard
              label="Absent today"
              value={dashData.absentToday}
              trend="Live records"
              icon={AlertTriangle}
            />
            <StatCard
              label="Attendance rate"
              value={`${dashData.attendancePercentage}%`}
              trend={`Based on ${dashData.totalClasses} classes`}
              icon={ChartNoAxesCombined}
            />
          </section>

          <div className="grid-2">
            <section className="panel table-panel">
              <div className="table-head">
                <div>
                  <div className="panel-title">Student attendance</div>
                  <span className="muted">
                    Actual present, absent and percentage totals
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => onNavigate('records')}
                >
                  View records
                </button>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Total classes</th>
                      <th>Present</th>
                      <th>Absent</th>
                      <th>Attendance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashData.students.map((s) => (
                      <tr key={s.id || s.student_id}>
                        <td>
                          <div className="student-cell">
                            <span className="student-avatar">
                              {initials(s.full_name)}
                            </span>
                            <div className="student-meta">
                              <span>{s.full_name}</span>
                              <small className="muted">{s.student_id}</small>
                            </div>
                          </div>
                        </td>
                        <td>{s.totalClasses}</td>
                        <td>
                          <span className="pill present">{s.present}</span>
                        </td>
                        <td>
                          <span className="pill absent">{s.absent}</span>
                        </td>
                        <td>
                          <strong>{s.percentage}%</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div className="panel-title">Course-wise attendance</div>
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => onNavigate('analytics')}
                >
                  Analysis
                </button>
              </div>
              {dashData.subjects.length ? (
                dashData.subjects.map((s) => (
                  <div key={s.name} className="subject-row">
                    <span>{s.name}</span>
                    <div className="progress">
                      <span style={{ width: `${s.percentage}%` }} />
                    </div>
                    <strong>{s.percentage}%</strong>
                  </div>
                ))
              ) : (
                <div className="empty">No attendance records yet.</div>
              )}
            </section>
          </div>

          <section className="panel table-panel">
            <div className="table-head">
              <div>
                <div className="panel-title">Low attendance</div>
                <span className="muted">
                  Students below {dashData.threshold}% from actual records
                </span>
              </div>
              <button
                type="button"
                className="btn btn-light"
                onClick={() => onNavigate('reports')}
              >
                Reports
              </button>
            </div>
            {dashData.lowAttendance.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Present</th>
                      <th>Absent</th>
                      <th>Total</th>
                      <th>Attendance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashData.lowAttendance.map((s) => (
                      <tr key={s.id || s.full_name}>
                        <td>{s.full_name}</td>
                        <td>{s.present}</td>
                        <td>{s.absent}</td>
                        <td>{s.totalClasses}</td>
                        <td>
                          <span className="pill absent">{s.percentage}%</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">
                No students are below the attendance threshold.
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
