export function createCrmModulesUi({
  state,
  api,
  deleteApi,
  esc,
  fi,
  openModal,
  closeModal,
  confirmDeleteWithPasskey,
  showFormConfirmation,
  openCsvLeadImportModal,
  openBrandingSettingsModal,
  showToast,
  fmtDateTime,
  navigate,
  renderPropertyDetail
}) {
  let contactsState = { category: 'all', q: '', sort: 'updated_desc' };
  let signaturesState = { status: 'all' };
  let auditTab = 'submissions';

  function statusBadge(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'signed' || s === 'approved') return `<span class="badge badge-success">${esc(status)}</span>`;
    if (s === 'voided' || s === 'archived') return `<span class="badge badge-danger">${esc(status)}</span>`;
    if (s === 'viewed' || s === 'pending review' || s === 'pending') return `<span class="badge badge-warning">${esc(status)}</span>`;
    return `<span class="badge badge-neutral">${esc(status || 'Draft')}</span>`;
  }

  function categoryBadge(cat) {
    if (cat === 'Seller') return '<span class="badge badge-purple">Seller</span>';
    if (cat === 'Buyer') return '<span class="badge badge-info">Buyer</span>';
    if (cat === 'Investor') return '<span class="badge badge-success">Investor</span>';
    return `<span class="badge badge-neutral">${esc(cat || 'General Lead')}</span>`;
  }

  /* ---------------- CONTACTS & LEAD MANAGEMENT ---------------- */
  async function renderContactsView() {
    const el = document.getElementById('viewContent');
    const qs = new URLSearchParams();
    if (contactsState.category && contactsState.category !== 'all') qs.set('category', contactsState.category);
    if (contactsState.q) qs.set('q', contactsState.q);
    if (contactsState.sort) qs.set('sort', contactsState.sort);

    const data = await api(`/api/contacts?${qs.toString()}`);
    const categories = ['all', ...(state.meta?.contactCategories || ['General Lead', 'Seller', 'Buyer', 'Investor'])];

    el.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-body" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            ${categories.map((cat) => `
              <button class="btn btn-sm ${contactsState.category === cat ? 'btn-primary' : 'btn-secondary'}" data-contact-cat="${esc(cat)}">
                ${cat === 'all' ? 'All Contacts' : esc(cat)}
              </button>
            `).join('')}
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <input id="contactsSearchInput" class="input" style="width:230px;" placeholder="Search name, email, phone..." value="${esc(contactsState.q)}" />
            <select id="contactsSortSelect" class="input-select" style="width:165px;">
              <option value="updated_desc" ${contactsState.sort === 'updated_desc' ? 'selected' : ''}>Recently Updated</option>
              <option value="newest" ${contactsState.sort === 'newest' ? 'selected' : ''}>Newest Created</option>
              <option value="name_asc" ${contactsState.sort === 'name_asc' ? 'selected' : ''}>Name (A–Z)</option>
            </select>
            <button id="contactsImportCsvBtn" class="btn btn-secondary btn-sm">${fi('file-import')} Import CSV</button>
            <button id="openNewContactBtn" class="btn btn-primary btn-sm">${fi('plus')} New Contact</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <div class="card-title-icon">${fi('users', true)}</div>
            <h2 class="card-title">Contacts &amp; Leads Directory</h2>
          </div>
          <span class="badge badge-neutral">${data.contacts.length} contact(s)</span>
        </div>
        <div class="card-body">
          ${data.contacts.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No contacts matched your filter. Add a contact manually or submit one of the 4 public forms.</p>' : `
            <div class="table-wrap">
              <table class="crm-table">
                <thead>
                  <tr>
                    <th>Contact</th>
                    <th>Category</th>
                    <th>Email / Phone</th>
                    <th>Source &amp; Owner</th>
                    <th>Opportunities</th>
                    <th>Updated</th>
                    <th style="text-align:right;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.contacts.map((c) => `
                    <tr>
                      <td>
                        <button type="button" class="text-link-btn" data-open-contact="${esc(c.id)}" style="font-weight:700;font-size:14px;text-align:left;padding:0;color:var(--text);text-decoration:none;" title="Open ${esc(c.full_name)} details">${esc(c.full_name)}</button>
                        ${c.company_entity ? `<div style="font-size:12px;color:var(--text-muted);">${esc(c.company_entity)}</div>` : ''}
                      </td>
                      <td>${categoryBadge(c.category)}</td>
                      <td>
                        <div>${c.email ? esc(c.email) : '<span style="color:var(--text-muted);">No email</span>'}</div>
                        <div style="font-size:12px;color:var(--text-muted);">${c.phone ? esc(c.phone) : 'No phone'}</div>
                      </td>
                      <td>
                        <div>${esc(c.lead_source || '-')}</div>
                        <div style="font-size:12px;color:var(--text-muted);">${esc(c.assigned_to_name || 'Unassigned')}</div>
                      </td>
                      <td><span class="badge badge-info">${c.opportunity_count || 0} deal(s)</span></td>
                      <td style="font-size:12px;color:var(--text-muted);">${esc(fmtDateTime(c.updated_at))}</td>
                      <td style="text-align:right;white-space:nowrap;">
                        <button class="btn btn-secondary btn-sm" data-open-contact="${esc(c.id)}">${fi('eye')} Open Profile</button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>
    `;

    el.querySelectorAll('[data-contact-cat]').forEach((btn) => {
      btn.onclick = () => {
        contactsState.category = btn.dataset.contactCat;
        renderContactsView();
      };
    });
    document.getElementById('contactsSearchInput').oninput = (e) => {
      contactsState.q = e.target.value;
    };
    document.getElementById('contactsSearchInput').onkeydown = (e) => {
      if (e.key === 'Enter') renderContactsView();
    };
    document.getElementById('contactsSortSelect').onchange = (e) => {
      contactsState.sort = e.target.value;
      renderContactsView();
    };
    document.getElementById('contactsImportCsvBtn').onclick = () => openCsvLeadImportModal();
    document.getElementById('openNewContactBtn').onclick = openNewContactModal;
    el.querySelectorAll('[data-open-contact]').forEach((btn) => {
      btn.onclick = () => openContactDetail(btn.dataset.openContact);
    });
  }

  function openNewContactModal() {
    const cats = state.meta?.contactCategories || ['General Lead', 'Seller', 'Buyer', 'Investor'];
    openModal(
      'Create New Contact (with Duplicate Check)',
      `
        <div id="dupWarningBox" class="hidden" style="background:var(--warning-soft);border:1px solid #f5d28b;padding:12px;border-radius:10px;margin-bottom:12px;font-size:13px;"></div>
        <div class="form-grid">
          <div class="form-group"><label>Full Name *</label><input id="ncName" class="input" required placeholder="Full Name" /></div>
          <div class="form-group"><label>Category *</label>
            <select id="ncCategory" class="input-select">
              ${cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Email</label><input id="ncEmail" type="email" class="input" placeholder="contact@example.com" /></div>
          <div class="form-group"><label>Phone</label><input id="ncPhone" class="input" placeholder="(555) 123-4567" /></div>
          <div class="form-group"><label>Company / LLC Entity</label><input id="ncCompany" class="input" placeholder="Optional LLC or brokerage" /></div>
          <div class="form-group"><label>Lead Source</label><input id="ncSource" class="input" value="Manual Entry" /></div>
          <div class="form-group"><label>Assigned Team Member</label>
            <select id="ncOwner" class="input-select">
              <option value="">Unassigned</option>
              ${(state.meta?.teamMembers || []).map((tm) => `<option value="${esc(tm.id)}">${esc(tm.name)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Mailing Address</label><input id="ncMailing" class="input" placeholder="Street, City, State, ZIP" /></div>
          <div class="form-group full"><label>Notes</label><textarea id="ncNotes" class="textarea" placeholder="Requirements, buying criteria, situation notes..."></textarea></div>
        </div>
      `,
      `<button class="btn btn-secondary" id="ncCancelBtn">Cancel</button>
       <button class="btn btn-secondary hidden" id="ncForceSaveBtn">Create Anyway</button>
       <button class="btn btn-primary" id="ncSaveBtn">${fi('check')} Save Contact</button>`
    );

    async function submitContact(allowDuplicate) {
      const payload = {
        fullName: document.getElementById('ncName').value.trim(),
        category: document.getElementById('ncCategory').value,
        email: document.getElementById('ncEmail').value.trim(),
        phone: document.getElementById('ncPhone').value.trim(),
        companyEntity: document.getElementById('ncCompany').value.trim(),
        leadSource: document.getElementById('ncSource').value.trim(),
        assignedToId: document.getElementById('ncOwner').value || null,
        mailingAddress: document.getElementById('ncMailing').value.trim(),
        notes: document.getElementById('ncNotes').value.trim(),
        allowDuplicate
      };
      if (!payload.fullName) return showToast('Full name is required', true);

      try {
        const res = await fetch('/api/contacts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (res.status === 409 && data.duplicates) {
          const warn = document.getElementById('dupWarningBox');
          warn.classList.remove('hidden');
          warn.innerHTML = `
            <strong>Possible Duplicate Detected:</strong>
            <div style="margin-top:6px;display:flex;flex-direction:column;gap:6px;">
              ${data.duplicates.map((d) => `
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span>${esc(d.full_name)} (${esc(d.category)}) · ${esc(d.email || d.phone || '')}</span>
                  <button class="btn btn-secondary btn-sm" data-open-dup="${esc(d.id)}">Open Existing</button>
                </div>
              `).join('')}
            </div>
          `;
          warn.querySelectorAll('[data-open-dup]').forEach((b) => {
            b.onclick = () => {
              closeModal();
              openContactDetail(b.dataset.openDup);
            };
          });
          document.getElementById('ncForceSaveBtn').classList.remove('hidden');
          return;
        }
        if (!res.ok) throw new Error(data.error || 'Failed to save contact');
        closeModal();
        await openContactDetail(data.contact.id);
        showFormConfirmation('Contact Created', `Contact "${data.contact.full_name}" has been saved and updated in CRM Contacts.`);
      } catch (err) {
        showToast(err.message, true);
      }
    }

    document.getElementById('ncCancelBtn').onclick = closeModal;
    document.getElementById('ncSaveBtn').onclick = () => submitContact(false);
    document.getElementById('ncForceSaveBtn').onclick = () => submitContact(true);
  }

  async function openContactDetail(contactId) {
    const data = await api(`/api/contacts/${encodeURIComponent(contactId)}`);
    const c = data.contact;
    const allPropsRes = await api('/api/properties');
    const allProps = allPropsRes.properties || [];
    const cats = state.meta?.contactCategories || ['General Lead', 'Seller', 'Buyer', 'Investor'];

    const el = document.getElementById('viewContent');
    document.getElementById('viewTitle').textContent = `Contact: ${c.full_name}`;
    document.getElementById('viewSubtitle').textContent = `${c.category} • ${c.email || c.phone || 'No contact info'} • Complete 360° CRM History`;

    el.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
        <button id="backToContactsBtn" class="btn btn-secondary btn-sm">${fi('arrow-left')} Back to Contacts</button>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button id="sendContactEsignBtn" class="btn btn-primary btn-sm">${fi('file-edit')} Send E-Signature Agreement</button>
          ${state.user?.role === 'Admin' ? `<button id="deleteContactBtn" class="btn btn-danger btn-sm">${fi('trash')} Delete Contact</button>` : ''}
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <div class="card-title-icon">${fi('user', true)}</div>
              <h3 class="card-title">Contact Profile &amp; Custom Fields</h3>
            </div>
            <button id="saveContactBtn" class="btn btn-primary btn-sm">${fi('check')} Save Changes</button>
          </div>
          <div class="card-body">
            <div class="form-grid">
              <div class="form-group"><label>Full Name</label><input id="cdName" class="input" value="${esc(c.full_name)}" /></div>
              <div class="form-group"><label>Category</label>
                <select id="cdCategory" class="input-select">
                  ${cats.map((cat) => `<option value="${esc(cat)}" ${c.category === cat ? 'selected' : ''}>${esc(cat)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label>Email</label><input id="cdEmail" class="input" value="${esc(c.email)}" /></div>
              <div class="form-group"><label>Phone</label><input id="cdPhone" class="input" value="${esc(c.phone)}" /></div>
              <div class="form-group"><label>Company / LLC</label><input id="cdCompany" class="input" value="${esc(c.company_entity)}" /></div>
              <div class="form-group"><label>Lead Source</label><input id="cdSource" class="input" value="${esc(c.lead_source)}" /></div>
              <div class="form-group"><label>Assigned Owner</label>
                <select id="cdOwner" class="input-select">
                  <option value="">Unassigned</option>
                  ${(state.meta?.teamMembers || []).map((tm) => `<option value="${esc(tm.id)}" ${tm.id === c.assigned_to_id ? 'selected' : ''}>${esc(tm.name)}</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label>Mailing Address</label><input id="cdMailing" class="input" value="${esc(c.mailing_address)}" /></div>
              <div class="form-group full"><label>Notes</label><textarea id="cdNotes" class="textarea">${esc(c.notes)}</textarea></div>
            </div>
            ${Object.keys(c.customFields || {}).length > 0 ? `
              <div style="margin-top:14px;border-top:1px solid var(--border);padding-top:12px;">
                <strong style="font-size:12.5px;">Captured Form / Custom Information:</strong>
                <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;margin-top:8px;">
                  ${Object.entries(c.customFields).map(([k, v]) => `
                    <div style="background:#f8f7fd;border:1px solid var(--border);border-radius:8px;padding:7px 9px;font-size:12px;">
                      <div style="color:var(--text-muted);font-weight:600;">${esc(k)}</div>
                      <div style="word-break:break-word;">${esc(typeof v === 'object' ? JSON.stringify(v) : String(v))}</div>
                    </div>
                  `).join('')}
                </div>
              </div>
            ` : ''}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <div class="card-title-icon">${fi('building', true)}</div>
              <h3 class="card-title">Associated Opportunities (${data.opportunities.length})</h3>
            </div>
          </div>
          <div class="card-body">
            <div style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
              <select id="linkOppSelect" class="input-select" style="flex:1;min-width:180px;">
                <option value="">Select property / opportunity to link...</option>
                ${allProps.map((p) => `<option value="${esc(p.id)}">${esc(p.address)} (${esc(p.stage_name || '')})</option>`).join('')}
              </select>
              <select id="linkOppRole" class="input-select" style="width:120px;">
                <option value="Seller">Seller</option>
                <option value="Buyer">Buyer</option>
                <option value="Investor">Investor</option>
                <option value="Co-Borrower">Co-Borrower</option>
              </select>
              <button id="linkOppBtn" class="btn btn-secondary btn-sm">${fi('plus')} Link</button>
            </div>
            ${data.opportunities.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No opportunities linked yet.</p>' : `
              <div class="checklist-list">
                ${data.opportunities.map((opp) => `
                  <div class="checklist-row">
                    <div>
                      <strong>${esc(opp.address)}</strong>
                      <div style="font-size:12px;color:var(--text-muted);">Role: ${esc(opp.relationship_role || opp.role_in_deal)} · Stage ${opp.current_stage_id}: ${esc(opp.stage_name)}</div>
                    </div>
                    <button class="btn btn-secondary btn-sm" data-nav-prop="${esc(opp.id)}">Open Deal</button>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>

      <div class="grid-2" style="margin-bottom:16px;">
        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <div class="card-title-icon">${fi('folder', true)}</div>
              <h3 class="card-title">Contact Documents (${data.documents.length})</h3>
            </div>
          </div>
          <div class="card-body">
            <div id="contactDocErrBox" class="auth-error hidden" style="margin-bottom:10px;"></div>
            <form id="contactDocUploadForm" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;">
              <input id="cdDocFile" type="file" class="input" style="flex:1;min-width:170px;" required />
              <input id="cdDocTitle" class="input" style="width:160px;" placeholder="Title" />
              <button type="submit" id="cdDocUploadBtn" class="btn btn-primary btn-sm">${fi('cloud-upload')} Upload</button>
            </form>
            ${data.documents.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No contact documents yet.</p>' : `
              <div class="checklist-list">
                ${data.documents.map((d) => `
                  <div class="checklist-row">
                    <div>
                      <strong>${esc(d.title)}</strong> <span class="badge badge-neutral">v${d.version_number || 1}</span> ${statusBadge(d.status)}
                      <div style="font-size:12px;color:var(--text-muted);">${esc(d.original_filename)} · ${esc(fmtDateTime(d.created_at))}</div>
                    </div>
                    <div style="display:flex;gap:6px;">
                      <a href="${esc(d.downloadUrl)}" target="_blank" class="btn btn-secondary btn-sm">${fi('download')}</a>
                      <button class="btn btn-secondary btn-sm" data-ver-doc="${esc(d.id)}" title="Upload New Version">${fi('plus')} Ver</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <div class="card-title-icon">${fi('form', true)}</div>
              <h3 class="card-title">Preserved Form Submissions (${(data.submissions || data.formSubmissions || []).length})</h3>
            </div>
          </div>
          <div class="card-body">
            ${(data.submissions || data.formSubmissions || []).length === 0 ? '<p style="color:var(--text-muted);margin:0;">No form submissions linked to this contact yet.</p>' : `
              <div class="checklist-list">
                ${(data.submissions || data.formSubmissions || []).map((s) => `
                  <div class="checklist-row">
                    <div>
                      <strong>${esc(s.form_type.toUpperCase())} Form</strong>
                      <div style="font-size:12px;color:var(--text-muted);">${esc(fmtDateTime(s.created_at))}${s.property_id ? ` · Deal ${esc(s.property_id)}` : ''}</div>
                    </div>
                    <button class="btn btn-secondary btn-sm" data-view-sub="${esc(s.id)}">View Record</button>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <div class="card-title-icon">${fi('time-past', true)}</div>
            <h3 class="card-title">Contact Historical Change Log (${data.auditLogs.length})</h3>
          </div>
        </div>
        <div class="card-body">
          ${data.auditLogs.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No audit history recorded yet.</p>' : `
            <div class="timeline">
              ${data.auditLogs.map((a) => `
                <div class="timeline-item">
                  <div style="display:flex;justify-content:space-between;gap:8px;">
                    <strong>${esc(a.summary)}</strong>
                    <span class="badge badge-purple">${esc(a.action)}</span>
                  </div>
                  ${(a.old_value !== null || a.new_value !== null) ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;">Before: <code>${esc(a.old_value ?? 'Empty')}</code> → After: <code>${esc(a.new_value ?? 'Empty')}</code></div>` : ''}
                  <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">${esc(a.actor_name || 'System')} · ${esc(fmtDateTime(a.created_at))}</div>
                </div>
              `).join('')}
            </div>
          `}
        </div>
      </div>
    `;

    document.getElementById('backToContactsBtn').onclick = () => navigate('contacts');
    document.getElementById('sendContactEsignBtn').onclick = () => openSendSignatureModal({
      contactId: c.id,
      signerName: c.full_name,
      signerEmail: c.email
    });

    if (document.getElementById('deleteContactBtn')) {
      document.getElementById('deleteContactBtn').onclick = () => {
        confirmDeleteWithPasskey({
          title: 'Delete Contact',
          itemLabel: c.full_name,
          message: `Delete contact "${c.full_name}"? Preserved form submissions stay in database history.`,
          onConfirm: async () => {
            await deleteApi(`/api/contacts/${c.id}`);
            showToast('Contact deleted');
            navigate('contacts');
          }
        });
      };
    }

    document.getElementById('saveContactBtn').onclick = async () => {
      try {
        await api(`/api/contacts/${c.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            fullName: document.getElementById('cdName').value,
            category: document.getElementById('cdCategory').value,
            email: document.getElementById('cdEmail').value,
            phone: document.getElementById('cdPhone').value,
            companyEntity: document.getElementById('cdCompany').value,
            leadSource: document.getElementById('cdSource').value,
            assignedToId: document.getElementById('cdOwner').value || null,
            mailingAddress: document.getElementById('cdMailing').value,
            notes: document.getElementById('cdNotes').value
          })
        });
        openContactDetail(c.id);
        showFormConfirmation('Contact Profile Updated', `All changes to "${c.full_name}" and its audit history have been updated.`);
      } catch (err) {
        showToast(err.message, true);
      }
    };

    document.getElementById('linkOppBtn').onclick = async () => {
      const propId = document.getElementById('linkOppSelect').value;
      const role = document.getElementById('linkOppRole').value;
      if (!propId) return showToast('Select a property to link', true);
      await api(`/api/properties/${propId}/contacts`, {
        method: 'POST',
        body: JSON.stringify({ contactId: c.id, relationshipRole: role })
      });
      openContactDetail(c.id);
      showFormConfirmation('Opportunity Linked', 'The property opportunity has been linked and updated on this contact.');
    };

    document.getElementById('contactDocUploadForm').onsubmit = async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('contactDocErrBox');
      const btn = document.getElementById('cdDocUploadBtn');
      if (errBox) errBox.classList.add('hidden');
      const file = document.getElementById('cdDocFile').files[0];
      if (!file) return showToast('Please select a file to upload', true);
      if (file.size > 25 * 1024 * 1024) {
        const msg = 'File is too large (max 25MB per file).';
        if (errBox) { errBox.textContent = msg; errBox.classList.remove('hidden'); }
        return showToast(msg, true);
      }
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', document.getElementById('cdDocTitle').value || file.name);
      const origHtml = btn ? btn.innerHTML : '';
      if (btn) { btn.disabled = true; btn.textContent = 'Uploading...'; }
      try {
        await api(`/api/contacts/${c.id}/documents`, { method: 'POST', body: fd });
        await openContactDetail(c.id);
        showFormConfirmation('Contact Document Uploaded', 'The file has been saved and updated in this contact’s document library.');
      } catch (err) {
        if (errBox) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
        showToast(err.message, true);
      } finally {
        if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = origHtml; }
      }
    };

    el.querySelectorAll('[data-nav-prop]').forEach((btn) => {
      btn.onclick = () => navigate('property', { propertyId: btn.dataset.navProp });
    });
    el.querySelectorAll('[data-view-sub]').forEach((btn) => {
      btn.onclick = () => {
        const sub = (data.submissions || data.formSubmissions || []).find((s) => s.id === btn.dataset.viewSub);
        if (!sub) return;
        openSubmissionInspectModal(sub);
      };
    });
    el.querySelectorAll('[data-ver-doc]').forEach((btn) => {
      btn.onclick = () => openNewVersionModal(btn.dataset.verDoc, () => openContactDetail(c.id));
    });
  }

  function openSubmissionInspectModal(sub) {
    const payload = sub.payload || sub.data || {};
    openModal(
      `Preserved ${sub.form_type.toUpperCase()} Submission`,
      `
        <div style="font-size:12.5px;color:var(--text-muted);margin-bottom:10px;">
          Submission ID: <code>${esc(sub.id)}</code> · Submitted: ${esc(fmtDateTime(sub.created_at))}
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:8px;max-height:55vh;overflow-y:auto;">
          ${Object.entries(payload).map(([k, v]) => `
            <div style="background:#f8f7fd;border:1px solid var(--border);border-radius:8px;padding:8px 10px;font-size:12.5px;">
              <div style="color:var(--text-muted);font-weight:600;">${esc(k)}</div>
              <div style="word-break:break-word;">${esc(typeof v === 'object' ? JSON.stringify(v) : String(v))}</div>
            </div>
          `).join('')}
        </div>
      `,
      '<button class="btn btn-primary" id="closeSubModal">Close</button>',
      true
    );
    document.getElementById('closeSubModal').onclick = closeModal;
  }

  /* ---------------- DOCUMENT VERSIONING HELPERS ---------------- */
  function openNewVersionModal(docId, onDone) {
    const statuses = state.meta?.documentStatuses || ['Draft', 'Pending Review', 'Approved', 'Signed', 'Archived'];
    openModal(
      'Upload New Document Version',
      `
        <div id="nvErrBox" class="auth-error hidden" style="margin-bottom:10px;"></div>
        <div class="form-grid">
          <div class="form-group full"><label>New Version File *</label><input id="nvFile" type="file" class="input" required /></div>
          <div class="form-group"><label>Status</label>
            <select id="nvStatus" class="input-select">
              ${statuses.map((st) => `<option value="${esc(st)}">${esc(st)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Updated Title (Optional)</label><input id="nvTitle" class="input" placeholder="Keep existing title if blank" /></div>
          <div class="form-group full"><label>Version Change Notes</label><input id="nvNotes" class="input" placeholder="e.g. Updated payoff addendum" /></div>
        </div>
      `,
      `<button class="btn btn-secondary" id="nvCancel">Cancel</button><button class="btn btn-primary" id="nvUpload">${fi('cloud-upload')} Upload Version</button>`
    );
    document.getElementById('nvCancel').onclick = closeModal;
    document.getElementById('nvUpload').onclick = async () => {
      const btn = document.getElementById('nvUpload');
      const errBox = document.getElementById('nvErrBox');
      if (errBox) errBox.classList.add('hidden');
      const f = document.getElementById('nvFile').files[0];
      if (!f) {
        if (errBox) { errBox.textContent = 'Please choose a file.'; errBox.classList.remove('hidden'); }
        return showToast('Please choose a file', true);
      }
      const fd = new FormData();
      fd.append('file', f);
      fd.append('status', document.getElementById('nvStatus').value);
      if (document.getElementById('nvTitle').value.trim()) fd.append('title', document.getElementById('nvTitle').value.trim());
      if (document.getElementById('nvNotes').value.trim()) fd.append('notes', document.getElementById('nvNotes').value.trim());
      const origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = 'Uploading...';
      try {
        await api(`/api/documents/${encodeURIComponent(docId)}/versions`, { method: 'POST', body: fd });
        closeModal();
        if (onDone) await onDone();
        showFormConfirmation('New Document Version Saved', 'The updated file version has been saved while preserving prior versions.');
      } catch (err) {
        if (errBox) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
        showToast(err.message, true);
      } finally {
        if (document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = origHtml; }
      }
    };
  }

  async function openVersionHistoryModal(docId) {
    const data = await api(`/api/documents/${encodeURIComponent(docId)}/versions`);
    openModal(
      `Document Version History (${data.versions.length})`,
      `
        <div class="checklist-list">
          ${data.versions.map((v) => `
            <div class="checklist-row">
              <div>
                <strong>v${v.version_number} — ${esc(v.title)}</strong> ${v.is_latest ? '<span class="badge badge-info">Latest</span>' : ''} ${statusBadge(v.status)}
                <div style="font-size:12px;color:var(--text-muted);">${esc(v.original_filename)} · ${esc(v.uploaded_by_name || 'System')} · ${esc(fmtDateTime(v.created_at))}</div>
                ${v.notes ? `<div style="font-size:12px;margin-top:2px;">${esc(v.notes)}</div>` : ''}
              </div>
              <a href="/api/documents/${esc(v.id)}/download" target="_blank" class="btn btn-secondary btn-sm">${fi('download')} Download</a>
            </div>
          `).join('')}
        </div>
      `,
      '<button class="btn btn-primary" id="vhCloseBtn">Close</button>'
    );
    document.getElementById('vhCloseBtn').onclick = closeModal;
  }

  /* ---------------- E-SIGNATURE MODULE ---------------- */
  async function renderSignaturesView() {
    const el = document.getElementById('viewContent');
    const qs = signaturesState.status && signaturesState.status !== 'all' ? `?status=${encodeURIComponent(signaturesState.status)}` : '';
    const data = await api(`/api/signatures${qs}`);

    el.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-body" style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${['all', 'pending', 'viewed', 'signed', 'voided'].map((st) => `
              <button class="btn btn-sm ${signaturesState.status === st ? 'btn-primary' : 'btn-secondary'}" data-sig-filter="${st}">
                ${st === 'all' ? 'All Requests' : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            `).join('')}
          </div>
          <button id="openNewSigBtn" class="btn btn-primary btn-sm">${fi('plus')} Send Signature Request</button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title-group">
            <div class="card-title-icon">${fi('file-edit', true)}</div>
            <h2 class="card-title">Electronic Signatures &amp; Executed Agreements</h2>
          </div>
          <span class="badge badge-neutral">${data.signatureRequests.length} request(s)</span>
        </div>
        <div class="card-body">
          ${data.signatureRequests.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No signature requests created yet. Prepare and send an agreement above.</p>' : `
            <div class="table-wrap">
              <table class="crm-table">
                <thead>
                  <tr>
                    <th>Agreement</th>
                    <th>Signer</th>
                    <th>Linked Contact / Deal</th>
                    <th>Status</th>
                    <th>Created / Signed</th>
                    <th style="text-align:right;">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.signatureRequests.map((sr) => {
                    const link = `${window.location.origin}/sign.html?token=${encodeURIComponent(sr.signing_token)}`;
                    return `
                      <tr>
                        <td>
                          <strong>${esc(sr.title)}</strong>
                          <div style="font-size:12px;color:var(--text-muted);">${esc(sr.agreement_type)}</div>
                        </td>
                        <td>
                          <div>${esc(sr.signer_name)}</div>
                          <div style="font-size:12px;color:var(--text-muted);">${esc(sr.signer_email)}</div>
                        </td>
                        <td style="font-size:12.5px;">
                          ${sr.contact_name ? `<div>${esc(sr.contact_name)}</div>` : ''}
                          ${sr.property_address ? `<div style="color:var(--text-muted);">${esc(sr.property_address)}</div>` : (!sr.contact_name ? '—' : '')}
                        </td>
                        <td>${statusBadge(sr.status)}</td>
                        <td style="font-size:12px;color:var(--text-muted);">
                          ${sr.signed_at ? `Signed ${esc(fmtDateTime(sr.signed_at))}` : `Sent ${esc(fmtDateTime(sr.created_at))}`}
                        </td>
                        <td style="text-align:right;white-space:nowrap;">
                          <div style="display:inline-flex;gap:6px;">
                            <button class="btn btn-secondary btn-sm" data-copy-sig="${esc(link)}">${fi('copy')} Copy Link</button>
                            <a href="/sign.html?token=${encodeURIComponent(sr.signing_token)}" target="_blank" class="btn btn-secondary btn-sm">${fi('arrow-up-right-from-square')}</a>
                            ${sr.signed_document_id ? `<a href="/api/documents/${esc(sr.signed_document_id)}/download" target="_blank" class="btn btn-primary btn-sm">${fi('download')} PDF</a>` : ''}
                            <button class="btn btn-secondary btn-sm" data-sig-audit="${esc(sr.id)}">Audit</button>
                            ${sr.status !== 'signed' && sr.status !== 'voided' ? `<button class="btn btn-danger btn-sm" data-void-sig="${esc(sr.id)}">Void</button>` : ''}
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>
    `;

    el.querySelectorAll('[data-sig-filter]').forEach((b) => {
      b.onclick = () => {
        signaturesState.status = b.dataset.sigFilter;
        renderSignaturesView();
      };
    });
    document.getElementById('openNewSigBtn').onclick = () => openSendSignatureModal({});
    el.querySelectorAll('[data-copy-sig]').forEach((b) => {
      b.onclick = () => {
        navigator.clipboard?.writeText(b.dataset.copySig);
        showToast('Signing link copied to clipboard');
      };
    });
    el.querySelectorAll('[data-sig-audit]').forEach((b) => {
      b.onclick = async () => {
        const res = await api(`/api/signatures/${b.dataset.sigAudit}`);
        openModal(
          `Signature Audit Trail — ${res.signatureRequest.title}`,
          `
            <div style="font-size:12.5px;margin-bottom:12px;color:var(--text-muted);">
              SHA-256: <code>${esc(res.signatureRequest.signed_sha256 || res.signatureRequest.document_sha256 || 'N/A')}</code>
            </div>
            <div class="timeline">
              ${res.auditLogs.map((a) => `
                <div class="timeline-item">
                  <strong>${esc(a.event_type.toUpperCase())}</strong> — ${esc(a.details || '')}
                  <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">
                    ${esc(a.actor_name)} (${esc(a.actor_email || '')}) · IP: ${esc(a.ip_address || 'N/A')} · ${esc(fmtDateTime(a.created_at))}
                  </div>
                </div>
              `).join('')}
            </div>
          `,
          '<button class="btn btn-primary" id="closeAuditSigBtn">Close</button>'
        );
        document.getElementById('closeAuditSigBtn').onclick = closeModal;
      };
    });
    el.querySelectorAll('[data-void-sig]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('Void this signature request? The signing link will stop working.')) return;
        await api(`/api/signatures/${b.dataset.voidSig}/void`, { method: 'POST', body: JSON.stringify({ reason: 'Voided from CRM' }) });
        showToast('Signature request voided');
        renderSignaturesView();
      };
    });
  }

  async function openSendSignatureModal(defaults = {}) {
    const [contactsRes, propsRes] = await Promise.all([api('/api/contacts'), api('/api/properties')]);
    const types = state.meta?.agreementTypes || [
      'Buyer Representation Agreement',
      'Seller Authorization Agreement',
      'Property Listing Agreement',
      'Investment Agreement',
      'Purchase and Sale Agreement',
      'Property Disclosure Documents'
    ];

    openModal(
      'Prepare & Send Electronic Signature Request',
      `
        <div id="srErrBox" class="auth-error hidden" style="margin-bottom:10px;"></div>
        <div class="form-grid">
          <div class="form-group"><label>Agreement Type *</label>
            <select id="srType" class="input-select">
              ${types.map((t) => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Agreement Title *</label><input id="srTitle" class="input" value="${esc(defaults.title || `${types[0]} — ProAction Properties`)}" required /></div>
          <div class="form-group"><label>Signer Full Name *</label><input id="srName" class="input" value="${esc(defaults.signerName || '')}" placeholder="Client Full Name" required /></div>
          <div class="form-group"><label>Signer Email Address *</label><input id="srEmail" type="email" class="input" value="${esc(defaults.signerEmail || '')}" placeholder="client@example.com" required /></div>
          <div class="form-group"><label>Link to Contact</label>
            <select id="srContactId" class="input-select">
              <option value="">Optional...</option>
              ${(contactsRes.contacts || []).map((c) => `<option value="${esc(c.id)}" ${c.id === defaults.contactId ? 'selected' : ''}>${esc(c.full_name)} (${esc(c.category)})</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Link to Property / Opportunity</label>
            <select id="srPropId" class="input-select">
              <option value="">Optional...</option>
              ${(propsRes.properties || []).map((p) => `<option value="${esc(p.id)}" ${p.id === defaults.propertyId ? 'selected' : ''}>${esc(p.address)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group full">
            <label>Upload Source PDF Agreement (Optional — or enter agreement terms below)</label>
            <input id="srPdfFile" type="file" accept=".pdf" class="input" />
          </div>
          <div class="form-group full">
            <label>Agreement Terms / Body</label>
            <textarea id="srBody" class="textarea" rows="5">${esc(defaults.agreementBody || 'By signing below, the undersigned authorizes ProAction Properties to act according to the terms of this agreement and acknowledges receipt of all disclosures.')}</textarea>
          </div>
        </div>
      `,
      `<button class="btn btn-secondary" id="srCancelBtn">Cancel</button><button class="btn btn-primary" id="srSendBtn">${fi('paper-plane')} Create &amp; Send Signing Link</button>`,
      true
    );

    document.getElementById('srType').onchange = (e) => {
      document.getElementById('srTitle').value = `${e.target.value} — ProAction Properties`;
    };
    document.getElementById('srCancelBtn').onclick = closeModal;
    document.getElementById('srSendBtn').onclick = async () => {
      const btn = document.getElementById('srSendBtn');
      const errBox = document.getElementById('srErrBox');
      if (errBox) errBox.classList.add('hidden');
      const fd = new FormData();
      fd.append('agreementType', document.getElementById('srType').value);
      fd.append('title', document.getElementById('srTitle').value.trim());
      fd.append('signerName', document.getElementById('srName').value.trim());
      fd.append('signerEmail', document.getElementById('srEmail').value.trim());
      if (document.getElementById('srContactId').value) fd.append('contactId', document.getElementById('srContactId').value);
      if (document.getElementById('srPropId').value) fd.append('propertyId', document.getElementById('srPropId').value);
      if (defaults.sourceDocumentId) fd.append('sourceDocumentId', defaults.sourceDocumentId);
      fd.append('agreementBody', document.getElementById('srBody').value);
      const f = document.getElementById('srPdfFile').files[0];
      if (f) fd.append('file', f);

      const origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.textContent = 'Creating & Sending...';
      try {
        const res = await api('/api/signatures', { method: 'POST', body: fd });
        closeModal();
        showToast('Signature request created!');
        openModal(
          'Signature Request Confirmed & Link Ready',
          `<p style="margin-top:0;">Everything is saved and updated! Share this secure signing link with <strong>${esc(res.signatureRequest.signer_name)}</strong> (${esc(res.signatureRequest.signer_email)}):</p>
           <input class="input" readonly value="${esc(window.location.origin + res.signingUrl)}" onclick="this.select()" />`,
          `<a href="${esc(res.signingUrl)}" target="_blank" class="btn btn-secondary">Open Signing Portal</a>
           <button class="btn btn-primary" id="doneSigModalBtn">Done</button>`
        );
        document.getElementById('doneSigModalBtn').onclick = () => {
          closeModal();
          if (state.view === 'signatures') renderSignaturesView();
          else if (state.view === 'property' && state.selectedPropertyId) renderPropertyDetail(state.selectedPropertyId);
        };
      } catch (err) {
        if (errBox) { errBox.textContent = err.message; errBox.classList.remove('hidden'); }
        showToast(err.message, true);
      } finally {
        if (document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = origHtml; }
      }
    };
  }

  /* ---------------- PUBLIC FORMS, HISTORICAL AUDIT & ADMIN BACKUPS ---------------- */
  async function renderAuditAndFormsView() {
    const el = document.getElementById('viewContent');
    const [subsRes, logsRes, outboxRes] = await Promise.all([
      api('/api/form-submissions'),
      api('/api/audit-logs?limit=120'),
      api('/api/emails/outbox')
    ]);

    const forms = [
      { key: 'new-lead', title: 'New Lead Registration Form', path: '/forms/new-lead.html', desc: 'Intake distressed leads & initialize Stage 1 checklists.' },
      { key: 'buyer', title: 'Buyer Information Form', path: '/forms/buyer.html', desc: 'Capture criteria, conditional pre-approval & POF files.' },
      { key: 'seller', title: 'Seller Information & Authorization Form', path: '/forms/seller.html', desc: 'Mortgage balance, hardship, foreclosure & mandatory Seller Authorization signature.' },
      { key: 'investor', title: 'Investor Information Form', path: '/forms/investor.html', desc: 'Entity details, buy-box, ROI targets & capital proof.' },
      { key: 'contact', title: 'Contact Us & Free Consultation', path: '/forms/contact.html', desc: 'Quick consultation request & direct contact message.' },
      { key: 'documents', title: 'Client Document Upload Portal', path: '/forms/documents.html', desc: 'Hardship letters, bank statements, pay stubs, taxes & notices.' }
    ];

    el.innerHTML = `
      <div class="card" style="margin-bottom:16px;">
        <div class="card-header">
          <div class="card-title-group">
            <div class="card-title-icon">${fi('form', true)}</div>
            <h2 class="card-title">6 Independent Public Data Collection Forms &amp; Embed Codes</h2>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <a href="/forms/" target="_blank" class="btn btn-secondary btn-sm">${fi('apps')} Open Public Forms Hub</a>
            ${state.user?.role === 'Admin' ? `<button id="formsBrandingBtn" class="btn btn-secondary btn-sm">${fi('picture')} Logo &amp; Favicon</button>` : ''}
            ${state.user?.role === 'Admin' ? `<button id="downloadDbBackupBtn" class="btn btn-primary btn-sm">${fi('download')} Download Database Backup</button>` : ''}
          </div>
        </div>
        <div class="card-body">
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;">
            ${forms.map((f) => `
              <div style="border:1px solid var(--border);border-radius:12px;padding:14px;background:#faf9ff;">
                <strong style="display:block;margin-bottom:4px;">${esc(f.title)}</strong>
                <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">${esc(f.desc)}</div>
                <div style="display:flex;gap:6px;flex-wrap:wrap;">
                  <a href="${esc(f.path)}" target="_blank" class="btn btn-primary btn-sm">${fi('arrow-up-right-from-square')} Open</a>
                  <button class="btn btn-secondary btn-sm" data-preview-form="${esc(f.key)}">${fi('eye')} Preview</button>
                  <button class="btn btn-secondary btn-sm" data-copy-form="${esc(window.location.origin + f.path)}">${fi('copy')} URL</button>
                  <button class="btn btn-secondary btn-sm" data-embed-form="${esc(f.key)}">${fi('code-simple')} Embed</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <div style="display:flex;gap:8px;margin-bottom:14px;">
        <button class="btn btn-sm ${auditTab === 'submissions' ? 'btn-primary' : 'btn-secondary'}" data-audit-tab="submissions">Preserved Form Submissions (${subsRes.submissions.length})</button>
        <button class="btn btn-sm ${auditTab === 'logs' ? 'btn-primary' : 'btn-secondary'}" data-audit-tab="logs">Field-Level Change Audit Trail (${logsRes.logs.length})</button>
        <button class="btn btn-sm ${auditTab === 'emails' ? 'btn-primary' : 'btn-secondary'}" data-audit-tab="emails">Notification Email Outbox (${outboxRes.emails.length})</button>
      </div>

      <div class="card">
        <div class="card-body" id="auditTabBody"></div>
      </div>
    `;

    el.querySelectorAll('[data-copy-form]').forEach((b) => {
      b.onclick = () => {
        navigator.clipboard?.writeText(b.dataset.copyForm);
        showToast('Public form link copied');
      };
    });
    el.querySelectorAll('[data-preview-form]').forEach((b) => {
      b.onclick = () => {
        const f = forms.find((x) => x.key === b.dataset.previewForm);
        if (!f) return;
        openModal(
          `Live Preview — ${f.title}`,
          `<iframe src="${esc(f.path)}?embed=1" style="width:100%;height:70vh;border:1px solid var(--border);border-radius:12px;background:#fff;"></iframe>`,
          `<a href="${esc(f.path)}" target="_blank" class="btn btn-secondary">${fi('arrow-up-right-from-square')} Open in New Tab</a><button class="btn btn-primary" id="closeFormPreviewBtn">Close</button>`,
          true
        );
        document.getElementById('closeFormPreviewBtn').onclick = closeModal;
      };
    });
    el.querySelectorAll('[data-embed-form]').forEach((b) => {
      b.onclick = () => {
        const f = forms.find((x) => x.key === b.dataset.embedForm);
        if (!f) return;
        const origin = window.location.origin;
        const widgetCode = `<div data-proaction-form="${f.key}"></div>\n<script src="${origin}/forms/embed.js" async></script>`;
        const iframeCode = `<iframe src="${origin}${f.path}?embed=1" title="${f.title}" style="width:100%;min-height:820px;border:0;border-radius:12px;" loading="lazy"></iframe>`;
        const apiUrl = `${origin}/api/forms/${f.key}`;
        openModal(
          `Embed Anywhere — ${f.title}`,
          `
            <div style="display:flex;flex-direction:column;gap:14px;">
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong style="font-size:13px;">1. Universal Auto-Resizing JS Widget (WordPress, GHL Funnels, Webflow, Wix, Shopify)</strong>
                  <button type="button" class="btn btn-primary btn-sm" data-copy-snippet="embWidgetTxt">${fi('copy')} Copy</button>
                </div>
                <textarea id="embWidgetTxt" class="textarea" rows="3" readonly onclick="this.select()">${esc(widgetCode)}</textarea>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong style="font-size:13px;">2. Standard Responsive Iframe Snippet</strong>
                  <button type="button" class="btn btn-secondary btn-sm" data-copy-snippet="embIframeTxt">${fi('copy')} Copy</button>
                </div>
                <textarea id="embIframeTxt" class="textarea" rows="3" readonly onclick="this.select()">${esc(iframeCode)}</textarea>
              </div>
              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                  <strong style="font-size:13px;">3. Direct Form Endpoint (POST multipart/form-data with CORS enabled)</strong>
                  <button type="button" class="btn btn-secondary btn-sm" data-copy-snippet="embApiTxt">${fi('copy')} Copy</button>
                </div>
                <input id="embApiTxt" class="input" readonly value="${esc(apiUrl)}" onclick="this.select()" />
              </div>
            </div>
          `,
          '<button class="btn btn-primary" id="closeEmbedModalBtn">Done</button>',
          true
        );
        document.getElementById('closeEmbedModalBtn').onclick = closeModal;
        document.getElementById('modalCard').querySelectorAll('[data-copy-snippet]').forEach((btn) => {
          btn.onclick = () => {
            const target = document.getElementById(btn.dataset.copySnippet);
            navigator.clipboard?.writeText(target.value);
            showToast('Embed code copied to clipboard');
          };
        });
      };
    });
    el.querySelectorAll('[data-audit-tab]').forEach((b) => {
      b.onclick = () => {
        auditTab = b.dataset.auditTab;
        renderAuditAndFormsView();
      };
    });

    if (document.getElementById('formsBrandingBtn')) {
      document.getElementById('formsBrandingBtn').onclick = () => openBrandingSettingsModal();
    }
    if (document.getElementById('downloadDbBackupBtn')) {
      document.getElementById('downloadDbBackupBtn').onclick = () => {
        window.open('/api/admin/backup', '_blank');
      };
    }

    const bodyEl = document.getElementById('auditTabBody');
    if (auditTab === 'submissions') {
      bodyEl.innerHTML = subsRes.submissions.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No form submissions captured yet.</p>' : `
        <div class="checklist-list">
          ${subsRes.submissions.map((s) => `
            <div class="checklist-row">
              <div>
                <strong>${esc(s.form_type.toUpperCase())}</strong> — ${esc(s.contact_name || s.submitter_name || 'Submitter')}
                <div style="font-size:12px;color:var(--text-muted);">${esc(s.submitter_email || '')} ${s.property_address ? `· Deal: ${esc(s.property_address)}` : ''} · ${esc(fmtDateTime(s.created_at))}</div>
              </div>
              <button class="btn btn-secondary btn-sm" data-inspect-sub="${esc(s.id)}">Inspect Payload</button>
            </div>
          `).join('')}
        </div>
      `;
      bodyEl.querySelectorAll('[data-inspect-sub]').forEach((b) => {
        b.onclick = () => {
          const s = subsRes.submissions.find((x) => x.id === b.dataset.inspectSub);
          if (s) openSubmissionInspectModal(s);
        };
      });
    } else if (auditTab === 'logs') {
      bodyEl.innerHTML = logsRes.logs.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No change audit entries recorded yet.</p>' : `
        <div class="timeline">
          ${logsRes.logs.map((a) => `
            <div class="timeline-item">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <strong>${esc(a.summary)}</strong>
                <span class="badge badge-purple">${esc(a.entity_type)}:${esc(a.action)}</span>
              </div>
              ${(a.old_value !== null || a.new_value !== null) ? `<div style="font-size:12px;color:var(--text-muted);margin-top:3px;"><code>${esc(a.old_value ?? 'Empty')}</code> → <code>${esc(a.new_value ?? 'Empty')}</code></div>` : ''}
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:4px;">${esc(a.actor_name || 'System')} · ${esc(fmtDateTime(a.created_at))}</div>
            </div>
          `).join('')}
        </div>
      `;
    } else {
      bodyEl.innerHTML = outboxRes.emails.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No automated emails triggered yet.</p>' : `
        <div class="checklist-list">
          ${outboxRes.emails.map((m) => `
            <div class="checklist-row">
              <div>
                <strong>${esc(m.subject)}</strong> ${statusBadge(m.status)}
                <div style="font-size:12px;color:var(--text-muted);">To: ${esc(m.recipient_email)} · ${esc(fmtDateTime(m.created_at))}</div>
                <div style="font-size:12px;margin-top:3px;white-space:pre-line;">${esc(m.body_text)}</div>
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }
  }

  /* ---------------- PERSISTENT NOTIFICATIONS CENTER ---------------- */
  let notifFilter = 'all';

  function refreshBellBadgeCount(unreadNotifs) {
    const dot = document.getElementById('topAlertDot');
    if (!dot) return;
    const s = state.latestDashboard?.summary || {};
    const total = (s.totalOverdueTasks || 0) + (s.overdueRemindersCount || 0) + (s.dueSoonRemindersCount || 0) + (s.criticalForeclosuresCount || 0) + Number(unreadNotifs || 0);
    if (total > 0) {
      dot.textContent = String(total);
      dot.classList.remove('hidden');
    } else {
      dot.classList.add('hidden');
    }
  }

  async function openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks) {
    const notifData = await api('/api/notifications?limit=40');
    const allItems = notifData.notifications || [];
    refreshBellBadgeCount(notifData.unreadCount);

    const filteredItems = allItems.filter((n) => {
      if (notifFilter === 'unread') return !n.is_read;
      if (notifFilter === 'leads') return ['new_lead', 'form_submitted', 'contact_created', 'opportunity_created'].includes(n.event_type);
      if (notifFilter === 'tasks') return ['task_assigned', 'task_overdue', 'task_due_soon', 'foreclosure_deadline', 'lead_assigned'].includes(n.event_type);
      if (notifFilter === 'sign') return ['document_signed', 'signature_requested'].includes(n.event_type);
      return true;
    });

    const desktopSupported = typeof window !== 'undefined' && 'Notification' in window;
    const desktopGranted = desktopSupported && window.Notification.permission === 'granted';

    openModal(
      `Notification & Deadline Center (${notifData.unreadCount} unread)`,
      `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap;">
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${[
              ['all', 'All'],
              ['unread', `Unread (${notifData.unreadCount})`],
              ['leads', 'Leads & Forms'],
              ['tasks', 'Tasks & Deadlines'],
              ['sign', 'E-Signatures']
            ].map(([k, lbl]) => `
              <button type="button" class="btn btn-sm ${notifFilter === k ? 'btn-primary' : 'btn-secondary'}" data-notif-filter="${k}">${lbl}</button>
            `).join('')}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary btn-sm" id="toggleNotifSoundModalBtn">${fi(window.proactionNotifAudio?.isEnabled?.() !== false ? 'volume' : 'volume-mute')} Sound: ${window.proactionNotifAudio?.isEnabled?.() !== false ? 'ON' : 'OFF'}</button>
            <button type="button" class="btn btn-secondary btn-sm" id="testNotifSoundBtn">${fi('play')} Test Alert</button>
            ${desktopSupported && !desktopGranted ? `<button type="button" class="btn btn-secondary btn-sm" id="enableDesktopNotifsBtn">${fi('bell')} Desktop Alerts</button>` : ''}
            <button type="button" class="btn btn-secondary btn-sm" id="checkDeadlinesNowBtn">${fi('clock')} Scan Deadlines</button>
            <button type="button" class="btn btn-secondary btn-sm" id="markAllNotifsReadBtn">${fi('check')} Mark All Read</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:14px;max-height:60vh;overflow-y:auto;">
          <div>
            <h4 style="margin:0 0 8px;">${fi('bell')} System &amp; Assignment Notifications (${filteredItems.length})</h4>
            ${filteredItems.length === 0 ? '<p style="color:var(--text-muted);margin:0;">No notifications in this filter.</p>' : `
              <div class="checklist-list">
                ${filteredItems.map((n) => `
                  <div class="checklist-row" style="${n.is_read ? '' : 'border-left:3px solid var(--primary);background:#faf9ff;'}">
                    <div>
                      <strong>${esc(n.title)}</strong> ${n.is_read ? '' : '<span class="badge badge-info">New</span>'}
                      <div style="font-size:12px;color:var(--text-muted);">${esc(n.message)} · ${esc(fmtDateTime(n.created_at))}</div>
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;">
                      ${!n.is_read ? `<button type="button" class="btn btn-secondary btn-sm" data-read-notif="${esc(n.id)}">Mark Read</button>` : ''}
                      ${n.entity_type && n.entity_id ? `<button type="button" class="btn btn-primary btn-sm" data-open-notif="${esc(n.id)}" data-ent-type="${esc(n.entity_type)}" data-ent-id="${esc(n.entity_id)}">Open</button>` : ''}
                    </div>
                  </div>
                `).join('')}
              </div>
            `}
          </div>

          <div>
            <h4 style="margin:0 0 8px;">${fi('alarm-exclamation')} Foreclosure &amp; Reminder Alerts (${criticalForeclosures.length + urgentReminders.length + overdueTasks.length})</h4>
            ${(criticalForeclosures.length + urgentReminders.length + overdueTasks.length) === 0 ? '<p style="color:var(--text-muted);margin:0;">No urgent deadlines right now.</p>' : `
              <div class="checklist-list">
                ${criticalForeclosures.map((f) => `
                  <div class="checklist-row">
                    <div><strong>${esc(f.address)}</strong> · Foreclosure ${esc(f.foreclosure_date)}</div>
                    <button class="btn btn-secondary btn-sm" data-alert-prop="${esc(f.id)}">Open</button>
                  </div>
                `).join('')}
                ${urgentReminders.map((r) => `
                  <div class="checklist-row">
                    <div><strong>${esc(r.title)}</strong> <span style="font-size:12px;color:var(--text-muted);">(${esc(r.property_address)})</span></div>
                    <button class="btn btn-secondary btn-sm" data-alert-prop="${esc(r.property_id)}" data-alert-tab="reminders">Open</button>
                  </div>
                `).join('')}
                ${overdueTasks.slice(0, 6).map((t) => `
                  <div class="checklist-row">
                    <div><strong>${esc(t.title)}</strong> <span style="font-size:12px;color:var(--text-muted);">(${esc(t.property_address)} · ${t.daysOverdue}d overdue)</span></div>
                    <button class="btn btn-secondary btn-sm" data-alert-prop="${esc(t.property_id)}" data-alert-stage="${t.stage_id}">Inspect</button>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      `,
      `<button class="btn btn-secondary" id="closeAlertsBtn">Close</button><button class="btn btn-primary" id="viewAllRemindersBtn">Open Reminders Queue</button>`,
      true
    );

    const modalCard = document.getElementById('modalCard');
    modalCard.querySelectorAll('[data-notif-filter]').forEach((b) => {
      b.onclick = () => {
        notifFilter = b.dataset.notifFilter;
        openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks);
      };
    });

    if (document.getElementById('toggleNotifSoundModalBtn')) {
      document.getElementById('toggleNotifSoundModalBtn').onclick = () => {
        const next = !(window.proactionNotifAudio?.isEnabled?.() !== false);
        window.proactionNotifAudio?.setEnabled?.(next);
        if (next) window.proactionNotifAudio?.play?.(true);
        showToast(next ? 'Notification sound enabled' : 'Notification sound muted');
        openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks);
      };
    }

    if (document.getElementById('testNotifSoundBtn')) {
      document.getElementById('testNotifSoundBtn').onclick = () => {
        window.proactionNotifAudio?.play?.(true);
        showToast('Test Notification: Short-sale alert sound is active!');
        if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
          try {
            new window.Notification('ProAction Properties CRM', {
              body: 'Real-time notifications and alert chimes are active.',
              icon: state.branding?.faviconUrl || '/api/branding/favicon'
            });
          } catch {
            // ignore
          }
        }
      };
    }

    if (document.getElementById('enableDesktopNotifsBtn')) {
      document.getElementById('enableDesktopNotifsBtn').onclick = async () => {
        const perm = await window.Notification.requestPermission();
        showToast(perm === 'granted' ? 'Desktop notifications enabled!' : 'Desktop notifications dismissed');
        openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks);
      };
    }

    document.getElementById('closeAlertsBtn').onclick = closeModal;
    document.getElementById('viewAllRemindersBtn').onclick = () => {
      closeModal();
      navigate('accountability');
    };
    document.getElementById('checkDeadlinesNowBtn').onclick = async () => {
      const r = await api('/api/notifications/check-deadlines', { method: 'POST' });
      showToast(`Checked deadlines (${r.generated} new alert(s))`);
      openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks);
    };
    document.getElementById('markAllNotifsReadBtn').onclick = async () => {
      await api('/api/notifications/read-all', { method: 'POST' });
      showToast('All notifications marked read');
      openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks);
    };
    modalCard.querySelectorAll('[data-read-notif]').forEach((btn) => {
      btn.onclick = async () => {
        await api(`/api/notifications/${encodeURIComponent(btn.dataset.readNotif)}/read`, { method: 'POST' });
        openNotificationsAndAlertsModal(urgentReminders, criticalForeclosures, overdueTasks);
      };
    });
    modalCard.querySelectorAll('[data-open-notif]').forEach((btn) => {
      btn.onclick = async () => {
        await api(`/api/notifications/${encodeURIComponent(btn.dataset.openNotif)}/read`, { method: 'POST' }).catch(() => {});
        closeModal();
        const et = btn.dataset.entType;
        const eid = btn.dataset.entId;
        if (et === 'property') {
          navigate('property', { propertyId: eid });
        } else if (et === 'contact') {
          await openContactDetail(eid);
        }
      };
    });
    modalCard.querySelectorAll('[data-alert-prop]').forEach((btn) => {
      btn.onclick = () => {
        closeModal();
        state.selectedPropertyTab = btn.dataset.alertTab || 'checklists';
        state.selectedStageInProperty = btn.dataset.alertStage ? Number(btn.dataset.alertStage) : null;
        navigate('property', { propertyId: btn.dataset.alertProp });
      };
    });
  }

  /* ---------------- PROPERTY WORKSPACE EXTENSIONS ---------------- */
  async function appendPropertyContactsAndSubmissionsPanel(container, data) {
    const p = data.property;
    const contactsRes = await api('/api/contacts');
    const allContacts = contactsRes.contacts || [];

    const wrapper = document.createElement('div');
    wrapper.style.marginTop = '16px';
    wrapper.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <div class="card-title-icon">${fi('users', true)}</div>
              <h3 class="card-title">Associated Contacts (${(data.contacts || []).length})</h3>
            </div>
          </div>
          <div class="card-body">
            <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
              <select id="propAddContactSel" class="input-select" style="flex:1;min-width:170px;">
                <option value="">Link existing contact...</option>
                ${allContacts.map((c) => `<option value="${esc(c.id)}">${esc(c.full_name)} (${esc(c.category)})</option>`).join('')}
              </select>
              <select id="propAddContactRole" class="input-select" style="width:110px;">
                <option value="Seller">Seller</option>
                <option value="Buyer">Buyer</option>
                <option value="Investor">Investor</option>
                <option value="Lead Contact">Lead</option>
              </select>
              <button id="propLinkContactBtn" class="btn btn-secondary btn-sm">${fi('plus')} Link</button>
            </div>
            ${(data.contacts || []).length === 0 ? '<p style="color:var(--text-muted);margin:0;">No contacts linked yet.</p>' : `
              <div class="checklist-list">
                ${data.contacts.map((c) => `
                  <div class="checklist-row">
                    <div>
                      <button type="button" class="text-link-btn" data-prop-open-contact="${esc(c.id)}" style="font-weight:700;font-size:13.5px;text-align:left;padding:0;color:var(--text);text-decoration:none;" title="Open ${esc(c.full_name)} details">${esc(c.full_name)}</button> ${categoryBadge(c.category)}
                      <div style="font-size:12px;color:var(--text-muted);">${esc(c.role_in_deal || '')} · ${esc(c.email || c.phone || '')}</div>
                    </div>
                    <button class="btn btn-secondary btn-sm" data-prop-open-contact="${esc(c.id)}">Profile</button>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div class="card-title-group">
              <div class="card-title-icon">${fi('form', true)}</div>
              <h3 class="card-title">Property Form Submissions (${(data.formSubmissions || []).length})</h3>
            </div>
          </div>
          <div class="card-body">
            ${(data.formSubmissions || []).length === 0 ? '<p style="color:var(--text-muted);margin:0;">No form submissions attached to this opportunity yet.</p>' : `
              <div class="checklist-list">
                ${data.formSubmissions.map((s) => `
                  <div class="checklist-row">
                    <div>
                      <strong>${esc(s.form_type.toUpperCase())} Form</strong>
                      <div style="font-size:12px;color:var(--text-muted);">${esc(s.submitter_name)} · ${esc(fmtDateTime(s.created_at))}</div>
                    </div>
                    <button class="btn btn-secondary btn-sm" data-prop-sub="${esc(s.id)}">Inspect</button>
                  </div>
                `).join('')}
              </div>
            `}
          </div>
        </div>
      </div>
    `;
    container.appendChild(wrapper);

    document.getElementById('propLinkContactBtn').onclick = async () => {
      const contactId = document.getElementById('propAddContactSel').value;
      const relationshipRole = document.getElementById('propAddContactRole').value;
      if (!contactId) return showToast('Select a contact first', true);
      await api(`/api/properties/${p.id}/contacts`, {
        method: 'POST',
        body: JSON.stringify({ contactId, relationshipRole })
      });
      await renderPropertyDetail(p.id);
      showFormConfirmation('Contact Linked to Property', 'The contact relationship has been saved and updated on this deal.');
    };
    wrapper.querySelectorAll('[data-prop-open-contact]').forEach((b) => {
      b.onclick = () => openContactDetail(b.dataset.propOpenContact);
    });
    wrapper.querySelectorAll('[data-prop-sub]').forEach((b) => {
      b.onclick = () => {
        const sub = data.formSubmissions.find((s) => s.id === b.dataset.propSub);
        if (sub) openSubmissionInspectModal(sub);
      };
    });
  }

  function formatFileSize(bytes) {
    const b = Number(bytes || 0);
    if (!b) return '0 KB';
    if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
    return `${Math.max(1, Math.round(b / 1024))} KB`;
  }

  function computeDocumentReadiness(data) {
    const docs = data.documents || [];
    const sigs = data.signatureRequests || [];
    const coreCategories = [
      'Authorization & Hardship',
      'Contracts & Agreements',
      'Short Sale Package',
      'Lender Approvals',
      'Photos',
      'Title & Settlement',
      'Repair Estimates',
      'Inspection Reports'
    ];
    const countsByCat = {};
    coreCategories.forEach((cat) => { countsByCat[cat] = 0; });
    docs.forEach((d) => {
      const c = d.category || 'Other';
      countsByCat[c] = (countsByCat[c] || 0) + 1;
    });
    const coveredCount = coreCategories.filter((cat) => countsByCat[cat] > 0).length;
    const readinessPct = Math.round((coveredCount / coreCategories.length) * 100);
    const signedDocs = docs.filter((d) => String(d.status || '').toLowerCase() === 'signed').length;
    const approvedDocs = docs.filter((d) => String(d.status || '').toLowerCase() === 'approved').length;
    const pendingDocs = docs.filter((d) => String(d.status || '').toLowerCase() === 'pending review').length;
    const signedSigs = sigs.filter((s) => s.status === 'signed').length;
    return { docs, sigs, coreCategories, countsByCat, coveredCount, readinessPct, signedDocs, approvedDocs, pendingDocs, signedSigs };
  }

  function openDocumentReportModal(data) {
    const p = data.property;
    const report = computeDocumentReadiness(data);
    const fmtMoney = (v) => (v != null && v !== '' ? `$${Number(v).toLocaleString()}` : 'N/A');
    const brandName = state.branding?.brandName || 'ProAction Properties';
    const logoUrl = state.branding?.logoUrl || '/api/branding/logo';
    const wmEnabled = state.branding?.pdfWatermarkEnabled !== false;
    const wmOpacity = Math.max(0.02, Math.min(0.25, Number(state.branding?.pdfWatermarkOpacity) || 0.08));

    openModal(
      `Executive Document & Package Report — ${p.address}`,
      `
        <div id="docReportPrintableArea" class="doc-report-shell">
          ${wmEnabled ? `<img src="${esc(logoUrl)}" alt="" class="doc-report-watermark" style="opacity:${wmOpacity};" />` : ''}
          <div class="doc-report-banner">
            <div class="doc-report-banner-left">
              <img src="${esc(logoUrl)}" alt="${esc(brandName)}" class="doc-report-logo-badge" />
              <div>
                <div style="font-size:11px;font-weight:700;letter-spacing:0.6px;color:#fcd34d;text-transform:uppercase;">${esc(brandName)} · Transaction Document Report</div>
                <h2 style="margin:5px 0 4px;font-size:21px;color:#ffffff;">${esc(p.address)}</h2>
                <div style="font-size:12.5px;color:#cbd5e1;">
                  ${esc(p.city || '')}${p.state ? ', ' + esc(p.state) : ''} ${esc(p.zip || '')} · Seller: <strong>${esc(p.seller_name || 'N/A')}</strong> · Lender: <strong>${esc(p.lender_name || 'N/A')}</strong>
                </div>
                <div style="font-size:12px;color:#94a3b8;margin-top:4px;">
                  Est. Value: ${fmtMoney(p.estimated_value)} · Payoff: ${fmtMoney(p.mortgage_balance)} · Auction Date: ${esc(p.foreclosure_date || 'Not Scheduled')}
                </div>
              </div>
            </div>
            <div class="doc-report-banner-meta">
              <span class="badge badge-purple" style="font-size:12px;">Stage ${p.current_stage_id}: ${esc(p.stage_name || '')}</span>
              <div style="font-size:11.5px;color:#cbd5e1;">Generated ${esc(fmtDateTime(new Date().toISOString()))}</div>
            </div>
          </div>

          <div class="doc-kpi-grid">
            <div class="doc-kpi-card">
              <div class="kpi-val">${report.docs.length}</div>
              <div class="kpi-lbl">Total Archived Files</div>
            </div>
            <div class="doc-kpi-card" style="border-top-color:var(--success);">
              <div class="kpi-val" style="color:var(--success);">${report.signedDocs + report.signedSigs}</div>
              <div class="kpi-lbl">Signed Docs &amp; E-Signs</div>
            </div>
            <div class="doc-kpi-card" style="border-top-color:#2d7cf6;">
              <div class="kpi-val" style="color:var(--primary);">${report.approvedDocs}</div>
              <div class="kpi-lbl">Approved Files</div>
            </div>
            <div class="doc-kpi-card" style="border-top-color:${report.readinessPct >= 75 ? 'var(--success)' : '#d97706'};">
              <div class="kpi-val" style="color:${report.readinessPct >= 75 ? 'var(--success)' : '#d97706'};">${report.readinessPct}%</div>
              <div class="kpi-lbl">Package Readiness (${report.coveredCount}/${report.coreCategories.length})</div>
            </div>
          </div>

          <div class="card" style="margin-bottom:14px;">
            <div class="card-body">
              <div style="display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:700;">
                <span>Short-Sale &amp; Transaction Package Category Coverage</span>
                <span>${report.coveredCount} of ${report.coreCategories.length} categories covered (${report.readinessPct}%)</span>
              </div>
              <div class="doc-readiness-track">
                <div class="doc-readiness-fill" style="width:${report.readinessPct}%;"></div>
              </div>
              <div class="doc-cat-grid">
                ${report.coreCategories.map((cat) => {
                  const cnt = report.countsByCat[cat] || 0;
                  return `
                    <div class="doc-cat-pill ${cnt > 0 ? 'ready' : 'missing'}">
                      <span>${esc(cat)}</span>
                      <span>${cnt > 0 ? `${cnt} file` : 'Missing'}</span>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="card" style="margin-bottom:14px;">
            <div class="card-header">
              <div class="card-title-group">
                <div class="card-title-icon">${fi('folder-open', true)}</div>
                <h3 class="card-title">Complete Document Inventory (${report.docs.length})</h3>
              </div>
            </div>
            <div class="card-body">
              ${report.docs.length === 0 ? '<p style="margin:0;color:var(--text-muted);">No documents uploaded to this property yet.</p>' : `
                <div class="table-wrap">
                  <table class="doc-report-table">
                    <thead>
                      <tr>
                        <th>Document Title</th>
                        <th class="col-center">Ver.</th>
                        <th>Category</th>
                        <th class="col-center">Status</th>
                        <th class="col-center">Stage</th>
                        <th class="col-right">Size</th>
                        <th>Uploaded By &amp; Date</th>
                        <th class="col-right">File</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${report.docs.map((d) => `
                        <tr>
                          <td><strong>${esc(d.title)}</strong><br><span style="font-size:11.5px;color:var(--text-muted);">${esc(d.original_filename)}</span></td>
                          <td class="col-center"><span class="badge badge-neutral">v${d.version_number || 1}</span></td>
                          <td>${esc(d.category)}</td>
                          <td class="col-center">${statusBadge(d.status || 'Approved')}</td>
                          <td class="col-center">Stage ${d.stage_id || '—'}</td>
                          <td class="col-right">${formatFileSize(d.size_bytes)}</td>
                          <td>${esc(d.uploaded_by_name || 'System')}<br><span style="font-size:11.5px;color:var(--text-muted);">${esc(fmtDateTime(d.created_at))}</span></td>
                          <td class="col-right">${d.canAccess ? `<a href="${esc(d.downloadUrl)}" target="_blank" class="btn btn-secondary btn-sm">${fi('download')}</a>` : `<span class="badge badge-danger">Restricted</span>`}</td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `}
            </div>
          </div>

          <div class="card">
            <div class="card-header">
              <div class="card-title-group">
                <div class="card-title-icon">${fi('shield-check', true)}</div>
                <h3 class="card-title">Electronic Signature &amp; Audit Verification (${report.sigs.length})</h3>
              </div>
            </div>
            <div class="card-body">
              ${report.sigs.length === 0 ? '<p style="margin:0;color:var(--text-muted);">No E-Signature agreements recorded for this deal yet.</p>' : `
                <div class="table-wrap">
                  <table class="doc-report-table">
                    <thead>
                      <tr>
                        <th>Agreement Title</th>
                        <th>Signer</th>
                        <th class="col-center">Status</th>
                        <th>Timestamp</th>
                        <th class="col-right">Verification Hash / Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${report.sigs.map((sr) => `
                        <tr>
                          <td><strong>${esc(sr.title)}</strong><br><span style="font-size:11.5px;color:var(--text-muted);">${esc(sr.agreement_type)}</span></td>
                          <td>${esc(sr.signer_name)}<br><span style="font-size:11.5px;color:var(--text-muted);">${esc(sr.signer_email)}</span></td>
                          <td class="col-center">${statusBadge(sr.status)}</td>
                          <td>${esc(fmtDateTime(sr.signed_at || sr.created_at))}</td>
                          <td class="col-right">
                            ${sr.signed_sha256 ? `<code style="font-size:10.5px;">${esc(sr.signed_sha256.slice(0, 18))}…</code> ` : ''}
                            ${sr.signed_document_id ? `<a href="/api/documents/${esc(sr.signed_document_id)}/download" target="_blank" class="btn btn-primary btn-sm">Certificate PDF</a>` : ''}
                          </td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `}
            </div>
          </div>
          ${state.branding?.hasFooter && state.branding?.footerUrl ? `
            <div style="margin-top:16px;padding-top:12px;border-top:1px solid var(--border);text-align:center;">
              <img src="${esc(state.branding.footerUrl)}" alt="Document Footer" style="max-width:100%;max-height:84px;object-fit:contain;" />
            </div>
          ` : ''}
        </div>
      `,
      `<button type="button" class="btn btn-secondary" id="docRepCsvBtn">${fi('file-export')} Export CSV Log</button>
       <button type="button" class="btn btn-primary" id="docRepPrintBtn">${fi('print')} Print / Save as PDF</button>
       <button type="button" class="btn btn-secondary" id="docRepCloseBtn">Close</button>`,
      true
    );

    document.getElementById('docRepCloseBtn').onclick = closeModal;
    document.getElementById('docRepPrintBtn').onclick = () => {
      document.body.classList.add('printing-doc-report');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-doc-report'), 400);
    };
    document.getElementById('docRepCsvBtn').onclick = () => {
      const escCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const header = ['Document Title', 'Filename', 'Version', 'Category', 'Status', 'Stage', 'Uploaded By', 'Size Bytes', 'Created At'].join(',');
      const rows = report.docs.map((d) => [
        escCsv(d.title),
        escCsv(d.original_filename),
        `v${d.version_number || 1}`,
        escCsv(d.category),
        escCsv(d.status || 'Approved'),
        d.stage_id || '',
        escCsv(d.uploaded_by_name),
        d.size_bytes || 0,
        escCsv(d.created_at)
      ].join(','));
      const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `document-report-${p.id}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };
  }

  function enhancePropertyDocumentsContainer(container, data) {
    const p = data.property;
    const report = computeDocumentReadiness(data);

    const headerBtn = document.getElementById('propHeaderDocReportBtn');
    if (headerBtn) headerBtn.onclick = () => openDocumentReportModal(data);

    const summaryCard = document.createElement('div');
    summaryCard.className = 'card';
    summaryCard.style.marginTop = '16px';
    summaryCard.innerHTML = `
      <div class="doc-report-banner" style="border-radius:16px 16px 0 0;">
        <div>
          <div style="font-size:11px;font-weight:700;letter-spacing:0.5px;color:#fcd34d;text-transform:uppercase;">Short-Sale Package &amp; Document Readiness</div>
          <h3 style="margin:4px 0 2px;font-size:17px;color:#ffffff;">${report.readinessPct}% Package Coverage (${report.coveredCount} of ${report.coreCategories.length} Key Categories)</h3>
          <div style="font-size:12.5px;color:#cbd5e1;">${report.docs.length} Total Files · ${report.signedDocs + report.signedSigs} Signed · ${report.approvedDocs} Approved · ${report.pendingDocs} Pending Review</div>
        </div>
        <button type="button" id="openFullDocReportBtn" class="btn btn-primary btn-sm" style="background:linear-gradient(135deg,#f59e0b,#d97706);border:0;">
          ${fi('chart-pie-alt')} View Full Document Report &amp; Print
        </button>
      </div>
      <div class="card-body">
        <div class="doc-readiness-track">
          <div class="doc-readiness-fill" style="width:${report.readinessPct}%;"></div>
        </div>
        <div class="doc-cat-grid">
          ${report.coreCategories.map((cat) => {
            const cnt = report.countsByCat[cat] || 0;
            return `
              <div class="doc-cat-pill ${cnt > 0 ? 'ready' : 'missing'}">
                <span>${esc(cat)}</span>
                <span>${cnt > 0 ? `${cnt} file` : 'Needed'}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;
    container.appendChild(summaryCard);
    document.getElementById('openFullDocReportBtn').onclick = () => openDocumentReportModal(data);

    const panel = document.createElement('div');
    panel.className = 'card';
    panel.style.marginTop = '16px';
    panel.innerHTML = `
      <div class="card-header">
        <div class="card-title-group">
          <div class="card-title-icon">${fi('file-edit', true)}</div>
          <h3 class="card-title">Document Versioning &amp; Property E-Signatures (${(data.signatureRequests || []).length})</h3>
        </div>
        <button id="propSendEsignBtn" class="btn btn-primary btn-sm">${fi('plus')} Request E-Signature</button>
      </div>
      <div class="card-body">
        ${data.documents.length > 0 ? `
          <div style="margin-bottom:14px;">
            <strong style="font-size:12.5px;">Version Control &amp; Status Actions:</strong>
            <div class="checklist-list" style="margin-top:8px;">
              ${data.documents.map((doc) => `
                <div class="checklist-row">
                  <div>
                    <strong>${esc(doc.title)}</strong> <span class="badge badge-neutral">v${doc.version_number || 1}</span> ${statusBadge(doc.status)}
                    <div style="font-size:12px;color:var(--text-muted);">${esc(doc.original_filename)}</div>
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    <button class="btn btn-secondary btn-sm" data-doc-newver="${esc(doc.id)}">${fi('plus')} New Version</button>
                    <button class="btn btn-secondary btn-sm" data-doc-history="${esc(doc.id)}">${fi('time-past')} Versions</button>
                    <button class="btn btn-secondary btn-sm" data-doc-esign="${esc(doc.id)}">${fi('file-edit')} E-Sign</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
        ${(data.signatureRequests || []).length === 0 ? '<p style="color:var(--text-muted);margin:0;">No signature requests sent for this opportunity yet.</p>' : `
          <strong style="font-size:12.5px;">Sent Signature Requests:</strong>
          <div class="checklist-list" style="margin-top:8px;">
            ${data.signatureRequests.map((sr) => `
              <div class="checklist-row">
                <div>
                  <strong>${esc(sr.title)}</strong> ${statusBadge(sr.status)}
                  <div style="font-size:12px;color:var(--text-muted);">${esc(sr.signer_name)} (${esc(sr.signer_email)}) · ${sr.signed_at ? `Signed ${esc(fmtDateTime(sr.signed_at))}` : `Sent ${esc(fmtDateTime(sr.created_at))}`}</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <a href="/sign.html?token=${encodeURIComponent(sr.signing_token)}" target="_blank" class="btn btn-secondary btn-sm">Open Link</a>
                  ${sr.signed_document_id ? `<a href="/api/documents/${esc(sr.signed_document_id)}/download" target="_blank" class="btn btn-primary btn-sm">Signed PDF</a>` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;
    container.appendChild(panel);

    document.getElementById('propSendEsignBtn').onclick = () => openSendSignatureModal({
      propertyId: p.id,
      contactId: p.primary_contact_id || '',
      signerName: p.seller_name || '',
      signerEmail: p.seller_email || ''
    });
    panel.querySelectorAll('[data-doc-newver]').forEach((b) => {
      b.onclick = () => openNewVersionModal(b.dataset.docNewver, () => renderPropertyDetail(p.id));
    });
    panel.querySelectorAll('[data-doc-history]').forEach((b) => {
      b.onclick = () => openVersionHistoryModal(b.dataset.docHistory);
    });
    panel.querySelectorAll('[data-doc-esign]').forEach((b) => {
      b.onclick = () => {
        const doc = data.documents.find((d) => d.id === b.dataset.docEsign);
        openSendSignatureModal({
          propertyId: p.id,
          contactId: doc?.contact_id || p.primary_contact_id || '',
          signerName: p.seller_name || '',
          signerEmail: p.seller_email || '',
          sourceDocumentId: doc?.id,
          title: doc ? doc.title : undefined
        });
      };
    });
  }

  function appendPropertyFieldAuditLog(container, data) {
    const logs = data.auditLogs || [];
    if (logs.length === 0) return;
    const card = document.createElement('div');
    card.className = 'card';
    card.style.marginTop = '16px';
    card.innerHTML = `
      <div class="card-header">
        <div class="card-title-group">
          <div class="card-title-icon">${fi('shield-check', true)}</div>
          <h3 class="card-title">Field-Level Change Audit History (${logs.length})</h3>
        </div>
      </div>
      <div class="card-body">
        <div class="timeline">
          ${logs.map((a) => `
            <div class="timeline-item">
              <strong>${esc(a.summary)}</strong>
              ${(a.old_value !== null || a.new_value !== null) ? `<div style="font-size:12px;color:var(--text-muted);margin-top:2px;"><code>${esc(a.old_value ?? 'Empty')}</code> → <code>${esc(a.new_value ?? 'Empty')}</code></div>` : ''}
              <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">${esc(a.actor_name || 'System')} · ${esc(fmtDateTime(a.created_at))}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;
    container.appendChild(card);
  }

  return {
    renderContactsView,
    openContactDetail,
    renderSignaturesView,
    renderAuditAndFormsView,
    openNotificationsAndAlertsModal,
    appendPropertyContactsAndSubmissionsPanel,
    enhancePropertyDocumentsContainer,
    appendPropertyFieldAuditLog
  };
}
