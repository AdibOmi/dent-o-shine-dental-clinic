import { useCallback, useEffect, useState } from 'react';
import { Check, Eye, EyeOff, LogOut, Phone, RefreshCw, Trash2 } from 'lucide-react';
import { Logo } from '../components/shared';
import { Stars } from '../components/Testimonials';

const fmtDate = (iso) =>
  new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', dateStyle: 'medium', timeStyle: 'short' });

/** Calls the admin API. The session lives in an HttpOnly cookie, so no password is kept in the browser. */
async function api(path, body) {
  const res = await fetch(`/api/admin/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'server');
  return data;
}

const ERRORS = {
  unauthorized: 'Wrong password.',
  expired: 'You were logged out after a period of inactivity. Please log in again.',
  'too-many': 'Too many attempts. Please wait 15 minutes and try again.',
  'not-configured': 'ADMIN_PASSWORD is not set in the Cloudflare Pages project yet.',
  server: 'Could not reach the server. Check your internet and try again.',
};

const RESET_ERRORS = {
  'wrong-recovery-key': 'That recovery key is not correct.',
  'weak-password': 'Use at least 8 characters for the new password.',
  'same-password': 'That is already your password. Go back and log in with it.',
  'too-many': 'Too many attempts. Please wait an hour and try again.',
  'recovery-not-configured': 'ADMIN_RECOVERY_KEY is not set in the Cloudflare Pages project yet.',
};

export default function AdminApp() {
  // null = checking for an existing session, false = logged out, array = logged in
  const [reviews, setReviews] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const handleError = (e, loggedIn) => {
    if (e.message === 'unauthorized' && loggedIn) {
      setReviews(false);
      setError(ERRORS.expired);
    } else {
      setError(ERRORS[e.message] || ERRORS.server);
    }
  };

  const refresh = useCallback(async (loggedIn = true) => {
    setBusy('load');
    try {
      setReviews(await api('reviews'));
      setError('');
    } catch (e) {
      if (loggedIn) handleError(e, true);
      else {
        setReviews(false);
        if (e.message !== 'unauthorized') setError(ERRORS[e.message] || ERRORS.server);
      }
    }
    setBusy('');
  }, []);

  // Resume an existing session (cookie) on page load
  useEffect(() => {
    refresh(false);
  }, [refresh]);

  const login = async (password) => {
    setError('');
    setBusy('login');
    try {
      await api('login', { password });
      setBusy('');
      await refresh();
    } catch (e) {
      handleError(e, false);
      setBusy('');
    }
  };

  const act = async (action, review) => {
    if (action === 'delete' && !window.confirm(`Delete the review from ${review.name}? This cannot be undone.`)) return;
    setBusy(review.id);
    try {
      await api('reviews', { action, id: review.id });
      setReviews(await api('reviews'));
    } catch (e) {
      handleError(e, true);
    }
    setBusy('');
  };

  const logout = async () => {
    try {
      await api('logout', {});
    } catch {
      /* the cookie expires on its own anyway */
    }
    setError('');
    setReviews(false);
  };

  if (reviews === null) return <div className="admin-login" aria-busy="true" />;
  if (!reviews) return <Login onSubmit={login} error={error} busy={busy === 'login'} />;

  const pending = reviews.filter((r) => r.status !== 'approved');
  const approved = reviews.filter((r) => r.status === 'approved');

  return (
    <div className="admin">
      <header className="admin-head">
        <div className="admin-brand">
          <Logo size={32} />
          <strong>Patient reviews</strong>
        </div>
        <div className="admin-tools">
          <button className="btn btn-light btn-sm" onClick={() => refresh()} disabled={busy === 'load'}>
            <RefreshCw size={16} /> Refresh
          </button>
          <button className="btn btn-light btn-sm" onClick={logout}>
            <LogOut size={16} /> Log out
          </button>
        </div>
      </header>

      {error && <p className="form-error">{error}</p>}

      <Group title="Waiting for approval" empty="No new reviews." items={pending} busy={busy}>
        {(r) => (
          <>
            <button className="btn btn-primary btn-sm" onClick={() => act('approve', r)}>
              <Check size={16} /> Approve
            </button>
            <button className="btn btn-light btn-sm danger" onClick={() => act('delete', r)}>
              <Trash2 size={16} /> Delete
            </button>
          </>
        )}
      </Group>

      <Group title="Shown on the website" empty="No approved reviews yet." items={approved} busy={busy}>
        {(r) => (
          <>
            <button className="btn btn-light btn-sm" onClick={() => act('unpublish', r)}>
              <EyeOff size={16} /> Hide
            </button>
            <button className="btn btn-light btn-sm danger" onClick={() => act('delete', r)}>
              <Trash2 size={16} /> Delete
            </button>
          </>
        )}
      </Group>
    </div>
  );
}

function Group({ title, empty, items, busy, children }) {
  return (
    <section className="admin-group">
      <h2>
        {title} <span className="admin-badge">{items.length}</span>
      </h2>
      {items.length === 0 && <p className="admin-empty">{empty}</p>}
      {items.map((r) => (
        <article key={r.id} className={`admin-card ${busy === r.id ? 'busy' : ''}`}>
          <div className="admin-meta">
            <strong>{r.name}</strong>
            <a href={`tel:${r.phone}`}>
              <Phone size={14} /> {r.phone}
            </a>
            <small>{fmtDate(r.createdAt)}</small>
          </div>
          {r.rating && <Stars rating={r.rating} size={16} />}
          {r.text ? <p>{r.text}</p> : <p className="admin-empty">(Stars only, no written review)</p>}
          <div className="admin-actions">{children(r)}</div>
        </article>
      ))}
    </section>
  );
}

function Login({ onSubmit, error, busy }) {
  const [value, setValue] = useState('');
  const [resetting, setResetting] = useState(false);

  if (resetting)
    return (
      <Reset
        onDone={(p) => {
          setResetting(false);
          onSubmit(p);
        }}
        onCancel={() => setResetting(false)}
      />
    );

  return (
    <div className="admin-login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value) onSubmit(value);
        }}
      >
        <Logo size={44} />
        <h1>Dent-O-Shine reviews</h1>
        <PasswordInput
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Admin password"
          autoComplete="current-password"
          autoFocus
        />
        {error && <p className="form-error">{error}</p>}
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Checking…' : 'Log in'}
        </button>
        <button type="button" className="admin-link" onClick={() => setResetting(true)}>
          Forgot password?
        </button>
      </form>
    </div>
  );
}

async function resetRequest(body) {
  const res = await fetch('/api/admin/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'server');
}

function Reset({ onDone, onCancel }) {
  const [key, setKey] = useState('');
  const [keyOk, setKeyOk] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (body, then) => {
    setError('');
    setBusy(true);
    try {
      await resetRequest(body);
      then();
    } catch (err) {
      if (err.message === 'wrong-recovery-key') setKeyOk(false);
      setError(RESET_ERRORS[err.message] || ERRORS.server);
    }
    setBusy(false);
  };

  const checkKey = (e) => {
    e.preventDefault();
    if (key.trim()) run({ recoveryKey: key }, () => setKeyOk(true));
  };

  const save = (e) => {
    e.preventDefault();
    if (password.length < 8) return setError(RESET_ERRORS['weak-password']);
    if (password !== confirm) return setError('The two passwords do not match.');
    run({ recoveryKey: key, password }, () => onDone(password));
  };

  return (
    <div className="admin-login">
      {keyOk ? (
        <form onSubmit={save} key="password">
          <Logo size={44} />
          <h1>Choose a new password</h1>
          <p className="admin-hint">Recovery key accepted. Use at least 8 characters.</p>
          <PasswordInput
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="New password"
            autoComplete="new-password"
            required
            autoFocus
          />
          <PasswordInput
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Type it again"
            autoComplete="new-password"
            required
          />
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save new password'}
          </button>
          <button type="button" className="admin-link" onClick={onCancel}>
            Back to log in
          </button>
        </form>
      ) : (
        <form onSubmit={checkKey} key="key">
          <Logo size={44} />
          <h1>Reset password</h1>
          <p className="admin-hint">Enter the recovery key you were given when the site was set up.</p>
          <input
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="Recovery key"
            autoComplete="off"
            spellCheck={false}
            required
            autoFocus
          />
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
          <button type="button" className="admin-link" onClick={onCancel}>
            Back to log in
          </button>
        </form>
      )}
    </div>
  );
}

function PasswordInput(props) {
  const [show, setShow] = useState(false);
  return (
    <div className="pw-field">
      <input {...props} type={show ? 'text' : 'password'} />
      <button
        type="button"
        onClick={() => setShow(!show)}
        aria-label={show ? 'Hide password' : 'Show password'}
        aria-pressed={show}
        title={show ? 'Hide password' : 'Show password'}
      >
        {show ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
