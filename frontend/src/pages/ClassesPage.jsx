import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import Modal from '../components/Modal';
import { useToast } from '../components/Toast';

export default function ClassesPage({
  classes,
  subjects,
  onRefreshClasses,
  api
}) {
  const toast = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    name: '',
    department: 'Computer Science',
    semester: '5',
    division: 'A',
    subject: subjects[0]?.name || '',
    faculty: ''
  });
  const [submitting, setSubmitting] = useState(false);

  const openModal = () => {
    setForm({
      name: '',
      department: 'Computer Science',
      semester: '5',
      division: 'A',
      subject: subjects[0]?.name || '',
      faculty: ''
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api('/api/classes', {
        method: 'POST',
        body: JSON.stringify(form)
      });
      await onRefreshClasses();
      setModalOpen(false);
      toast('Class assignment added successfully');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (item) => {
    if (
      !window.confirm(
        'Remove this class assignment? Existing attendance history will be kept.'
      )
    ) {
      return;
    }
    try {
      await api(`/api/classes/${item.id}`, { method: 'DELETE' });
      await onRefreshClasses();
      toast('Class assignment removed. Attendance history was preserved.');
    } catch (err) {
      toast(err.message, true);
    }
  };

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Academic schedule</span>
          <h1 className="title">Classes</h1>
          <p className="subtitle">
            Manage class, course and faculty assignments.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={openModal}
        >
          <Plus size={18} /> Add class
        </button>
      </div>

      <section className="panel table-panel">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Class</th>
                <th>Department</th>
                <th>Semester</th>
                <th>Division</th>
                <th>Course</th>
                <th>Faculty</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {classes.length ? (
                classes.map((item) => (
                  <tr key={item.id}>
                    <td>{item.name}</td>
                    <td>{item.department}</td>
                    <td>{item.semester}</td>
                    <td>{item.division}</td>
                    <td>{item.subject}</td>
                    <td>{item.faculty || 'Unassigned'}</td>
                    <td>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Remove class"
                        aria-label={`Remove ${item.name} assignment`}
                        onClick={() => handleDelete(item)}
                      >
                        <Trash2 size={16} />
                      </button>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={7}>
                    <div className="empty">No class schedules are available.</div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={modalOpen}
        title="Add class assignment"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="class-name">Class name</label>
              <input
                className="input"
                id="class-name"
                maxLength={80}
                placeholder="e.g. CSE 5A"
                value={form.name}
                onChange={(e) =>
                  setForm((f) => ({ ...f, name: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="class-department">Department</label>
              <select
                className="select"
                id="class-department"
                value={form.department}
                onChange={(e) =>
                  setForm((f) => ({ ...f, department: e.target.value }))
                }
                required
              >
                <option>Computer Science</option>
                <option>Information Technology</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="class-semester">Semester</label>
              <select
                className="select"
                id="class-semester"
                value={form.semester}
                onChange={(e) =>
                  setForm((f) => ({ ...f, semester: e.target.value }))
                }
                required
              >
                {Array.from({ length: 8 }, (_, idx) => (
                  <option key={idx + 1} value={String(idx + 1)}>
                    {idx + 1}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="class-division">Division</label>
              <input
                className="input"
                id="class-division"
                maxLength={10}
                value={form.division}
                onChange={(e) =>
                  setForm((f) => ({ ...f, division: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="class-subject">Course</label>
              <select
                className="select"
                id="class-subject"
                value={form.subject}
                onChange={(e) =>
                  setForm((f) => ({ ...f, subject: e.target.value }))
                }
                required
              >
                {subjects.map((s) => (
                  <option key={s.id || s.name} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="class-faculty">Faculty</label>
              <input
                className="input"
                id="class-faculty"
                maxLength={120}
                placeholder="Unassigned"
                value={form.faculty}
                onChange={(e) =>
                  setForm((f) => ({ ...f, faculty: e.target.value }))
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
              disabled={!subjects.length || submitting}
            >
              <Plus size={18} /> Save class
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
