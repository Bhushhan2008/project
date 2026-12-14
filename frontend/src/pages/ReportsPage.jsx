import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChartNoAxesCombined,
  Check,
  Download,
  Printer,
  Search,
  Users
} from 'lucide-react';
import StatCard from '../components/StatCard';
import { downloadCsv } from '../api';
import { useToast } from '../components/Toast';

function formatWeekRange(dateValue) {
  const start = new Date(`${dateValue}T00:00:00`);
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  const weekStart = new Date(start);
  weekStart.setDate(start.getDate() + diff);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 6);
  return {
    start: weekStart.toISOString().slice(0, 10),
    end: weekEnd.toISOString().slice(0, 10)
  };
}

function buildStudentSummary(list) {
  const grouped = new Map();
  list.forEach((item) => {
    const key = String(
      item.student_id ?? item.student_id_code ?? item.student
    );
    if (!grouped.has(key)) {
      grouped.set(key, {
        student_id: item.student_id_code || item.student_id || key,
        student_name: item.student_name || item.student || 'Unknown',
        class_name: item.class_name || 'General',
        present: 0,
        absent: 0,
        total: 0
      });
    }
    const current = grouped.get(key);
    current.total += 1;
    if (item.status === 'Present') current.present += 1;
    if (item.status === 'Absent') current.absent += 1;
  });
  return [...grouped.values()].map((item) => ({
    student_id: item.student_id,
    student_name: item.student_name,
    class_name: item.class_name,
    totalWorkingDays: item.total,
    presentDays: item.present,
    absentDays: item.absent,
    percentage: item.total
      ? Math.round((item.present / item.total) * 100)
      : 0
  }));
}

function buildReportSummary(rows) {
  const validRows = rows.filter(
    (r) =>
      r &&
      (r.status === 'Present' || r.status === 'Absent' || r.status === 'Leave')
  );
  const present = validRows.filter((r) => r.status === 'Present').length;
  const absent = validRows.filter((r) => r.status === 'Absent').length;
  const leave = validRows.filter((r) => r.status === 'Leave').length;
  const total = present + absent + leave;
  const percentage = total ? Math.round((present / total) * 100) : 0;
  return {
    totalStudents: new Set(
      validRows.map((r) =>
        String(r.student_id || r.student_id_code || r.student)
      )
    ).size,
    present,
    absent,
    leave,
    percentage
  };
}

function SummaryStats({ summary }) {
  return (
    <div className="stats compact-stats">
      <StatCard
        label="Total students"
        value={summary.totalStudents || 0}
        trend="Selected period"
        icon={Users}
      />
      <StatCard
        label="Present"
        value={summary.present || 0}
        trend="Current period"
        icon={Check}
      />
      <StatCard
        label="Absent"
        value={summary.absent || 0}
        trend="Current period"
        icon={AlertTriangle}
      />
      <StatCard
        label="Average attendance"
        value={`${summary.percentage ?? 0}%`}
        trend="Overall average"
        icon={ChartNoAxesCombined}
      />
    </div>
  );
}

