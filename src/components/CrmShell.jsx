'use client';

import { useEffect, useState } from 'react';

export default function CrmShell({ initialAuthenticated = false }) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    if (window.__proactionAppBooted) return;
    window.__proactionAppBooted = true;
    import(/* webpackIgnore: true */ '/app.js').catch((err) => {
      console.error('Failed to boot CRM frontend:', err);
    });
  }, [mounted]);

  if (!mounted) {
    return null;
  }

  return (
    <>
      {/* Auth Screen (Shown when not logged in) */}
      <div id="authScreen" className={`auth-screen ${initialAuthenticated ? 'hidden' : ''}`}>
        <div className="auth-card">
          <div className="auth-brand">
            <div className="brand-mark">
              <i className="fi fi-sr-home" />
            </div>
            <div>
              <div className="brand-name" style={{ color: 'var(--text)', fontSize: '18px' }}>
                ProAction Properties
              </div>
              <div className="brand-sub" style={{ color: 'var(--text-muted)' }}>
                Short-Sale Pipeline &amp; Checklist CRM
              </div>
            </div>
          </div>

          <div id="authNotice" className="auth-notice hidden" />
          <div id="authError" className="auth-error hidden" />
          <div id="authSuccess" className="auth-success hidden" />

          <div className="auth-tabs" id="authTabs">
            <button className="auth-tab active" id="tabLoginBtn" type="button">
              Sign In
            </button>
            <button className="auth-tab" id="tabPasskeyBtn" type="button">
              Access Key
            </button>
            <button className="auth-tab" id="tabRegisterBtn" type="button">
              Create Account
            </button>
          </div>

          {/* Login Form */}
          <form id="loginForm" className="auth-form">
            <div className="form-group">
              <label htmlFor="loginEmail">Email Address</label>
              <input
                id="loginEmail"
                type="email"
                className="input"
                placeholder="you@proactionproperties.com"
                autoComplete="email"
                required
              />
            </div>
            <div className="form-group">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label htmlFor="loginPassword">Password</label>
                <button type="button" id="openForgotPwBtn" className="text-link-btn">
                  Forgot password?
                </button>
              </div>
              <div className="password-wrap">
                <input
                  id="loginPassword"
                  type="password"
                  className="input"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                />
                <button type="button" className="pw-toggle-btn" data-toggle-pw="loginPassword" aria-label="Show password">
                  <i className="fi fi-rr-eye" />
                </button>
              </div>
            </div>
            <div
              className="form-group"
              style={{ margin: '2px 0 4px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}
            >
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500, fontSize: '12.5px', cursor: 'pointer', margin: 0 }}>
                <input id="loginRememberMe" type="checkbox" defaultChecked />
                <span>Keep me signed in (30 days)</span>
              </label>
              <button type="button" id="quickAccessKeyLink" className="text-link-btn">
                Use Access Key &rarr;
              </button>
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '11px', marginTop: '4px' }}>
              <i className="fi fi-rr-unlock" />
              <span>Sign In to CRM</span>
            </button>
          </form>

          {/* Access Key Only Quick Login Form */}
          <form id="passkeyLoginForm" className="auth-form hidden">
            <div
              style={{
                background: '#f6f4ff',
                border: '1px solid #dfd8fd',
                borderRadius: '10px',
                padding: '11px 13px',
                fontSize: '12.5px',
                color: 'var(--text-muted)',
                lineHeight: 1.5
              }}
            >
              <strong style={{ color: 'var(--primary)', display: 'block', marginBottom: '2px' }}>
                <i className="fi fi-rr-key" /> Instant Access Key Sign-In
              </strong>
              Enter your Team Login Access Key to open the CRM directly without email or password.
            </div>
            <div className="form-group">
              <label htmlFor="onlyPasskeyInput">Login Access Key *</label>
              <div className="password-wrap">
                <input
                  id="onlyPasskeyInput"
                  type="password"
                  className="input"
                  placeholder="Enter Login Access Key"
                  autoComplete="off"
                  required
                />
                <button type="button" className="pw-toggle-btn" data-toggle-pw="onlyPasskeyInput" aria-label="Show access key">
                  <i className="fi fi-rr-eye" />
                </button>
              </div>
            </div>
            <div className="form-group" style={{ margin: '2px 0 4px' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 500, fontSize: '12.5px', cursor: 'pointer' }}>
                <input id="passkeyRememberMe" type="checkbox" defaultChecked />
                <span>Keep me signed in on this device (30 days)</span>
              </label>
            </div>
            <button type="submit" id="passkeyLoginSubmitBtn" className="btn btn-primary" style={{ width: '100%', padding: '11px', marginTop: '4px' }}>
              <i className="fi fi-rr-key" />
              <span>Sign In with Access Key</span>
            </button>
          </form>

          {/* Register / First Admin Setup Form */}
          <form id="registerForm" className="auth-form hidden">
            <input type="hidden" id="regInviteToken" />
            <div className="form-group">
              <label htmlFor="regName">Full Name *</label>
              <input id="regName" className="input" placeholder="Your Full Name" required />
            </div>
            <div className="form-group">
              <label htmlFor="regEmail">Email Address *</label>
              <input id="regEmail" type="email" className="input" placeholder="you@proactionproperties.com" autoComplete="email" required />
            </div>
            <div className="form-group" id="regRoleGroup">
              <label htmlFor="regRole">Team Role</label>
              <select id="regRole" className="input-select" defaultValue="Transaction Coordinator">
                <option value="Transaction Coordinator">Transaction Coordinator</option>
                <option value="Acquisitions">Acquisitions</option>
                <option value="Field Inspector">Field Inspector</option>
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="regTitle">Job Title</label>
              <input id="regTitle" className="input" placeholder="e.g. Short-Sale Coordinator" />
            </div>
            <div className="form-group">
              <label htmlFor="regPassword">Password (min 6 chars) *</label>
              <div className="password-wrap">
                <input
                  id="regPassword"
                  type="password"
                  className="input"
                  minLength={6}
                  placeholder="Create a strong password"
                  autoComplete="new-password"
                  required
                />
                <button type="button" className="pw-toggle-btn" data-toggle-pw="regPassword" aria-label="Show password">
                  <i className="fi fi-rr-eye" />
                </button>
              </div>
            </div>
            <div className="form-group" id="regPasskeyGroup">
              <label htmlFor="regPasskey">Team Login Access Passkey *</label>
              <div className="password-wrap">
                <input
                  id="regPasskey"
                  type="password"
                  className="input"
                  placeholder="Enter Team Login Passkey"
                  autoComplete="off"
                />
                <button type="button" className="pw-toggle-btn" data-toggle-pw="regPasskey" aria-label="Show passkey">
                  <i className="fi fi-rr-eye" />
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '11px', marginTop: '4px' }}>
              <i className="fi fi-rr-user" />
              <span id="regSubmitLabel">Create Account</span>
            </button>
          </form>

          {/* Forgot & Reset Password Panel */}
          <div id="forgotPanel" className="hidden">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '15.5px' }}>Reset Your Password</h3>
              <button type="button" id="backToLoginBtn" className="text-link-btn">
                <i className="fi fi-rr-arrow-left" /> Back to Sign In
              </button>
            </div>

            <form id="forgotRequestForm" className="auth-form">
              <div className="form-group">
                <label htmlFor="forgotEmail">Account Email Address</label>
                <input id="forgotEmail" type="email" className="input" placeholder="you@proactionproperties.com" required />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '10px' }}>
                <i className="fi fi-rr-envelope" />
                <span>Send Reset Code</span>
              </button>
            </form>

            <form id="resetConfirmForm" className="auth-form hidden" style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid var(--border)' }}>
              <div className="form-group">
                <label htmlFor="resetCodeInput">6-Digit Reset Code</label>
                <input id="resetCodeInput" className="input" placeholder="Enter 6-digit code" maxLength={6} required />
              </div>
              <div className="form-group">
                <label htmlFor="resetNewPassword">New Password (min 6 chars)</label>
                <div className="password-wrap">
                  <input
                    id="resetNewPassword"
                    type="password"
                    className="input"
                    minLength={6}
                    placeholder="Enter new password"
                    autoComplete="new-password"
                    required
                  />
                  <button type="button" className="pw-toggle-btn" data-toggle-pw="resetNewPassword" aria-label="Show password">
                    <i className="fi fi-rr-eye" />
                  </button>
                </div>
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%', padding: '10px' }}>
                <i className="fi fi-rr-key" />
                <span>Reset Password</span>
              </button>
            </form>
          </div>

          <div className="auth-footer-link">
            <a href="/forms/" target="_blank" rel="noreferrer">
              <i className="fi fi-rr-building" /> View All Public Data Collection Forms &amp; Embeds
            </a>
          </div>
        </div>
      </div>

      {/* Authenticated App Shell */}
      <div id="app" className={`app-shell ${initialAuthenticated ? '' : 'hidden'}`}>
        <aside className="sidebar" id="sidebar">
          <div className="brand">
            <div className="brand-mark">
              <i className="fi fi-sr-home" />
            </div>
            <div>
              <div className="brand-name">ProAction</div>
              <div className="brand-sub">Track. Negotiate. Close.</div>
            </div>
          </div>

          <nav className="nav-list">
            <button className="nav-item active" data-view="dashboard">
              <i className="fi fi-rr-home nav-fi" />
              <span>Dashboard</span>
            </button>
            <button className="nav-item" data-view="contacts">
              <i className="fi fi-rr-users nav-fi" />
              <span>Contacts</span>
            </button>
            <button className="nav-item" data-view="pipeline">
              <i className="fi fi-rr-apps nav-fi" />
              <span>Pipelines</span>
            </button>
            <button className="nav-item" data-view="templates">
              <i className="fi fi-rr-list-check nav-fi" />
              <span>Checklist Templates</span>
            </button>
            <button className="nav-item" data-view="signatures">
              <i className="fi fi-rr-file-edit nav-fi" />
              <span>E-Signatures</span>
            </button>
            <button className="nav-item" data-view="accountability">
              <i className="fi fi-rr-calendar-clock nav-fi" />
              <span>Team &amp; Reminders</span>
            </button>
            <button className="nav-item" data-view="audit">
              <i className="fi fi-rr-form nav-fi" />
              <span>Forms &amp; Embeds</span>
            </button>
            <button className="nav-item" data-view="ghl">
              <i className="fi fi-rr-link-alt nav-fi" />
              <span>GoHighLevel Sync</span>
            </button>
          </nav>

          <div className="sidebar-promo-card">
            <div className="promo-icon-wrap">
              <i className="fi fi-sr-rocket-lunch" />
            </div>
            <div className="promo-title">Consistent deal visibility on every short sale.</div>
            <div className="promo-sub">Checklists, lender updates and foreclosure alerts — all in one place.</div>
            <a href="/forms/" target="_blank" rel="noreferrer" className="btn btn-promo btn-sm">
              <i className="fi fi-rr-arrow-up-right-from-square" />
              <span>All 6 Public Forms</span>
            </a>
          </div>

          <div className="sidebar-footer">
            <div className="user-switcher-row">
              <div className="user-avatar-chip" id="loggedUserAvatar">
                U
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div id="loggedUserName" className="sidebar-user-name">
                  User
                </div>
                <div id="loggedUserRole" className="sidebar-user-role">
                  Role
                </div>
              </div>
              <button id="changePasswordBtn" className="sidebar-icon-btn" title="Change Password">
                <i className="fi fi-rr-settings" />
              </button>
              <button id="logoutBtn" className="sidebar-icon-btn" title="Sign Out">
                <i className="fi fi-rr-sign-out-alt" />
              </button>
            </div>
          </div>
        </aside>
        <div id="mobileSidebarBackdrop" className="mobile-sidebar-backdrop" />

        <main className="main-area">
          <header className="topbar">
            <div className="topbar-left">
              <button id="mobileMenuBtn" className="mobile-menu-btn" type="button" aria-label="Open navigation menu">
                <i className="fi fi-rr-menu-burger" />
              </button>
              <div>
                <h1 id="viewTitle" className="page-title">
                  Welcome back!
                </h1>
                <div id="viewSubtitle" className="page-subtitle">
                  Here&apos;s an overview of your short-sale pipeline, checklists and upcoming deadlines.
                </div>
              </div>
              <span id="ghlEmbedBadge" className="badge badge-info hidden">
                <i className="fi fi-rr-link-alt" /> GoHighLevel Embedded
              </span>
            </div>
            <div className="topbar-actions">
              <div className="search-wrap">
                <i className="fi fi-rr-search search-icon" />
                <input id="globalSearchInput" type="search" className="input-search" placeholder="Search address, seller, lender..." />
              </div>
              <button id="topNotifSoundBtn" className="icon-bell-btn" type="button" title="Notification Sound: ON">
                <i className="fi fi-rr-volume" />
              </button>
              <button id="topAlertsBellBtn" className="icon-bell-btn" title="Alerts & Reminders">
                <i className="fi fi-rr-bell" />
                <span id="topAlertDot" className="bell-badge hidden">
                  0
                </span>
              </button>
              <button id="newPropertyBtn" className="btn btn-primary">
                <i className="fi fi-rr-plus" />
                <span>New Property Lead</span>
              </button>
            </div>
          </header>

          <div id="toastContainer" className="toast-container" />
          <section id="viewContent" className="view-content" />
        </main>
      </div>

      {/* Modal Container */}
      <div id="modalBackdrop" className="modal-backdrop hidden">
        <div id="modalCard" className="modal-card" />
      </div>

      {/* Top-Layer Delete Confirmation & Passkey Modal */}
      <div id="deleteConfirmBackdrop" className="modal-backdrop hidden" style={{ zIndex: 250 }}>
        <div id="deleteConfirmCard" className="modal-card" style={{ width: 'min(490px, 100%)' }} />
      </div>
    </>
  );
}
