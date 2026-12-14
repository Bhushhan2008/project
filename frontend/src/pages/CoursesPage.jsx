import React, { useEffect, useState } from 'react';
import { Download, Plus, Search, Trash2 } from 'lucide-react';
import Modal from '../components/Modal';
import { downloadCsv } from '../api';
import { useToast } from '../components/Toast';

const EMPTY_FORM = {
  name: '',
  code: '',
  department: 'Computer Science',
  semester: '5',
  faculty: 'Unassigned'
};

export default function CoursesPage({
  user,
  subjects,
  faculty,
  onRefreshSubjects,
  initialSearch = '',
  onConsumeSearch,
  api
}) {
  const toast = useToast();
  const canManage = ['admin', 'faculty'].includes(user?.role);
  const [query, setQuery] = useState(initialSearch);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialSearch) {
      setQuery(initialSearch);
      if (onConsumeSearch) onConsumeSearch();
    }
  }, [initialSearch, onConsumeSearch]);

  const filtered = subjects.filter((s) => {
    const q = query.trim().toLowerCase();
    return (
      !q || `${s.name} ${s.code} ${s.department}`.toLowerCase().includes(q)
    );
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api('/api/subjects', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      await onRefreshSubjects();
      setModalOpen(false);
      setForm(EMPTY_FORM);
      toast('Course added successfully');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (course) => {
    if (!window.confirm('Delete this course?')) return;
    try {
      await api(`/api/subjects/${course.id}`, { method: 'DELETE' });
      await onRefreshSubjects();
      toast('Course deleted successfully');
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Academic catalogue</span>
          <h1 className="title">Course management</h1>
          <p className="subtitle">
            Create courses and assign them to faculty members.
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setModalOpen(true)}
          >
            <Plus size={18} /> Add course
          </button>
        ) : null}
      </div>

      <section className="panel table-panel">
        <div className="table-head">
          <div className="search">
            <Search size={16} />
            <input
              className="input"
              placeholder="Search courses..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-light"
            onClick={() =>
              downloadCsv(
                'courses.csv',
                subjects,
                ['code', 'name', 'department', 'semester', 'faculty', 'status'],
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
                <th>Course ID</th>
                <th>Course name</th>
                <th>Code</th>
                <th>Department</th>
                <th>Semester</th>
                <th>Assigned faculty</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((s) => (
                  <tr key={s.id}>
                    <td>CRS-{String(s.id).padStart(3, '0')}</td>
                    <td>
                      <strong>{s.name}</strong>
                    </td>
                    <td>{s.code}</td>
                    <td>{s.department}</td>
                    <td>{s.semester}</td>
                    <td>{s.faculty || 'Unassigned'}</td>
                    <td>
                      <span className="pill active">{s.status || 'Active'}</span>
                    </td>
                    <td>
                      {canManage ? (
                        <button
                          type="button"
                          className="icon-btn"
                          title="Delete course"
                          aria-label="Delete course"
                          onClick={() => handleDelete(s)}
                        >
                          <Trash2 size={16} />
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">No matching courses found.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={modalOpen}
        title="Add course"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label>Course name</label>
              <input
                className="input"
                name="name"
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Course code</label>
              <input
                className="input"
                name="code"
                value={form.code}
                onChange={(e) =>
                  setForm((f) => ({ ...f, code: e.target.value }))
                }
                required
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
              <input
                className="input"
                name="semester"
                type="number"
                min={1}
                max={8}
                value={form.semester}
                onChange={(e) =>
                  setForm((f) => ({ ...f, semester: e.target.value }))
                }
              />
            </div>
            <div className="form-field full">
              <label>Assigned faculty</label>
              <select
                className="select"
                name="faculty"
                value={form.faculty}
                onChange={(e) =>
                  setForm((f) => ({ ...f, faculty: e.target.value }))
                }
              >
                <option>Unassigned</option>
                {faculty.map((f) => (
                  <option key={f.id || f.name} value={f.name}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              Save course
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
