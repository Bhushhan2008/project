import React, { useEffect, useState } from 'react';
import {
  Clock,
  Copy,
  Edit3,
  KeyRound,
  Plus,
  Search,
  Trash2,
  UserRoundCheck,
  UserRoundPlus,
  UserRoundX
} from 'lucide-react';
import Modal from '../components/Modal';
import { useToast } from '../components/Toast';

const EMPTY_CREATE = {
  name: '',
  role: 'admin',
  department: 'Computer Science',
  semester: '5',
  division: 'A',
  mobile: ''
};

export default function UsersPage({ api }) {
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [provisioningTotal, setProvisioningTotal] = useState(0);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState(EMPTY_CREATE);
  const [creating, setCreating] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    id: '',
    name: '',
    email: '',
    is_active: true
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [credentialAccount, setCredentialAccount] = useState(null);
  const [provisionedAccounts, setProvisionedAccounts] = useState(null);

  const loadUsers = async (showToast = false) => {
    setLoading(true);
    try {
      const [userList, provStatus] = await Promise.all([
        api('/api/users'),
        api('/api/users/provisioning-status').catch(() => ({ total: 0 }))
      ]);
      setUsers(Array.isArray(userList) ? userList : []);
      setProvisioningTotal(Number(provStatus?.total || 0));
      if (showToast) toast('User list refreshed.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers(false);
  }, []);

  const visible = users.filter((u) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || `${u.name} ${u.email}`.toLowerCase().includes(q);
    const matchesRole = !roleFilter || u.role === roleFilter;
    const matchesStatus =
      !statusFilter || String(u.is_active) === statusFilter;
    return matchesSearch && matchesRole && matchesStatus;
  });

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const account = await api('/api/users', {
        method: 'POST',
        body: JSON.stringify(createForm)
      });
      await loadUsers(false);
      setCreateOpen(false);
      setCreateForm(EMPTY_CREATE);
      setCredentialAccount(account);
      toast('Account created. Copy the temporary credentials now.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setCreating(false);
    }
  };

  const openEdit = (user) => {
    setEditForm({
      id: user.id,
      name: user.name,
      email: user.email,
      is_active: Boolean(user.is_active)
    });
    setEditOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSavingEdit(true);
    try {
      await api(`/api/users/${editForm.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editForm.name,
          email: editForm.email,
          is_active: editForm.is_active
        })
      });
      await loadUsers(false);
      setEditOpen(false);
      toast('User details updated.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      setSavingEdit(false);
    }
  };

  const handleResetPassword = async (user) => {
    if (!window.confirm(`Reset the password for ${user.name}?`)) return;
    try {
      const credentials = await api(`/api/users/${user.id}/reset-password`, {
        method: 'POST',
        body: '{}'
      });
      await loadUsers(false);
      setCredentialAccount({ ...user, ...credentials });
      toast('Password reset. Copy the temporary password now.');
    } catch (err) {
      toast(err.message, true);
    }
  };

  const handleToggleActive = async (user) => {
    const nextStatus = !user.is_active;
    if (
      !window.confirm(
        `${nextStatus ? 'Activate' : 'Deactivate'} ${user.name}'s account?`
      )
    ) {
      return;
    }
    try {
      await api(`/api/users/${user.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: nextStatus })
      });
      await loadUsers(false);
      toast(`Account ${nextStatus ? 'activated' : 'deactivated'}.`);
    } catch (err) {
      toast(err.message, true);
    }
  };

  const handleDelete = async (user) => {
    if (
      !window.confirm(
        `Delete ${user.name}'s account? Attendance history is preserved and may prevent deleting linked student accounts.`
      )
    ) {
      return;
    }
    try {
      await api(`/api/users/${user.id}`, { method: 'DELETE' });
      await loadUsers(false);
      toast('User account deleted.');
    } catch (err) {
      toast(err.message, true);
    }
  };

  const handleProvision = async () => {
    if (
      !window.confirm(
        `Create login accounts for ${provisioningTotal} unlinked student/faculty profiles?`
      )
    ) {
      return;
    }
    try {
      const result = await api('/api/users/provision-existing', {
        method: 'POST',
        body: '{}'
      });
      await loadUsers(false);
      if (result.accounts?.length) {
        setProvisionedAccounts(result.accounts);
      } else {
        toast('There are no unlinked profiles to provision.');
      }
      toast(`${result.created} missing accounts provisioned.`);
    } catch (err) {
      toast(err.message, true);
    }
  };

  const copyText = async (text, successMessage) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(successMessage);
    } catch {
      toast('Clipboard access is unavailable. Copy the values above.', true);
    }
  };

  const isStudentRole = createForm.role === 'student';
  const hasDepartment = createForm.role !== 'admin';

  return (
    <>
      <div className="welcome">
        <div>
          <span className="eyebrow">Administration</span>
          <h1 className="title">User Management</h1>
          <p className="subtitle">
            Create accounts and manage access for administrators, faculty and
            students.
          </p>
        </div>
        <div className="page-actions">
          {provisioningTotal > 0 ? (
            <button
              type="button"
              className="btn btn-light"
              onClick={handleProvision}
            >
              <UserRoundPlus size={18} /> Provision {provisioningTotal} missing
              logins
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={18} /> Create account
          </button>
        </div>
      </div>

      <section className="panel table-panel">
        <div className="table-head">
          <div className="filters">
            <div className="search">
              <Search size={16} />
              <input
                className="input"
                type="search"
                placeholder="Search name or email"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              className="select"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="">All roles</option>
              <option value="admin">Admin</option>
              <option value="faculty">Faculty</option>
              <option value="student">Student</option>
            </select>
            <select
              className="select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </div>
          <button
            type="button"
            className="btn btn-light"
            disabled={loading}
            onClick={() => loadUsers(true)}
          >
            <Clock size={18} /> Refresh
          </button>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>First login</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6}>
                    <div className="empty">Loading users…</div>
                  </td>
                </tr>
              ) : visible.length ? (
                visible.map((u) => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td>
                      <span className="pill neutral">{u.role}</span>
                    </td>
                    <td>
                      <span
                        className={`pill ${u.is_active ? 'active' : 'absent'}`}
                      >
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      {u.must_change_password
                        ? 'Password change required'
                        : 'Complete'}
                    </td>
                    <td>
                      <div className="page-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Edit user"
                          aria-label={`Edit ${u.name}`}
                          onClick={() => openEdit(u)}
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Reset password"
                          aria-label={`Reset password for ${u.name}`}
                          onClick={() => handleResetPassword(u)}
                        >
                          <KeyRound size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title={
                            u.is_active ? 'Deactivate user' : 'Activate user'
                          }
                          aria-label={`${
                            u.is_active ? 'Deactivate' : 'Activate'
                          } ${u.name}`}
                          onClick={() => handleToggleActive(u)}
                        >
                          {u.is_active ? (
                            <UserRoundX size={16} />
                          ) : (
                            <UserRoundCheck size={16} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Delete user"
                          aria-label={`Delete ${u.name}`}
                          onClick={() => handleDelete(u)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={6}>
                    <div className="empty">
                      No user accounts match these filters.
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <Modal
        open={createOpen}
        title="Create account"
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreate}>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="new-user-name">Full name</label>
              <input
                className="input"
                id="new-user-name"
                maxLength={140}
                value={createForm.name}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, name: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="new-user-role">Role</label>
              <select
                className="select"
                id="new-user-role"
                value={createForm.role}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, role: e.target.value }))
                }
              >
                <option value="admin">Admin</option>
                <option value="faculty">Faculty</option>
                <option value="student">Student</option>
              </select>
            </div>
            {hasDepartment ? (
              <div className="form-field">
                <label htmlFor="new-user-department">Department</label>
                <select
                  className="select"
                  id="new-user-department"
                  value={createForm.department}
                  onChange={(e) =>
                    setCreateForm((f) => ({ ...f, department: e.target.value }))
                  }
                >
                  <option>Computer Science</option>
                  <option>Information Technology</option>
                </select>
              </div>
            ) : null}
            {isStudentRole ? (
              <>
                <div className="form-field">
                  <label htmlFor="new-user-semester">Semester</label>
                  <select
                    className="select"
                    id="new-user-semester"
                    value={createForm.semester}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, semester: e.target.value }))
                    }
                  >
                    {Array.from({ length: 8 }, (_, idx) => (
                      <option key={idx + 1} value={String(idx + 1)}>
                        {idx + 1}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label htmlFor="new-user-division">Division</label>
                  <input
                    className="input"
                    id="new-user-division"
                    maxLength={10}
                    value={createForm.division}
                    onChange={(e) =>
                      setCreateForm((f) => ({ ...f, division: e.target.value }))
                    }
                  />
                </div>
              </>
            ) : null}
            <div className="form-field">
              <label htmlFor="new-user-mobile">Mobile</label>
              <input
                className="input"
                id="new-user-mobile"
                maxLength={30}
                value={createForm.mobile}
                onChange={(e) =>
                  setCreateForm((f) => ({ ...f, mobile: e.target.value }))
                }
              />
            </div>
          </div>
          <p className="muted" style={{ marginTop: 12 }}>
            An email ID and unique temporary password will be generated
            automatically.
          </p>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={creating}
            >
              Create account
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={editOpen}
        title="Edit account"
        onClose={() => setEditOpen(false)}
      >
        <form onSubmit={handleSaveEdit}>
          <div className="form-grid">
            <div className="form-field">
              <label htmlFor="edit-user-name">Name</label>
              <input
                className="input"
                id="edit-user-name"
                maxLength={140}
                value={editForm.name}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, name: e.target.value }))
                }
                required
              />
            </div>
            <div className="form-field">
              <label htmlFor="edit-user-email">Email</label>
              <input
                className="input"
                id="edit-user-email"
                type="email"
                maxLength={160}
                value={editForm.email}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, email: e.target.value }))
                }
                required
              />
            </div>
            <label className="setting-row form-field full">
              <span>
                <strong>Active account</strong>
                <small className="muted">
                  Inactive users cannot sign in.
                </small>
              </span>
              <input
                type="checkbox"
                checked={editForm.is_active}
                onChange={(e) =>
                  setEditForm((f) => ({ ...f, is_active: e.target.checked }))
                }
              />
            </label>
          </div>
          <div className="modal-actions">
            <button
              type="button"
              className="btn btn-light"
              onClick={() => setEditOpen(false)}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={savingEdit}
            >
              Save changes
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(credentialAccount)}
        title="Account created"
        onClose={() => setCredentialAccount(null)}
      >
        {credentialAccount ? (
          <>
            <p className="muted">
              Copy these temporary credentials now. The password will not be
              shown again.
            </p>
            <div className="form-stack">
              <div className="form-field">
                <label>Email</label>
                <input
                  className="input"
                  readOnly
                  value={credentialAccount.email || ''}
                />
              </div>
              <div className="form-field">
                <label>Temporary password</label>
                <input
                  className="input"
                  readOnly
                  value={credentialAccount.temporary_password || ''}
                />
              </div>
            </div>
            <p className="notice">
              The user must change this password at first sign-in.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() =>
                  copyText(
                    `Email: ${credentialAccount.email}\nTemporary password: ${credentialAccount.temporary_password}`,
                    'Credentials copied'
                  )
                }
              >
                <Copy size={18} /> Copy credentials
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setCredentialAccount(null)}
              >
                Done
              </button>
            </div>
          </>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(provisionedAccounts)}
        title="Legacy login accounts created"
        onClose={() => setProvisionedAccounts(null)}
      >
        {provisionedAccounts ? (
          <>
            <p className="notice">
              Copy these generated passwords now. They are shown only once and
              must be changed at first sign-in.
            </p>
            <div className="table-panel table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Email</th>
                    <th>Temporary password</th>
                  </tr>
                </thead>
                <tbody>
                  {provisionedAccounts.map((acc, idx) => (
                    <tr key={acc.email || idx}>
                      <td>{acc.name}</td>
                      <td>{acc.role}</td>
                      <td>{acc.email}</td>
                      <td>{acc.temporary_password}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() =>
                  copyText(
                    provisionedAccounts
                      .map(
                        (a) =>
                          `${a.name} (${a.role})\n${a.email}\n${a.temporary_password}`
                      )
                      .join('\n\n'),
                    'Provisioned credentials copied'
                  )
                }
              >
                <Copy size={18} /> Copy all
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setProvisionedAccounts(null)}
              >
                Done
              </button>
            </div>
          </>
        ) : null}
      </Modal>
    </>
  );
}
