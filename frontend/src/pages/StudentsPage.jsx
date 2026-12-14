import React, { useEffect, useState } from 'react';
import { Download, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import Modal from '../components/Modal';
import { downloadCsv, initials } from '../api';
import { useToast } from '../components/Toast';

const EMPTY_FORM = {
  full_name: '',
  email: '',
  mobile: '',
  department: 'Computer Science',
  semester: '5',
  division: 'A',
  password: ''
};

export default function StudentsPage({
  user,
  students,
  onRefreshStudents,
  initialSearch = '',
  onConsumeSearch,
  api
}) {
  const toast = useToast();
  const canManage = user?.role === 'admin';
  const [query, setQuery] = useState(initialSearch);
  const [department, setDepartment] = useState('All departments');
  const [status, setStatus] = useState('All statuses');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialSearch) {
      setQuery(initialSearch);
      if (onConsumeSearch) onConsumeSearch();
    }
  }, [initialSearch, onConsumeSearch]);

  const filtered = students.filter((s) => {
    const q = query.trim().toLowerCase();
    const matchesSearch =
      !q ||
      `${s.full_name} ${s.student_id} ${s.email}`.toLowerCase().includes(q);
    const matchesDep =
      department === 'All departments' || s.department === department;
    const matchesStatus = status === 'All statuses' || s.status === status;
    return matchesSearch && matchesDep && matchesStatus;
  });

  const openCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (student) => {
    setEditingId(student.id);
    setForm({
      full_name: student.full_name || '',
      email: student.email || '',
      mobile: student.mobile || '',
      department: student.department || 'Computer Science',
      semester: String(student.semester || '5'),
      division: student.division || 'A',
      password: ''
    });
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = { ...form };
      if (!payload.password) delete payload.password;
      await api(editingId ? `/api/students/${editingId}` : '/api/students', {
        method: editingId ? 'PUT' : 'POST',
        body: JSON.stringify(payload)
      });
      toast(
        editingId
          ? 'Student updated successfully'
          : 'Student created successfully'
      );
      await onRefreshStudents();
      closeModal();
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (student) => {
    if (!window.confirm('Delete this student and their profile? This cannot be undone.')) {
      return;
    }
    try {
      await api(`/api/students/${student.id}`, { method: 'DELETE' });
      await onRefreshStudents();
      toast('Student deleted successfully');
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">People directory</span>
          <h1 className="title">Students</h1>
          <p className="subtitle">
            Manage enrolment, profiles and face registration in one place.
          </p>
        </div>
        {canManage ? (
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            <Plus size={18} /> Add student
          </button>
        ) : null}
      </div>

      <section className="panel table-panel">
        <div className="table-head">
          <div className="filters">
            <div className="search">
              <Search size={16} />
              <input
                className="input"
                placeholder="Search students..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <select
              className="select"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
            >
              <option>All departments</option>
              <option>Computer Science</option>
              <option>Information Technology</option>
            </select>
            <select
              className="select"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option>All statuses</option>
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </div>

          <button
            type="button"
            className="btn btn-light"
            onClick={() =>
              downloadCsv(
                'students.csv',
                students,
                [
                  'student_id',
                  'full_name',
                  'email',
                  'department',
                  'semester',
                  'division',
                  'status'
                ],
                () => toast('No records are available to download.', true)
              )
            }
          >
            <Download size={18} /> Export
          </button>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Student</th>
                <th>Student ID</th>
                <th>Department</th>
                <th>Semester</th>
                <th>Face data</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((student) => (
                  <tr key={student.id}>
                    <td>
                      <div className="student-cell">
                        <span className="student-avatar">
                          {initials(student.full_name)}
                        </span>
                        <div className="student-meta">
                          <span>{student.full_name}</span>
                          <small className="muted">{student.email}</small>
                        </div>
                      </div>
                    </td>
                    <td>{student.student_id}</td>
                    <td>{student.department}</td>
                    <td>
                      Semester {student.semester} · {student.division}
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          student.face_registered ? 'active' : 'neutral'
                        }`}
                      >
                        {student.face_registered
                          ? 'Registered'
                          : 'Not registered'}
                      </span>
                    </td>
                    <td>
                      <span className="pill active">{student.status}</span>
                    </td>
                    <td>
                      {canManage ? (
                        <div className="page-actions">
                          <button
                            className="icon-btn"
                            type="button"
                            title="Edit student"
                            aria-label={`Edit ${student.full_name}`}
                            onClick={() => openEdit(student)}
                          >
                            <Edit3 size={16} />
                          </button>
                          <button
                            className="icon-btn"
                            type="button"
                            title="Delete student"
                            aria-label="Delete student"
                            onClick={() => handleDelete(student)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7}>
                    <div className="empty">No students match these filters.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={modalOpen}
        title={editingId ? 'Edit student' : 'Add student'}
        onClose={closeModal}
      >
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label>Full name</label>
              <input
                className="input"
                name="full_name"
                value={form.full_name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, full_name: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Email address</label>
              <input
                className="input"
                name="email"
                type="email"
                value={form.email}
                onChange={(e) =>
                  setForm((f) => ({ ...f, email: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Mobile number</label>
              <input
                className="input"
                name="mobile"
                value={form.mobile}
                onChange={(e) =>
                  setForm((f) => ({ ...f, mobile: e.target.value }))
                }
              />
            </div>
            <div className="form-field">
              <label>Department</label>
              <select
                className="select"
                name="department"
                value={form.department}
                onChange={(e) =>
                  setForm((f) => ({ ...f, department: e.target.value }))
                }
              >
                <option>Computer Science</option>
                <option>Information Technology</option>
              </select>
            </div>
            <div className="form-field">
              <label>Semester</label>
              <select
                className="select"
                name="semester"
                value={form.semester}
                onChange={(e) =>
                  setForm((f) => ({ ...f, semester: e.target.value }))
                }
              >
                <option value="1">1</option>
                <option value="3">3</option>
                <option value="5">5</option>
                <option value="7">7</option>
              </select>
            </div>
            <div className="form-field">
              <label>Division</label>
              <input
                className="input"
                name="division"
                value={form.division}
                onChange={(e) =>
                  setForm((f) => ({ ...f, division: e.target.value }))
                }
              />
            </div>
            <div className="form-field full">
              <label>Temporary password (minimum 12 characters)</label>
              <input
                className="input"
                name="password"
                type="password"
                minLength={12}
                autoComplete="new-password"
                value={form.password}
                onChange={(e) =>
                  setForm((f) => ({ ...f, password: e.target.value }))
                }
              />
            </div>
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={closeModal}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              {editingId ? 'Save changes' : 'Create student'}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
