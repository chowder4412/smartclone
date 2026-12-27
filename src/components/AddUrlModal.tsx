import React, { useState } from 'react';

interface AddUrlModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAdd: (formattedUrl: string) => void;
}

export const AddUrlModal: React.FC<AddUrlModalProps> = ({ isOpen, onClose, onAdd }) => {
  const [url, setUrl] = useState('https://');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed || trimmed === 'https://' || trimmed === 'http://') return;

    try {
      const parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      if (username.trim()) {
        parsed.username = username.trim();
        if (password) parsed.password = password;
      }
      onAdd(parsed.toString());
      setUrl('https://');
      setUsername('');
      setPassword('');
      onClose();
    } catch {
      onAdd(trimmed);
      onClose();
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window" style={{ width: 460 }}>
        <div className="modal-titlebar">
          <span>Add URL</span>
          <button
            type="button"
            onClick={onClose}
            style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 15 }}
          >
            ✕
          </button>
        </div>
        <form onSubmit={handleSubmit} style={{ padding: 18 }}>
          <div className="form-row">
            <label className="form-label">URL:</label>
            <input
              className="input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://example.com"
              autoFocus
            />
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '12px 0 8px' }}>
            Optional HTTP Basic Authentication:
          </div>
          <div className="form-row">
            <label className="form-label">Login:</label>
            <input
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="(optional)"
            />
          </div>
          <div className="form-row">
            <label className="form-label">Password:</label>
            <input
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="(optional)"
            />
          </div>
          <div className="modal-footer" style={{ padding: '12px 0 0' }}>
            <button type="submit" className="btn btn-primary">
              OK
            </button>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