export default function ReportsPage({ user, attendance, students }) {
  const toast = useToast();
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const currentMonth = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
      2,
      '0'
    )}`;
  }, []);

  const [weeklyDate, setWeeklyDate] = useState(today);
  const [weeklyRows, setWeeklyRows] = useState([]);

  const [monthlyDate, setMonthlyDate] = useState(currentMonth);
  const [monthlyRows, setMonthlyRows] = useState([]);

  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [studentPeriod, setStudentPeriod] = useState('weekly');
  const [studentDate, setStudentDate] = useState(today);
  const [studentRows, setStudentRows] = useState([]);
  const [studentSearched, setStudentSearched] = useState(false);

  const computeWeekly = (dateVal, notifyEmpty) => {
    if (!dateVal) {
      toast('Select a date for the weekly report.', true);
      return;
    }
    const { start, end } = formatWeekRange(dateVal);
    const result = buildStudentSummary(
      attendance.filter((r) => r.date >= start && r.date <= end)
    );
    setWeeklyRows(result);
    if (notifyEmpty && !result.length) {
      toast(
        'No weekly report records are available for the selected week.',
        true
      );
    }
  };

  const computeMonthly = (monthVal, notifyEmpty) => {
    if (!monthVal) {
      toast('Select a month for the monthly report.', true);
      return;
    }
    const [year, month] = monthVal.split('-').map(Number);
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0);
    const start = startDate.toISOString().slice(0, 10);
    const end = endDate.toISOString().slice(0, 10);
    const result = buildStudentSummary(
      attendance.filter((r) => r.date >= start && r.date <= end)
    );
    setMonthlyRows(result);
    if (notifyEmpty && !result.length) {
      toast(
        'No monthly report records are available for the selected month.',
        true
      );
    }
  };

  const computeStudent = (notifyMissing = true) => {
    if (!selectedStudentId) {
      if (notifyMissing) {
        toast('Select a student before generating the student report.', true);
      }
      return;
    }
    if (!studentDate) {
      toast('Select a valid date to generate the student report.', true);
      return;
    }
    let range;
    if (studentPeriod === 'weekly') {
      range = formatWeekRange(studentDate);
    } else {
      const [year, month] = studentDate.split('-').map(Number);
      const startDate = new Date(year, month - 1, 1);
      const endDate = new Date(year, month, 0);
      range = {
        start: startDate.toISOString().slice(0, 10),
        end: endDate.toISOString().slice(0, 10)
      };
    }
    const result = attendance
      .filter(
        (r) =>
          String(r.student_id) === String(selectedStudentId) &&
          r.date >= range.start &&
          r.date <= range.end
      )
      .map((r) => ({
        date: r.date,
        status: r.status || 'Absent',
        subject: r.subject || r.course || 'N/A',
        class_name: r.class_name || 'General',
        method: r.method || 'Manual'
      }));
    setStudentSearched(true);
    setStudentRows(result);
    if (!result.length) {
      toast(
        'No student attendance history is available in the selected date range.',
        true
      );
    }
  };

  useEffect(() => {
    if (user?.role === 'student') return;
    computeWeekly(weeklyDate, false);
    computeMonthly(monthlyDate, false);
  }, [attendance]);

  if (user?.role === 'student') {
    return (
      <>
        <div className="welcome">
          <div>
            <span className="eyebrow">Access restricted</span>
            <h1 className="title">Attendance reports</h1>
            <p className="subtitle">
              Only admin and faculty accounts can access attendance reports.
            </p>
          </div>
        </div>
        <section className="panel">
          <div className="empty">
            <AlertTriangle size={28} />
            <h3>Restricted access</h3>
            <p>Use the faculty or admin account to view attendance data.</p>
          </div>
        </section>
      </>
    );
  }

  const weeklySummary = buildReportSummary(
    weeklyRows.map((r) => ({
      student_id: r.student_id,
      status: r.percentage >= 75 ? 'Present' : 'Absent'
    }))
  );
  const monthlySummary = buildReportSummary(
    monthlyRows.map((r) => ({
      student_id: r.student_id,
      status: r.percentage >= 75 ? 'Present' : 'Absent'
    }))
  );
  const studentPresent = studentRows.filter(
    (r) => r.status === 'Present'
  ).length;
  const studentAbsent = studentRows.filter((r) => r.status === 'Absent').length;
  const studentTotal = studentRows.length;
  const studentSummary = {
    totalStudents: studentSearched ? 1 : 0,
    present: studentPresent,
    absent: studentAbsent,
    percentage: studentTotal
      ? Math.round((studentPresent / studentTotal) * 100)
      : 0
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">GP Valsad · Reporting</span>
          <h1 className="title">Attendance reports</h1>
          <p className="subtitle">
            Generate weekly, monthly and student-specific attendance summaries.
          </p>
        </div>
      </div>

      <section className="panel report-shell">
        <div className="report-card">
          <div className="panel-head">
            <div>
              <div className="panel-title">Weekly attendance report</div>
              <span className="muted">
                Choose a week and display student attendance totals
              </span>
            </div>
          </div>

          <div className="report-controls">
            <input
              className="input"
              type="date"
              value={weeklyDate}
              onChange={(e) => setWeeklyDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => computeWeekly(weeklyDate, true)}
            >
              <Search size={18} /> Show Report
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() =>
                downloadCsv(
                  `Weekly_Attendance_Report_${weeklyDate}.csv`,
                  weeklyRows,
                  [
                    'student_id',
                    'student_name',
                    'class_name',
                    'totalWorkingDays',
                    'presentDays',
                    'absentDays',
                    'percentage'
                  ],
                  () =>
                    toast(
                      'Generate the weekly report before downloading.',
                      true
                    )
                )
              }
            >
              <Download size={18} /> Download
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() => window.print()}
            >
              <Printer size={18} /> Print
            </button>
          </div>

          <SummaryStats summary={weeklySummary} />

          <div className="table-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Student name</th>
                  <th>Class</th>
                  <th>Total days</th>
                  <th>Present</th>
                  <th>Absent</th>
                  <th>Attendance %</th>
                </tr>
              </thead>
              <tbody>
                {weeklyRows.length ? (
                  weeklyRows.map((r) => (
                    <tr key={r.student_id}>
                      <td>{r.student_id}</td>
                      <td>{r.student_name}</td>
                      <td>{r.class_name}</td>
                      <td>{r.totalWorkingDays}</td>
                      <td>{r.presentDays}</td>
                      <td>{r.absentDays}</td>
                      <td>
                        <span
                          className={`pill ${
                            r.percentage >= 75 ? 'present' : 'absent'
                          }`}
                        >
                          {r.percentage}%
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty">
                        No weekly attendance records for this date range.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="report-card">
          <div className="panel-head">
            <div>
              <div className="panel-title">Monthly attendance report</div>
              <span className="muted">Choose a month and year</span>
            </div>
          </div>

          <div className="report-controls">
            <input
              className="input"
              type="month"
              value={monthlyDate}
              onChange={(e) => setMonthlyDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => computeMonthly(monthlyDate, true)}
            >
              <Search size={18} /> Show Report
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() =>
                downloadCsv(
                  `Monthly_Attendance_Report_${monthlyDate}.csv`,
                  monthlyRows,
                  [
                    'student_id',
                    'student_name',
                    'class_name',
                    'totalWorkingDays',
                    'presentDays',
                    'absentDays',
                    'percentage'
                  ],
                  () =>
                    toast(
                      'Generate the monthly report before downloading.',
                      true
                    )
                )
              }
            >
              <Download size={18} /> Download
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() => window.print()}
            >
              <Printer size={18} /> Print
            </button>
          </div>

          <SummaryStats summary={monthlySummary} />

          <div className="table-scroll">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Student ID</th>
                  <th>Student name</th>
                  <th>Class</th>
                  <th>Total days</th>
                  <th>Present</th>
                  <th>Absent</th>
                  <th>Attendance %</th>
                </tr>
              </thead>
              <tbody>
                {monthlyRows.length ? (
                  monthlyRows.map((r) => (
                    <tr key={r.student_id}>
                      <td>{r.student_id}</td>
                      <td>{r.student_name}</td>
                      <td>{r.class_name}</td>
                      <td>{r.totalWorkingDays}</td>
                      <td>{r.presentDays}</td>
                      <td>{r.absentDays}</td>
                      <td>
                        <span
                          className={`pill ${
                            r.percentage >= 75 ? 'present' : 'absent'
                          }`}
                        >
                          {r.percentage}%
                        </span>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty">
                        No monthly attendance records for this period.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="report-card">
          <div className="panel-head">
            <div>
              <div className="panel-title">Individual student attendance</div>
              <span className="muted">
                Search by student name or ID and review history
              </span>
            </div>
          </div>

          <div className="report-controls">
            <select
              className="select"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
            >
              <option value="">Select student</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} ({s.student_id || s.id})
                </option>
              ))}
            </select>
            <select
              className="select"
              value={studentPeriod}
              onChange={(e) => setStudentPeriod(e.target.value)}
            >
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </select>
            <input
              className="input"
              type="date"
              value={studentDate}
              onChange={(e) => setStudentDate(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => computeStudent(true)}
            >
              <Search size={18} /> Show Report
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() => {
                const selectedStudent = students.find(
                  (s) => String(s.id) === String(selectedStudentId)
                );
                downloadCsv(
                  `Student_Attendance_${
                    selectedStudent
                      ? selectedStudent.student_id || selectedStudent.id
                      : 'report'
                  }.csv`,
                  studentRows,
                  ['date', 'status', 'subject', 'class_name', 'method'],
                  () =>
                    toast(
                      'Generate the student report before downloading.',
                      true
                    )
                );
              }}
            >
              <Download size={18} /> Download
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={() => window.print()}
            >
              <Printer size={18} /> Print
            </button>
          </div>

          <SummaryStats summary={studentSummary} />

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
                {studentRows.length ? (
                  studentRows.map((r, idx) => (
                    <tr key={`${r.date}-${idx}`}>
                      <td>{r.date}</td>
                      <td>
                        <span
                          className={`pill ${
                            r.status === 'Present'
                              ? 'present'
                              : r.status === 'Leave'
                              ? 'neutral'
                              : 'absent'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td>{r.subject}</td>
                      <td>{r.class_name}</td>
                      <td>{r.method}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty">
                        {studentSearched
                          ? 'No attendance history for the selected period.'
                          : 'Select a student and choose a period to view attendance.'}
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </>
  );
}
