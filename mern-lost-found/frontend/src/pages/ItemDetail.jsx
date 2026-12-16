import { useEffect, useState } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import Toast from '../components/Toast';

export default function ItemDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [item, setItem] = useState(null);
  const [proof, setProof] = useState('');
  const [toast, setToast] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .get(`/items/${id}`)
      .then((res) => setItem(res.data))
      .catch(() => setToast('Item not found'))
      .finally(() => setLoading(false));
  }, [id]);

  const claim = async () => {
    if (!proof.trim()) return setToast('Enter proof of ownership');
    try {
      await api.post('/claims', { itemId: id, proof });
      setToast('Claim submitted');
      const res = await api.get(`/items/${id}`);
      setItem(res.data);
      setProof('');
    } catch (err) {
      setToast(err.response?.data?.message || 'Claim failed');
    }
  };

  const archiveItem = async () => {
    if (!window.confirm('Archive this item? It will be hidden from browse but kept in the system.')) return;
    setBusy(true);
    try {
      await api.patch(`/items/${id}/archive`);
      setToast('Item archived');
      setTimeout(() => navigate('/browse'), 800);
    } catch (err) {
      setToast(err.response?.data?.message || 'Archive failed');
    } finally {
      setBusy(false);
    }
  };

  const deleteItem = async () => {
    if (
      !window.confirm(
        'Permanently delete this item? Related claims and notifications will also be removed. This cannot be undone.'
      )
    )
      return;
    setBusy(true);
    try {
      await api.delete(`/items/${id}`);
      setToast('Item deleted');
      setTimeout(() => navigate('/browse'), 800);
    } catch (err) {
      setToast(err.response?.data?.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="wrap muted">Loading…</div>;
  if (!item) return <div className="wrap">Item not found. <Link to="/browse">Back</Link></div>;

  const isOwner = user && String(item.postedBy?._id || item.postedBy) === String(user.id || user._id);
  const isAdmin = user?.role === 'admin';
  const canClaim =
    user &&
    !isOwner &&
    item.type === 'found' &&
    item.status !== 'returned' &&
    item.status !== 'archived' &&
    user.role !== 'admin';

  // Owner: open items only. Admin: any non-archived (or any for delete)
  const canArchive =
    user &&
    item.status !== 'archived' &&
    ((isOwner && item.status === 'open') || isAdmin);
  const canDelete =
    user && ((isOwner && item.status === 'open') || isAdmin);

  return (
    <div className="wrap">
      <Link to="/browse" className="muted">← Back to browse</Link>
      <div className="detail">
        <div className="panel">
          <div className="pic">
            {item.photo ? <img src={item.photo} alt="" /> : <span style={{ fontSize: 72 }}>📦</span>}
          </div>
          <h2>{item.title}</h2>
          <div style={{ marginBottom: 12 }}>
            <span className={`tag ${item.type === 'lost' ? 'lost' : ''}`}>{item.type}</span>{' '}
            <span className="tag mut">{item.status?.replace('_', ' ')}</span>
          </div>
          <p>{item.description}</p>
          <table className="meta-table">
            <tbody>
              <tr><th>Category</th><td>{item.category}</td></tr>
              <tr><th>Location</th><td>{item.location}</td></tr>
              <tr><th>Date</th><td>{new Date(item.date).toLocaleDateString()}</td></tr>
              <tr><th>Posted by</th><td>{item.postedBy?.name || '—'}</td></tr>
            </tbody>
          </table>
        </div>
        <div>
          <div className="panel">
            {isOwner && <p className="note">You posted this item.</p>}
            {item.type === 'lost' && !isOwner && (
              <p className="note">This is a lost report. If you found it, post it as Found.</p>
            )}
            {item.status === 'returned' && <p className="note">Item has been returned.</p>}
            {item.status === 'archived' && <p className="note">This item has been archived and is hidden from browse.</p>}
            {canClaim && (
              <>
                <h3 style={{ marginTop: 0 }}>Claim this item</h3>
                <textarea
                  className="field"
                  rows={3}
                  placeholder="Describe unique marks or contents as proof"
                  value={proof}
                  onChange={(e) => setProof(e.target.value)}
                />
                <button className="btn" style={{ marginTop: 10 }} onClick={claim}>
                  Submit claim
                </button>
              </>
            )}
            {!user && item.type === 'found' && item.status !== 'returned' && item.status !== 'archived' && (
              <p className="note">
                <Link to="/login">Sign in</Link> to claim this item.
              </p>
            )}

            {(canArchive || canDelete) && (
              <div className="manage">
                <h3 style={{ marginTop: 16, marginBottom: 8 }}>Manage listing</h3>
                <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
                  {isAdmin && !isOwner
                    ? 'Admin controls: archive hides the item; delete removes it permanently.'
                    : 'Archive hides this listing. Delete removes it permanently.'}
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {canArchive && (
                    <button className="btn secondary" disabled={busy} onClick={archiveItem}>
                      Archive
                    </button>
                  )}
                  {canDelete && (
                    <button className="btn red" disabled={busy} onClick={deleteItem}>
                      Delete permanently
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <Toast message={toast} onClose={() => setToast('')} />
      <style>{`
        .detail { display:grid; grid-template-columns:1.2fr .8fr; gap:18px; margin-top:16px; }
        .pic { height:220px; border-radius:12px; background:#eef4fb; display:grid; place-items:center; overflow:hidden; margin-bottom:14px; }
        .pic img { width:100%; height:100%; object-fit:cover; }
        .meta-table { width:100%; border-collapse:collapse; font-size:14px; }
        .meta-table th { text-align:left; color:var(--muted); font-weight:600; padding:8px 0; width:110px; }
        .meta-table td { padding:8px 0; }
        .note { background:#dbeafe; color:#1d4ed8; padding:12px; border-radius:10px; margin:0; }
        .manage { border-top:1px solid var(--line); margin-top:16px; padding-top:4px; }
        .btn.red { background:#dc2626; color:#fff; border:none; }
        .btn.red:hover { background:#b91c1c; }
        .btn.red:disabled, .btn.secondary:disabled { opacity:.6; cursor:not-allowed; }
        @media(max-width:700px) { .detail { grid-template-columns:1fr; } }
      `}</style>
    </div>
  );
}
