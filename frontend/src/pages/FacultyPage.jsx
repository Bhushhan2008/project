import React, { useEffect, useState } from 'react';
import { Download, Plus, Search, Trash2 } from 'lucide-react';
import Modal from '../components/Modal';
import { downloadCsv, initials } from '../api';
import { useToast } from '../components/Toast';

const EMPTY_FORM = {
  name: '',
  email: '',
  mobile: '',
  department: 'Computer Science',
  password: ''
};

export default function FacultyPage({
  faculty,
  onRefreshFaculty,
  initialSearch = '',
  onConsumeSearch,
  api
}) {
  const toast = useToast();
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

  const filtered = faculty.filter((f) => {
    const q = query.trim().toLowerCase();
    return (
      !q ||
      `${f.name} ${f.email} ${f.faculty_id} ${f.department}`
        .toLowerCase()
        .includes(q)
    );
  });

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = { ...form };
      if (!payload.password) delete payload.password;
      await api('/api/faculty', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      await onRefreshFaculty();
      setModalOpen(false);
      setForm(EMPTY_FORM);
      toast('Faculty added successfully');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm('Delete this faculty member?')) return;
    try {
      await api(`/api/faculty/${item.id}`, { method: 'DELETE' });
      await onRefreshFaculty();
      toast('Faculty deleted successfully');
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">People directory</span>
          <h1 className="title">Faculty management</h1>
          <p className="subtitle">
            Manage faculty profiles and their assigned courses.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => setModalOpen(true)}
        >
          <Plus size={18} /> Add faculty
        </button>
      </div>

      <section className="panel table-panel">
        <div className="table-head">
          <div className="search">
            <Search size={16} />
            <input
              className="input"
              placeholder="Search faculty..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn-light"
            onClick={() =>
              downloadCsv(
                'faculty.csv',
                faculty,
                [
                  'faculty_id',
                  'name',
                  'email',
                  'mobile',
                  'department',
                  'subject',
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
                <th>Faculty ID</th>
                <th>Faculty name</th>
                <th>Email</th>
                <th>Mobile</th>
                <th>Department</th>
                <th>Assigned course</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.length ? (
                filtered.map((f) => (
                  <tr key={f.id}>
                    <td>{f.faculty_id}</td>
                    <td>
                      <div className="student-cell">
                        <span className="student-avatar">
                          {initials(f.name)}
                        </span>
                        {f.name}
                      </div>
                    </td>
                    <td>{f.email}</td>
                    <td>{f.mobile || '—'}</td>
                    <td>{f.department}</td>
                    <td>{f.subject || 'Unassigned'}</td>
                    <td>
                      <span className="pill active">{f.status}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Delete faculty"
                        aria-label="Delete faculty"
                        onClick={() => handleDelete(f)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={8}>
                    <div className="empty">No matching faculty members.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={modalOpen}
        title="Add faculty"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label>Faculty name</label>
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
              <label>Email</label>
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
              onClick={() => setModalOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={submitting}
            >
              Save faculty
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
