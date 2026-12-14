import React, { useEffect, useState } from 'react';
import { Clock, Download, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import Modal from '../components/Modal';
import { downloadCsv } from '../api';
import { useToast } from '../components/Toast';

export default function RecordsPage({
  subjects,
  onNavigate,
  initialSearch = '',
  onConsumeSearch,
  api
}) {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState(initialSearch);
  const [dateFilter, setDateFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    id: '',
    status: 'Present',
    subject: '',
    class_name: '',
    date: ''
  });
  const [saving, setSaving] = useState(false);

  const fetchRecords = async (showToast = false) => {
    setLoading(true);
    try {
      const data = await api('/api/attendance');
      setRows(Array.isArray(data) ? data : []);
      if (showToast) toast('Records refreshed');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRecords(false);
  }, []);

  useEffect(() => {
    if (initialSearch) {
      setSearch(initialSearch);
      if (onConsumeSearch) onConsumeSearch();
    }
  }, [initialSearch, onConsumeSearch]);

  const filtered = rows.filter((r) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || Object.values(r).join(' ').toLowerCase().includes(q);
    const matchesDate = !dateFilter || r.date === dateFilter;
    const matchesMonth =
      !monthFilter || String(r.date).startsWith(monthFilter);
    const matchesCourse = !courseFilter || r.course === courseFilter;
    const matchesStatus = !statusFilter || r.status === statusFilter;
    return (
      matchesSearch &&
      matchesDate &&
      matchesMonth &&
      matchesCourse &&
      matchesStatus
    );
  });

  const openEdit = (record) => {
    setEditForm({
      id: record.id,
      status: record.status || 'Present',
      subject: record.course || subjects[0]?.name || '',
      class_name: record.class_name || '',
      date: record.date || ''
    });
    setEditModalOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { id, ...body } = editForm;
      await api(`/api/attendance/${id}`, {
        method: 'PUT',
        body: JSON.stringify(body)
      });
      await fetchRecords(false);
      setEditModalOpen(false);
      toast('Attendance record updated');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (record) => {
    if (
      !window.confirm('Delete this attendance record? This cannot be undone.')
    ) {
      return;
    }
    try {
      await api(`/api/attendance/${record.id}`, { method: 'DELETE' });
      await fetchRecords(false);
      toast('Attendance record deleted');
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">GP Valsad · Database records</span>
          <h1 className="title">Attendance records</h1>
          <p className="subtitle">
            View, filter and manage recorded attendance sessions.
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

      <section className="panel table-panel">
        <div className="table-head">
          <div className="filters">
            <div className="search">
              <Search size={16} />
              <input
                className="input"
                placeholder="Search student, faculty, course..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <input
              className="input"
              type="date"
              aria-label="Filter by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
            <input
              className="input"
              type="month"
              aria-label="Filter by month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            />
            <select
              className="select"
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
            >
              <option value="">All courses</option>
              {subjects.map((s) => (
                <option key={s.id || s.name} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All status</option>
              <option value="Present">Present</option>
              <option value="Absent">Absent</option>
            </select>
          </div>

          <div className="page-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={() =>
                downloadCsv(
                  'attendance_records.csv',
                  rows,
                  [
                    'student_name',
                    'student_id_code',
                    'course',
                    'faculty',
                    'date',
                    'time',
                    'status',
                    'method'
                  ],
                  () => toast('No records are available to download.', true)
                )
              }
            >
              <Download size={18} /> Export CSV
            </button>
            <button
              type="button"
              className="btn btn-light"
              disabled={loading}
              onClick={() => fetchRecords(true)}
            >
              <Clock size={18} /> Refresh
            </button>
          </div>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Student ID</th>
                <th>Course</th>
                <th>Faculty</th>
                <th>Date</th>
                <th>Time</th>
                <th>Status</th>
                <th>Method</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9}>
                    <div className="empty">Loading attendance records…</div>
                  </td>
                </tr>
              ) : filtered.length ? (
                filtered.map((record) => (
                  <tr key={record.id}>
                    <td>{record.student_name}</td>
                    <td>{record.student_id_code}</td>
                    <td>{record.course}</td>
                    <td>{record.faculty}</td>
                    <td>{record.date}</td>
                    <td>{record.time}</td>
                    <td>
                      <span
                        className={`pill ${(
                          record.status || ''
                        ).toLowerCase()}`}
                      >
                        {record.status}
                      </span>
                    </td>
                    <td>{record.method}</td>
                    <td>
                      <div className="page-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Edit attendance"
                          aria-label="Edit attendance"
                          onClick={() => openEdit(record)}
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Delete attendance"
                          aria-label="Delete attendance"
                          onClick={() => handleDelete(record)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9}>
                    <div className="empty">No matching attendance records.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={editModalOpen}
        title="Edit attendance"
        onClose={() => setEditModalOpen(false)}
      >
        <form onSubmit={handleSaveEdit}>
          <div className="form-grid">
            <div className="form-field">
              <label>Status</label>
              <select
                className="select"
                value={editForm.status}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, status: e.target.value }))
                }
              >
                <option value="Present">Present</option>
                <option value="Absent">Absent</option>
              </select>
            </div>
            <div className="form-field">
              <label>Course</label>
              <select
                className="select"
                value={editForm.subject}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, subject: e.target.value }))
                }
              >
                {subjects.map((s) => (
                  <option key={s.id || s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Class</label>
              <input
                className="input"
                maxLength={120}
                value={editForm.class_name}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, class_name: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Date</label>
              <input
                className="input"
                type="date"
                value={editForm.date}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, date: e.target.value }))
                }
                required
              />
            </div>
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={() => setEditModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
            >
              Save changes
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
