const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const { generateSignedPdf } = require('./pdf');
const { createNotification, sendEmail, checkDeadlinesAndGenerateNotifications } = require('./notify');
const { CONTACT_CATEGORIES, DOCUMENT_STATUSES, AGREEMENT_TYPES } = require('./seedData');

function normalizePhone(phone) {
  return String(phone || '').replace(/\D/g, '');
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function resolveDocDiskPath(uploadDir, doc) {
  if (!uploadDir) return null;
  if (doc.property_id) {
    return path.join(uploadDir, doc.property_id, doc.stored_filename);
  }
  if (doc.contact_id) {
    return path.join(uploadDir, `contact-${doc.contact_id}`, doc.stored_filename);
  }
  const sigPath = path.join(uploadDir, 'signatures', doc.stored_filename);
  if (fs.existsSync(sigPath)) return sigPath;
  return path.join(uploadDir, 'general', doc.stored_filename);
}

function readUploadedBuffer(file) {
  if (!file) return null;
  if (file.buffer) return file.buffer;
  if (file.path && fs.existsSync(file.path)) return fs.readFileSync(file.path);
  return null;
}

function readDocBuffer(uploadDir, doc) {
  if (doc && doc.file_data) {
    return Buffer.isBuffer(doc.file_data) ? doc.file_data : Buffer.from(doc.file_data);
  }
  const diskPath = resolveDocDiskPath(uploadDir, doc);
  if (diskPath && fs.existsSync(diskPath)) {
    return fs.readFileSync(diskPath);
  }
  return null;
}

function persistFileLocallyIfWritable(db, uploadDir, folder, file, buffer) {
  const safeName = file.filename || `${Date.now()}-${crypto.randomUUID().slice(0, 6)}-${String(file.originalname || 'file').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  if (!uploadDir || db.driver === 'postgres' || process.env.VERCEL) {
    return safeName;
  }
  try {
    const targetDir = path.join(uploadDir, folder);
    fs.mkdirSync(targetDir, { recursive: true });
    const targetPath = path.join(targetDir, safeName);
    if (file.path && file.path !== targetPath && fs.existsSync(file.path)) {
      fs.renameSync(file.path, targetPath);
    } else if (buffer && !fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, buffer);
    }
  } catch {
    // Database BLOB (file_data) is primary storage; ignore best-effort local disk errors
  }
  return safeName;
}

function registerCrmModules({
  app,
  db,
  uploadDir,
  upload,
  uid,
  ah,
  requireAuth,
  requireAdmin,
  logActivity,
  createPropertyRecord,
  canAccessDocument
}) {
  const DEFAULT_BRAND_SVG = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e3a5f"/></linearGradient></defs><rect width="120" height="120" rx="26" fill="url(#g)"/><path d="M26 60L60 30L94 60V92H68V70H52V92H26Z" fill="#f59e0b"/><circle cx="60" cy="50" r="6" fill="#0f172a"/></svg>`,
    'utf8'
  );

  async function upsertAppSetting(key, val) {
    const nowIso = new Date().toISOString();
    const existing = await db.get('SELECT setting_key FROM app_settings WHERE setting_key = ?', [key]);
    if (existing) {
      await db.run('UPDATE app_settings SET setting_value = ?, updated_at = ? WHERE setting_key = ?', [String(val), nowIso, key]);
    } else {
      await db.run('INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)', [key, String(val), nowIso]);
    }
  }

  async function deleteAppSetting(key) {
    await db.run('DELETE FROM app_settings WHERE setting_key = ?', [key]);
  }

  async function getBrandingSettings() {
    const rows = await db.all(
      `SELECT setting_key, setting_value FROM app_settings
       WHERE setting_key IN (
         'brand_name', 'brand_sub', 'brand_logo_b64', 'brand_logo_mime',
         'brand_favicon_b64', 'brand_favicon_mime',
         'brand_footer_b64', 'brand_footer_mime',
         'brand_phone', 'brand_email', 'brand_address',
         'brand_logo_size', 'brand_pdf_logo_size', 'brand_pdf_logo_position',
         'brand_pdf_watermark_enabled', 'brand_pdf_watermark_opacity', 'brand_pdf_watermark_size',
         'branding_updated_at'
       )`
    );
    const map = Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]));
    const hasLogo = Boolean(map.brand_logo_b64);
    const hasFavicon = Boolean(map.brand_favicon_b64);
    const hasFooter = Boolean(map.brand_footer_b64);
    const clampNum = (v, min, max, def) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def;
    };
    const pos = ['left', 'center', 'right'].includes(map.brand_pdf_logo_position) ? map.brand_pdf_logo_position : 'left';
    return {
      brandName: map.brand_name || 'ProAction Properties',
      brandSub: map.brand_sub || 'Short-Sale CRM & Pipeline',
      brandPhone: map.brand_phone || '',
      brandEmail: map.brand_email || '',
      brandAddress: map.brand_address || '',
      logoSize: clampNum(map.brand_logo_size, 28, 56, 38),
      pdfLogoSize: clampNum(map.brand_pdf_logo_size, 24, 72, 36),
      pdfLogoPosition: pos,
      pdfWatermarkEnabled: map.brand_pdf_watermark_enabled !== 'false',
      pdfWatermarkOpacity: clampNum(map.brand_pdf_watermark_opacity, 0.02, 0.25, 0.065),
      pdfWatermarkSize: clampNum(map.brand_pdf_watermark_size, 110, 320, 210),
      hasLogo,
      hasFavicon,
      hasFooter,
      logoBuffer: hasLogo ? Buffer.from(map.brand_logo_b64, 'base64') : null,
      logoMime: map.brand_logo_mime || 'image/png',
      faviconBuffer: hasFavicon ? Buffer.from(map.brand_favicon_b64, 'base64') : null,
      faviconMime: map.brand_favicon_mime || 'image/png',
      footerBuffer: hasFooter ? Buffer.from(map.brand_footer_b64, 'base64') : null,
      footerMime: map.brand_footer_mime || 'image/png',
      updatedAt: map.branding_updated_at || 'default'
    };
  }

  function serializeBrandingMeta(b) {
    const ver = encodeURIComponent(b.updatedAt);
    return {
      brandName: b.brandName,
      brandSub: b.brandSub,
      brandPhone: b.brandPhone,
      brandEmail: b.brandEmail,
      brandAddress: b.brandAddress,
      logoSize: b.logoSize,
      pdfLogoSize: b.pdfLogoSize,
      pdfLogoPosition: b.pdfLogoPosition,
      pdfWatermarkEnabled: b.pdfWatermarkEnabled,
      pdfWatermarkOpacity: b.pdfWatermarkOpacity,
      pdfWatermarkSize: b.pdfWatermarkSize,
      hasLogo: b.hasLogo,
      hasFavicon: b.hasFavicon,
      hasFooter: b.hasFooter,
      logoUrl: `/api/branding/logo?v=${ver}`,
      faviconUrl: `/api/branding/favicon?v=${ver}`,
      footerUrl: b.hasFooter ? `/api/branding/footer?v=${ver}` : null,
      updatedAt: b.updatedAt
    };
  }

  async function recordAuditLog({
    entityType,
    entityId,
    action,
    fieldName = null,
    oldValue = null,
    newValue = null,
    summary,
    actor = null,
    metadata = {}
  }) {
    await db.run(
      `INSERT INTO entity_audit_logs (
         id, entity_type, entity_id, action, field_name, old_value, new_value,
         summary, actor_id, actor_name, metadata_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uid('aud'),
        entityType,
        String(entityId),
        action,
        fieldName,
        oldValue === null || oldValue === undefined ? null : String(oldValue),
        newValue === null || newValue === undefined ? null : String(newValue),
        summary,
        actor?.id || null,
        actor?.name || 'System',
        JSON.stringify(metadata),
        new Date().toISOString()
      ]
    );
  }

  async function recordEntityDiffs({ entityType, entityId, oldObj, newObj, fieldMap, actor }) {
    const changes = [];
    for (const [key, label] of Object.entries(fieldMap)) {
      const prev = oldObj[key] ?? '';
      const next = newObj[key] ?? '';
      if (String(prev) !== String(next)) {
        await recordAuditLog({
          entityType,
          entityId,
          action: 'field_updated',
          fieldName: key,
          oldValue: prev,
          newValue: next,
          summary: `${label} changed from "${prev || 'empty'}" to "${next || 'empty'}"`,
          actor
        });
        changes.push({ field: key, label, from: prev, to: next });
      }
    }
    return changes;
  }

  async function findDuplicateContacts({ email = '', phone = '' }) {
    const cleanEmail = normalizeEmail(email);
    const digits = normalizePhone(phone);
    const all = await db.all('SELECT * FROM contacts ORDER BY created_at DESC');
    return all.filter((c) => {
      if (cleanEmail && normalizeEmail(c.email) === cleanEmail) return true;
      if (digits.length >= 7 && normalizePhone(c.phone) === digits) return true;
      return false;
    });
  }

  async function linkContactToProperty(propertyId, contactId, relationshipRole = 'Seller', isPrimary = false) {
    const existing = await db.get(
      `SELECT id FROM opportunity_contacts
       WHERE property_id = ? AND contact_id = ? AND relationship_role = ?`,
      [propertyId, contactId, relationshipRole]
    );
    if (existing) return existing.id;

    const linkId = uid('oc');
    await db.run(
      `INSERT INTO opportunity_contacts (id, property_id, contact_id, relationship_role, is_primary, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [linkId, propertyId, contactId, relationshipRole, isPrimary ? 1 : 0, new Date().toISOString()]
    );

    if (isPrimary) {
      await db.run('UPDATE properties SET primary_contact_id = ? WHERE id = ? AND primary_contact_id IS NULL', [contactId, propertyId]);
    }
    return linkId;
  }

  async function upsertContactFromSubmission({
    category = 'General Lead',
    fullName,
    email = '',
    phone = '',
    companyEntity = '',
    mailingAddress = '',
    leadSource = 'Website Form',
    customFields = {},
    notes = '',
    actor = null
  }) {
    const matches = await findDuplicateContacts({ email, phone });
    const now = new Date().toISOString();

    if (matches.length > 0) {
      const existing = matches[0];
      let prevCustom = {};
      try {
        prevCustom = JSON.parse(existing.custom_fields_json || '{}');
      } catch {
        prevCustom = {};
      }
      const mergedCustom = { ...prevCustom };
      for (const [k, v] of Object.entries(customFields || {})) {
        if (v !== undefined && v !== null && v !== '') {
          mergedCustom[k] = v;
        }
      }

      const nextPhone = existing.phone || String(phone || '').trim();
      const nextEmail = existing.email || String(email || '').trim();
      const nextCompany = existing.company_entity || String(companyEntity || '').trim();
      const nextMailing = existing.mailing_address || String(mailingAddress || '').trim();

      await db.run(
        `UPDATE contacts
         SET phone = ?, email = ?, company_entity = ?, mailing_address = ?,
             custom_fields_json = ?, updated_at = ?
         WHERE id = ?`,
        [nextPhone, nextEmail, nextCompany, nextMailing, JSON.stringify(mergedCustom), now, existing.id]
      );

      await recordAuditLog({
        entityType: 'contact',
        entityId: existing.id,
        action: 'submission_merged',
        summary: `New ${category} form submission matched & linked to existing contact "${existing.full_name}" (previous data preserved).`,
        actor: actor || { id: null, name: 'Public Form' },
        metadata: { formCategory: category, leadSource }
      });

      const refreshed = await db.get('SELECT * FROM contacts WHERE id = ?', [existing.id]);
      return { contact: refreshed, created: false };
    }

    const contactId = uid('cnt');
    const cleanCategory = CONTACT_CATEGORIES.includes(category) ? category : 'General Lead';
    await db.run(
      `INSERT INTO contacts (
         id, category, full_name, email, phone, company_entity, mailing_address,
         lead_source, assigned_to_id, status, custom_fields_json, notes, created_by_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 'active', ?, ?, ?, ?, ?)`,
      [
        contactId,
        cleanCategory,
        String(fullName || 'Unnamed Contact').trim(),
        String(email || '').trim(),
        String(phone || '').trim(),
        String(companyEntity || '').trim(),
        String(mailingAddress || '').trim(),
        String(leadSource || 'Website Form').trim(),
        JSON.stringify(customFields || {}),
        String(notes || '').trim(),
        actor?.id || null,
        now,
        now
      ]
    );

    const created = await db.get('SELECT * FROM contacts WHERE id = ?', [contactId]);
    await recordAuditLog({
      entityType: 'contact',
      entityId: contactId,
      action: 'created',
      summary: `Created ${cleanCategory} contact: ${created.full_name}`,
      actor: actor || { id: null, name: 'Public Form' }
    });

    await createNotification(db, {
      eventType: 'contact_created',
      title: `New ${cleanCategory} Contact: ${created.full_name}`,
      message: `Source: ${created.lead_source}${created.email ? ` · ${created.email}` : ''}`,
      entityType: 'contact',
      entityId: contactId
    });

    return { contact: created, created: true };
  }

  /* ---------------- CONTACTS & LEAD MANAGEMENT ---------------- */
  app.get('/api/contacts', requireAuth, ah(async (req, res) => {
    const { category, search, q, assignedToId, sort = 'newest' } = req.query;
    const searchTerm = search || q || '';
    let sql = `
      SELECT c.*, tm.name AS assigned_to_name
      FROM contacts c
      LEFT JOIN team_members tm ON tm.id = c.assigned_to_id
      WHERE 1=1
    `;
    const params = [];
    if (category) {
      sql += ' AND c.category = ?';
      params.push(category);
    }
    if (assignedToId) {
      sql += ' AND c.assigned_to_id = ?';
      params.push(assignedToId);
    }
    if (searchTerm) {
      sql += ' AND (lower(c.full_name) LIKE ? OR lower(c.email) LIKE ? OR lower(c.phone) LIKE ? OR lower(c.company_entity) LIKE ? OR lower(c.lead_source) LIKE ?)';
      const pat = `%${String(searchTerm).toLowerCase()}%`;
      params.push(pat, pat, pat, pat, pat);
    }
    if (sort === 'name' || sort === 'name_asc') sql += ' ORDER BY lower(c.full_name) ASC';
    else if (sort === 'updated' || sort === 'updated_desc') sql += ' ORDER BY c.updated_at DESC';
    else sql += ' ORDER BY c.created_at DESC';

    const rows = await db.all(sql, params);
    const links = await db.all('SELECT property_id, contact_id FROM opportunity_contacts');
    const docs = await db.all('SELECT contact_id FROM property_documents WHERE contact_id IS NOT NULL AND is_latest = 1');
    const subs = await db.all('SELECT contact_id FROM form_submissions WHERE contact_id IS NOT NULL');

    const contacts = rows.map((c) => {
      const oppIds = new Set(links.filter((l) => l.contact_id === c.id).map((l) => l.property_id));
      let customFields = {};
      try { customFields = JSON.parse(c.custom_fields_json || '{}'); } catch { customFields = {}; }
      return {
        ...c,
        customFields,
        opportunityCount: oppIds.size,
        opportunity_count: oppIds.size,
        documentCount: docs.filter((d) => d.contact_id === c.id).length,
        submissionCount: subs.filter((s) => s.contact_id === c.id).length
      };
    });

    res.json({ contacts });
  }));

  app.get('/api/contacts/duplicates', requireAuth, ah(async (req, res) => {
    const { email = '', phone = '' } = req.query;
    if (email || phone) {
      return res.json({ matches: await findDuplicateContacts({ email, phone }) });
    }

    const all = await db.all('SELECT * FROM contacts ORDER BY created_at ASC');
    const byKey = new Map();
    for (const c of all) {
      const em = normalizeEmail(c.email);
      const ph = normalizePhone(c.phone);
      if (em) {
        const k = `email:${em}`;
        byKey.set(k, [...(byKey.get(k) || []), c]);
      }
      if (ph.length >= 7) {
        const k = `phone:${ph}`;
        byKey.set(k, [...(byKey.get(k) || []), c]);
      }
    }
    const groups = [];
    for (const [key, items] of byKey.entries()) {
      if (items.length > 1) groups.push({ key, contacts: items });
    }
    res.json({ duplicateGroups: groups });
  }));

  app.post('/api/contacts', requireAuth, ah(async (req, res) => {
    const {
      category = 'General Lead',
      fullName,
      email = '',
      phone = '',
      companyEntity = '',
      mailingAddress = '',
      leadSource = 'Manual Entry',
      assignedToId = null,
      customFields = {},
      notes = '',
      allowDuplicate = false
    } = req.body || {};

    if (!fullName || !String(fullName).trim()) {
      return res.status(400).json({ error: 'Contact full name is required.' });
    }
    if (!CONTACT_CATEGORIES.includes(category)) {
      return res.status(400).json({ error: `Invalid category. Must be one of: ${CONTACT_CATEGORIES.join(', ')}` });
    }

    const duplicates = await findDuplicateContacts({ email, phone });
    if (duplicates.length > 0 && !allowDuplicate) {
      return res.status(409).json({
        error: 'Potential duplicate contact detected matching this email or phone.',
        duplicates
      });
    }

    const now = new Date().toISOString();
    const contactId = uid('cnt');
    await db.run(
      `INSERT INTO contacts (
         id, category, full_name, email, phone, company_entity, mailing_address,
         lead_source, assigned_to_id, status, custom_fields_json, notes, created_by_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`,
      [
        contactId,
        category,
        String(fullName).trim(),
        String(email).trim(),
        String(phone).trim(),
        String(companyEntity).trim(),
        String(mailingAddress).trim(),
        String(leadSource).trim(),
        assignedToId || null,
        JSON.stringify(customFields || {}),
        String(notes).trim(),
        req.currentUser.id,
        now,
        now
      ]
    );

    await recordAuditLog({
      entityType: 'contact',
      entityId: contactId,
      action: 'created',
      summary: `Created ${category} contact "${String(fullName).trim()}"`,
      actor: req.currentUser
    });

    await createNotification(db, {
      recipientUserId: assignedToId || null,
      eventType: 'contact_created',
      title: `New Contact: ${String(fullName).trim()}`,
      message: `${category} added by ${req.currentUser.name} (${leadSource}).`,
      entityType: 'contact',
      entityId: contactId
    });

    const created = await db.get('SELECT * FROM contacts WHERE id = ?', [contactId]);
    res.status(201).json({ contact: created });
  }));

  app.get('/api/contacts/:id', requireAuth, ah(async (req, res) => {
    const contact = await db.get(
      `SELECT c.*, tm.name AS assigned_to_name
       FROM contacts c
       LEFT JOIN team_members tm ON tm.id = c.assigned_to_id
       WHERE c.id = ?`,
      [req.params.id]
    );
    if (!contact) return res.status(404).json({ error: 'Contact not found' });

    const opportunities = await db.all(
      `SELECT p.*, ps.name AS stage_name, pip.name AS pipeline_name,
              oc.relationship_role, oc.is_primary, oc.id AS link_id
       FROM opportunity_contacts oc
       JOIN properties p ON p.id = oc.property_id
       JOIN pipeline_stages ps ON ps.id = p.current_stage_id
       LEFT JOIN pipelines pip ON pip.id = p.pipeline_id
       WHERE oc.contact_id = ?
       ORDER BY p.updated_at DESC`,
      [contact.id]
    );

    const formSubmissions = (await db.all(
      'SELECT * FROM form_submissions WHERE contact_id = ? ORDER BY created_at DESC',
      [contact.id]
    )).map((s) => ({
      ...s,
      payload: JSON.parse(s.payload_json || '{}'),
      attachments: JSON.parse(s.attachments_json || '[]')
    }));

    const rawDocs = await db.all(
      `SELECT id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
              category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
              uploaded_by_id, uploaded_by_name, notes, created_at
       FROM property_documents
       WHERE contact_id = ?
       ORDER BY created_at DESC`,
      [contact.id]
    );
    const documents = rawDocs.map((doc) => ({
      ...doc,
      canAccess: canAccessDocument(req.currentUser.role, doc.access_level),
      downloadUrl: canAccessDocument(req.currentUser.role, doc.access_level) ? `/api/documents/${doc.id}/download` : null
    }));

    const signatureRequests = await db.all(
      `SELECT id, signing_token, agreement_type, title, contact_id, property_id, source_document_id, signed_document_id,
              signer_name, signer_email, agreement_body, status, document_sha256, signed_sha256, signature_image_path,
              consent_accepted, consent_text, signer_ip, signer_user_agent, expires_at, viewed_at, signed_at,
              created_by_id, created_by_name, created_at
       FROM signature_requests WHERE contact_id = ? ORDER BY created_at DESC`,
      [contact.id]
    );

    const auditLogs = await db.all(
      `SELECT * FROM entity_audit_logs
       WHERE entity_type = 'contact' AND entity_id = ?
       ORDER BY created_at DESC`,
      [contact.id]
    );

    let customFields = {};
    try { customFields = JSON.parse(contact.custom_fields_json || '{}'); } catch { customFields = {}; }

    res.json({
      contact: { ...contact, customFields },
      opportunities,
      formSubmissions,
      submissions: formSubmissions,
      documents,
      signatureRequests,
      auditLogs
    });
  }));

  app.patch('/api/contacts/:id', requireAuth, ah(async (req, res) => {
    const existing = await db.get('SELECT * FROM contacts WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Contact not found' });

    const nextCategory = req.body.category && CONTACT_CATEGORIES.includes(req.body.category)
      ? req.body.category
      : existing.category;

    const nextCustom = req.body.customFields !== undefined
      ? JSON.stringify(req.body.customFields || {})
      : existing.custom_fields_json;

    const nextObj = {
      category: nextCategory,
      full_name: req.body.fullName !== undefined ? String(req.body.fullName).trim() : existing.full_name,
      email: req.body.email !== undefined ? String(req.body.email).trim() : existing.email,
      phone: req.body.phone !== undefined ? String(req.body.phone).trim() : existing.phone,
      company_entity: req.body.companyEntity !== undefined ? String(req.body.companyEntity).trim() : existing.company_entity,
      mailing_address: req.body.mailingAddress !== undefined ? String(req.body.mailingAddress).trim() : existing.mailing_address,
      lead_source: req.body.leadSource !== undefined ? String(req.body.leadSource).trim() : existing.lead_source,
      assigned_to_id: req.body.assignedToId !== undefined ? (req.body.assignedToId || null) : existing.assigned_to_id,
      status: req.body.status ?? existing.status,
      custom_fields_json: nextCustom,
      notes: req.body.notes !== undefined ? String(req.body.notes) : existing.notes
    };

    if (!nextObj.full_name) {
      return res.status(400).json({ error: 'Contact full name cannot be empty.' });
    }

    const now = new Date().toISOString();
    await db.run(
      `UPDATE contacts SET
         category = ?, full_name = ?, email = ?, phone = ?, company_entity = ?,
         mailing_address = ?, lead_source = ?, assigned_to_id = ?, status = ?,
         custom_fields_json = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextObj.category, nextObj.full_name, nextObj.email, nextObj.phone, nextObj.company_entity,
        nextObj.mailing_address, nextObj.lead_source, nextObj.assigned_to_id, nextObj.status,
        nextObj.custom_fields_json, nextObj.notes, now, existing.id
      ]
    );

    await recordEntityDiffs({
      entityType: 'contact',
      entityId: existing.id,
      oldObj: existing,
      newObj: nextObj,
      fieldMap: {
        category: 'Category',
        full_name: 'Full Name',
        email: 'Email',
        phone: 'Phone',
        company_entity: 'Company / Entity',
        mailing_address: 'Mailing Address',
        lead_source: 'Lead Source',
        assigned_to_id: 'Assigned To',
        status: 'Status',
        notes: 'Notes',
        custom_fields_json: 'Custom Information'
      },
      actor: req.currentUser
    });

    if (nextObj.assigned_to_id && nextObj.assigned_to_id !== existing.assigned_to_id) {
      await createNotification(db, {
        recipientUserId: nextObj.assigned_to_id,
        eventType: 'lead_assigned',
        title: `Contact Assigned: ${nextObj.full_name}`,
        message: `${req.currentUser.name} assigned ${nextObj.category} contact to you.`,
        entityType: 'contact',
        entityId: existing.id
      });
    }

    const updated = await db.get('SELECT * FROM contacts WHERE id = ?', [existing.id]);
    res.json({ contact: updated });
  }));

  app.delete('/api/contacts/:id', requireAuth, requireAdmin, ah(async (req, res) => {
    const existing = await db.get('SELECT * FROM contacts WHERE id = ?', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Contact not found' });
    await db.run('DELETE FROM contacts WHERE id = ?', [existing.id]);
    await recordAuditLog({
      entityType: 'contact',
      entityId: existing.id,
      action: 'deleted',
      summary: `Deleted contact "${existing.full_name}"`,
      actor: req.currentUser
    });
    res.json({ deleted: true });
  }));

  app.post('/api/properties/:id/contacts', requireAuth, ah(async (req, res) => {
    const prop = await db.get('SELECT * FROM properties WHERE id = ?', [req.params.id]);
    if (!prop) return res.status(404).json({ error: 'Property / Opportunity not found' });

    const { contactId, relationshipRole = 'Seller', isPrimary = false } = req.body || {};
    if (!contactId) return res.status(400).json({ error: 'contactId is required' });
    const contact = await db.get('SELECT * FROM contacts WHERE id = ?', [contactId]);
    if (!contact) return res.status(404).json({ error: 'Contact not found' });

    const linkId = await linkContactToProperty(prop.id, contact.id, relationshipRole, Boolean(isPrimary));
    await logActivity(prop.id, {
      activityType: 'contact_linked',
      title: `Linked ${relationshipRole} contact: ${contact.full_name}`,
      body: `Contact ID: ${contact.id} (${contact.email || contact.phone || 'no email/phone'})`,
      stageId: prop.current_stage_id,
      author: req.currentUser
    });

    res.status(201).json({ linkId, contactId: contact.id, propertyId: prop.id });
  }));

  app.delete('/api/properties/:id/contacts/:linkId', requireAuth, ah(async (req, res) => {
    await db.run('DELETE FROM opportunity_contacts WHERE id = ? AND property_id = ?', [req.params.linkId, req.params.id]);
    res.json({ deleted: true });
  }));

  /* ---------------- PUBLIC DATA COLLECTION FORMS (6 PAGES) ---------------- */
  const formUpload = upload.array('files', 15);

  app.post('/api/forms/:formType', (req, res, next) => {
    formUpload(req, res, async (uploadErr) => {
      if (uploadErr) {
        let msg = uploadErr.message;
        if (uploadErr.code === 'LIMIT_FILE_SIZE') msg = 'Each uploaded file must be 25MB or smaller.';
        else if (uploadErr.code === 'LIMIT_UNEXPECTED_FILE' || uploadErr.code === 'LIMIT_FILE_COUNT') msg = 'Too many files attached (maximum 15 files per submission).';
        return res.status(400).json({ error: msg });
      }
      try {
        const formType = String(req.params.formType || '').toLowerCase();
        if (!['new-lead', 'buyer', 'seller', 'investor', 'contact', 'documents'].includes(formType)) {
          return res.status(404).json({ error: 'Unknown form type' });
        }

        const body = req.body || {};
        const fullName = String(body.fullName || body.sellerName || body.name || '').trim();
        const email = String(body.email || body.sellerEmail || '').trim();
        const phone = String(body.phone || body.sellerPhone || '').trim();

        if (!fullName) {
          return res.status(400).json({ error: 'Full name is required.' });
        }
        if (!email && !phone) {
          return res.status(400).json({ error: 'Please provide at least an email address or phone number.' });
        }
        if ((formType === 'seller' || formType === 'new-lead') && !String(body.address || body.propertyAddress || '').trim()) {
          return res.status(400).json({ error: 'Property street address is required for this form.' });
        }
        if (formType === 'documents' && (!Array.isArray(req.files) || req.files.length === 0)) {
          return res.status(400).json({ error: 'Please attach at least one document or photo to upload.' });
        }

        let sellerSigPngBuffer = null;
        if (formType === 'seller') {
          if (!body.signatureConsentAccepted || String(body.signatureConsentAccepted) === 'false') {
            return res.status(400).json({ error: 'Seller Authorization signature and ESIGN consent are required to submit the Seller form.' });
          }
          if (!body.signatureDataUrl || !String(body.signatureDataUrl).startsWith('data:image/png;base64,')) {
            return res.status(400).json({ error: 'A valid drawn Seller Authorization signature is required.' });
          }
          sellerSigPngBuffer = Buffer.from(String(body.signatureDataUrl).slice('data:image/png;base64,'.length), 'base64');
          if (sellerSigPngBuffer.length < 100) {
            return res.status(400).json({ error: 'Seller signature capture appears empty. Please sign before submitting.' });
          }
        }

        const categoryMap = {
          'new-lead': body.contactCategory || 'General Lead',
          buyer: 'Buyer',
          seller: 'Seller',
          investor: 'Investor',
          contact: body.contactCategory || 'General Lead',
          documents: body.contactCategory || 'Seller'
        };
        const contactCategory = categoryMap[formType];
        const leadSource = body.leadSource || body.referralSource || `Public ${formType} Form`;

        const customFields = { ...body };
        delete customFields.files;
        delete customFields.signatureDataUrl;
        delete customFields.signatureConsentAccepted;
        delete customFields.signatureTitle;

        const { contact, created: contactCreated } = await upsertContactFromSubmission({
          category: contactCategory,
          fullName,
          email,
          phone,
          companyEntity: body.companyName || body.entityName || '',
          mailingAddress: body.mailingAddress || '',
          leadSource,
          customFields,
          notes: body.notes || body.message || ''
        });

        let propertyId = body.propertyId || null;
        let propertyCreated = false;
        const propAddress = String(body.address || body.propertyAddress || '').trim();

        if (propertyId) {
          const existingProp = await db.get('SELECT id FROM properties WHERE id = ?', [propertyId]);
          if (!existingProp) propertyId = null;
        }
        if (!propertyId && formType === 'documents' && propAddress) {
          const matchedProp = await db.get('SELECT id FROM properties WHERE lower(address) = ? ORDER BY updated_at DESC LIMIT 1', [propAddress.toLowerCase()]);
          if (matchedProp) propertyId = matchedProp.id;
        }

        if (!propertyId && (formType === 'new-lead' || formType === 'seller' || (formType !== 'documents' && propAddress) || body.createOpportunity === 'true' || body.createOpportunity === true)) {
          const defaultTitle = propAddress || `${contactCategory} Opportunity — ${fullName}`;
          propertyId = await createPropertyRecord(
            {
              address: defaultTitle,
              city: body.city || '',
              state: body.state || '',
              zip: body.zip || '',
              estimatedValue: body.estimatedValue || body.maxBudget || null,
              estimatedRepairs: body.estimatedRepairs || null,
              mortgageBalance: body.mortgageBalance || null,
              lenderName: body.lenderName || '',
              loanNumber: body.loanNumber || '',
              sellerName: formType === 'seller' || formType === 'new-lead' || formType === 'contact' ? fullName : '',
              sellerPhone: formType === 'seller' || formType === 'new-lead' || formType === 'contact' ? phone : '',
              sellerEmail: formType === 'seller' || formType === 'new-lead' || formType === 'contact' ? email : '',
              referralSource: leadSource,
              foreclosureDate: body.foreclosureDate || null,
              foreclosureNotes: body.foreclosureNotes || body.hardshipReason || body.message || '',
              expectedClosingDate: body.expectedClosingDate || null
            },
            `form_${formType}`,
            { id: null, name: `${contactCategory} Public Form` }
          );
          propertyCreated = true;
        }

        if (propertyId) {
          const roleLabel = formType === 'buyer' ? 'Buyer' : formType === 'investor' ? 'Investor' : formType === 'seller' ? 'Seller' : 'Lead Contact';
          await linkContactToProperty(propertyId, contact.id, roleLabel, formType === 'seller' || formType === 'new-lead');
          await db.run('UPDATE properties SET primary_contact_id = COALESCE(primary_contact_id, ?) WHERE id = ?', [contact.id, propertyId]);
        }

        const uploadedFiles = Array.isArray(req.files) ? req.files : [];
        const attachmentRecords = [];
        const now = new Date().toISOString();

        for (const file of uploadedFiles) {
          const destFolder = propertyId ? propertyId : `contact-${contact.id}`;
          const fileBuf = readUploadedBuffer(file);
          if (!fileBuf) {
            return res.status(400).json({ error: `Could not read uploaded file "${file.originalname}".` });
          }
          const storedName = persistFileLocallyIfWritable(db, uploadDir, destFolder, file, fileBuf);

          const docId = uid('doc');
          const requestedCategory = String(body.documentCategory || '').trim();
          const category = requestedCategory || (formType === 'buyer' || formType === 'investor'
            ? 'Other'
            : (file.originalname.toLowerCase().includes('photo') ? 'Photos' : 'Authorization & Hardship'));

          await db.run(
            `INSERT INTO property_documents (
               id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
               category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
               uploaded_by_id, uploaded_by_name, notes, file_data, created_at
             ) VALUES (?, ?, ?, ?, ?, 1, 1, 'Pending Review', ?, ?, ?, ?, ?, ?, 'all', NULL, ?, ?, ?, ?)`,
            [
              docId,
              propertyId,
              contact.id,
              propertyId ? 1 : null,
              docId,
              category,
              `${formType.toUpperCase()} Upload: ${file.originalname}`,
              file.originalname,
              storedName,
              file.mimetype || 'application/octet-stream',
              file.size,
              fullName,
              `Uploaded via public ${formType} form`,
              fileBuf,
              now
            ]
          );
          attachmentRecords.push({ documentId: docId, filename: file.originalname, sizeBytes: file.size });
        }

        const submissionId = uid('sub');
        await db.run(
          `INSERT INTO form_submissions (
             id, form_type, contact_id, property_id, submitter_name, submitter_email, submitter_phone,
             payload_json, attachments_json, ip_address, user_agent, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            submissionId,
            formType,
            contact.id,
            propertyId,
            fullName,
            email,
            phone,
            JSON.stringify(customFields),
            JSON.stringify(attachmentRecords),
            req.ip || '',
            req.headers['user-agent'] || '',
            now
          ]
        );

        await recordAuditLog({
          entityType: 'form_submission',
          entityId: submissionId,
          action: 'submitted',
          summary: `${formType} form submitted by ${fullName} (${contactCreated ? 'new contact' : 'existing contact'})`,
          actor: { id: null, name: fullName },
          metadata: { contactId: contact.id, propertyId, attachmentsCount: attachmentRecords.length }
        });

        await createNotification(db, {
          eventType: 'form_submitted',
          title: `New ${formType.replace('-', ' ')} form submission`,
          message: `${fullName} submitted the ${formType} form.${propAddress ? ` Property: ${propAddress}` : ''}`,
          entityType: propertyId ? 'property' : 'contact',
          entityId: propertyId || contact.id
        });

        let emailConfirmation = null;
        if (email) {
          emailConfirmation = await sendEmail(db, {
            to: email,
            subject: `ProAction Properties — ${formType.replace('-', ' ').toUpperCase()} Submission Received`,
            text: `Hello ${fullName},\n\nThank you for submitting your ${formType.replace('-', ' ')} information to ProAction Properties.\nReference ID: ${submissionId}\n\nOur team will review your submission and follow up shortly.\n\nBest regards,\nProAction Properties`
          });
        }

        // Mandatory electronic signature for Seller Authorization form (creates signed PDF + E-Sign audit trail)
        let signedDocumentId = null;
        if (formType === 'seller' && sellerSigPngBuffer) {
          const sigPngBuffer = sellerSigPngBuffer;
          const sigReqId = uid('sig');
          const sigToken = crypto.randomBytes(24).toString('hex');
          const sigTitle = String(body.signatureTitle || 'Seller Authorization & Information Release Agreement').trim();
          const consentText = 'I agree to conduct this transaction electronically under the U.S. ESIGN Act and UETA, verify my identity, and confirm that my electronic signature is legally binding on this Authorization Agreement.';
          const branding = await getBrandingSettings();
          const brandLabel = branding.brandName || 'ProAction Properties';
          const fullAddress = [propAddress, body.city, body.state, body.zip].filter(Boolean).join(', ') || 'N/A';
          const detailLines = [
            '1. HOMEOWNER & SUBJECT PROPERTY DETAILS',
            `Seller / Homeowner: ${fullName}`,
            body.coOwnerName ? `Co-Owner / Co-Borrower: ${String(body.coOwnerName).trim()}` : null,
            `Contact Email / Phone: ${[email, phone].filter(Boolean).join(' | ') || 'N/A'}`,
            body.mailingAddress ? `Mailing Address: ${String(body.mailingAddress).trim()}` : null,
            `Subject Property: ${fullAddress}`,
            body.propertyType ? `Property Type / Occupancy: ${body.propertyType}${body.occupancy ? ` (${body.occupancy})` : ''}` : null,
            body.lenderName ? `Lender / Servicer: ${String(body.lenderName).trim()}${body.loanNumber ? ` | Loan #: ${String(body.loanNumber).trim()}` : ''}` : null,
            body.mortgageBalance ? `Mortgage Balance: $${Number(body.mortgageBalance).toLocaleString('en-US')}${body.paymentStatus ? ` (${body.paymentStatus})` : ''}` : null,
            body.estimatedValue ? `Estimated Value / Repairs: $${Number(body.estimatedValue).toLocaleString('en-US')}${body.estimatedRepairs ? ` / $${Number(body.estimatedRepairs).toLocaleString('en-US')}` : ''}` : null,
            body.foreclosureScheduled === 'Yes' ? `Foreclosure Auction Date: ${body.foreclosureDate || 'Scheduled'}${body.foreclosureCaseNumber ? ` | Case #: ${body.foreclosureCaseNumber}` : ''}` : null,
            body.hardshipReasons ? `Hardship Factors: ${String(body.hardshipReasons).trim()}` : null,
            body.hardshipReason ? `Hardship & Condition Summary: ${String(body.hardshipReason).trim()}` : null,
            `Submission Reference: ${submissionId}`,
            '',
            '2. AUTHORIZATION TO RELEASE INFORMATION & SHORT-SALE TERMS',
            `1. Authorization to Communicate: The undersigned Homeowner/Borrower ("Seller") hereby authorizes ${brandLabel} and its authorized representatives, transaction coordinators, and negotiators to communicate directly with Seller's mortgage lender(s), servicer(s), HOA, title company, and legal representatives regarding the loan(s) secured by the Subject Property.`,
            '2. Scope of Information Release: The lender/servicer is authorized to release and discuss payoff statements, reinstatement quotes, loan balances, payment history, escrow balances, foreclosure status, BPO/appraisal valuations, and short-sale package status.',
            `3. Electronic Execution & Certification: Seller certifies that all property, mortgage, and hardship disclosures submitted in this packet are true and accurate to the best of Seller's knowledge and agrees that this electronic signature has full legal force under the U.S. ESIGN Act and UETA.`
          ].filter((v) => v !== null);
          const agreementBody = detailLines.join('\n');
          const signedPdfBuffer = await generateSignedPdf({
            sourcePdfBuffer: null,
            title: sigTitle,
            agreementType: sigTitle,
            agreementBody,
            signerName: fullName,
            signerEmail: email || phone,
            signedAt: now,
            signerIp: req.ip || '',
            signerUserAgent: req.headers['user-agent'] || '',
            documentSha256: crypto.createHash('sha256').update(agreementBody).digest('hex'),
            consentText,
            signaturePngBuffer: sigPngBuffer,
            requestId: sigReqId,
            brandName: brandLabel,
            brandSub: branding.brandSub,
            brandPhone: branding.brandPhone,
            brandEmail: branding.brandEmail,
            brandAddress: branding.brandAddress,
            logoBuffer: branding.logoBuffer,
            logoMime: branding.logoMime,
            footerBuffer: branding.footerBuffer,
            footerMime: branding.footerMime,
            pdfLogoSize: branding.pdfLogoSize,
            pdfLogoPosition: branding.pdfLogoPosition,
            pdfWatermarkEnabled: branding.pdfWatermarkEnabled,
            pdfWatermarkOpacity: branding.pdfWatermarkOpacity,
            pdfWatermarkSize: branding.pdfWatermarkSize
          });

            const signedSha256 = crypto.createHash('sha256').update(signedPdfBuffer).digest('hex');
            const safeSlug = sigTitle.replace(/[^a-zA-Z0-9._-]/g, '_');
            const storedPdfName = `${Date.now()}-signed-${safeSlug}.pdf`;
            if (uploadDir && db.driver !== 'postgres' && !process.env.VERCEL) {
              const destFolder = propertyId ? propertyId : `contact-${contact.id}`;
              const targetDir = path.join(uploadDir, destFolder);
              fs.mkdirSync(targetDir, { recursive: true });
              fs.writeFileSync(path.join(targetDir, storedPdfName), signedPdfBuffer);
            }

            signedDocumentId = uid('doc');
            await db.run(
              `INSERT INTO property_documents (
                 id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
                 category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
                 uploaded_by_id, uploaded_by_name, notes, file_data, created_at
               ) VALUES (?, ?, ?, NULL, ?, 1, 1, 'Signed', 'Contracts & Agreements', ?, ?, ?, 'application/pdf', ?, 'all', NULL, ?, ?, ?, ?)`,
              [
                signedDocumentId,
                propertyId || null,
                contact.id,
                signedDocumentId,
                `${sigTitle} (Signed)`,
                `${safeSlug}-signed.pdf`,
                storedPdfName,
                signedPdfBuffer.length,
                fullName,
                `Signed on public ${formType} form (${submissionId})`,
                signedPdfBuffer,
                now
              ]
            );

            await db.run(
              `INSERT INTO signature_requests (
                 id, signing_token, agreement_type, title, contact_id, property_id,
                 signed_document_id, signer_name, signer_email, agreement_body, status,
                 document_sha256, signed_sha256, signature_image_path, signature_png,
                 consent_accepted, consent_text, signer_ip, signer_user_agent,
                 signed_at, created_by_name, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'signed', ?, ?, ?, ?, 1, ?, ?, ?, ?, 'Public Form', ?)`,
              [
                sigReqId, sigToken, sigTitle, sigTitle, contact.id, propertyId || null,
                signedDocumentId, fullName, email || phone, agreementBody,
                crypto.createHash('sha256').update(agreementBody).digest('hex'),
                signedSha256, `${sigReqId}-sig.png`, sigPngBuffer,
                consentText, req.ip || '', req.headers['user-agent'] || '', now, now
              ]
            );

            await db.run(
              `INSERT INTO signature_audit_logs (id, signature_request_id, event_type, actor_name, actor_email, ip_address, user_agent, details, created_at)
               VALUES (?, ?, 'signed', ?, ?, ?, ?, ?, ?)`,
              [uid('sal'), sigReqId, fullName, email || phone, req.ip || '', req.headers['user-agent'] || '', `Inline signature captured on ${formType} form`, now]
            );

            await createNotification(db, {
              eventType: 'document_signed',
              title: `Signed on Form: ${sigTitle}`,
              message: `${fullName} signed inline via public ${formType} form. PDF attached.`,
              entityType: propertyId ? 'property' : 'contact',
              entityId: propertyId || contact.id
            });
        }

        res.status(201).json({
          ok: true,
          submissionId,
          contactId: contact.id,
          contact: {
            id: contact.id,
            full_name: contact.full_name,
            category: contact.category,
            email: contact.email,
            phone: contact.phone
          },
          contactCreated,
          propertyId,
          propertyCreated,
          signedDocumentId,
          attachments: attachmentRecords,
          emailConfirmation
        });
      } catch (err) {
        next(err);
      }
    });
  });

  app.get('/api/form-submissions', requireAuth, ah(async (req, res) => {
    const { formType, contactId, propertyId } = req.query;
    let sql = `
      SELECT fs.*, c.full_name AS contact_name, c.category AS contact_category, p.address AS property_address
      FROM form_submissions fs
      LEFT JOIN contacts c ON c.id = fs.contact_id
      LEFT JOIN properties p ON p.id = fs.property_id
      WHERE 1=1
    `;
    const params = [];
    if (formType) { sql += ' AND fs.form_type = ?'; params.push(formType); }
    if (contactId) { sql += ' AND fs.contact_id = ?'; params.push(contactId); }
    if (propertyId) { sql += ' AND fs.property_id = ?'; params.push(propertyId); }
    sql += ' ORDER BY fs.created_at DESC';

    const submissions = (await db.all(sql, params)).map((s) => ({
      ...s,
      payload: JSON.parse(s.payload_json || '{}'),
      attachments: JSON.parse(s.attachments_json || '[]')
    }));
    res.json({ submissions });
  }));

  /* ---------------- CSV BULK LEAD IMPORT ---------------- */
  function parseCsvText(rawText) {
    const clean = String(rawText || '').replace(/^\uFEFF/, '');
    const rows = [];
    let currentRow = [];
    let currentVal = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentVal += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentVal += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentVal.trim());
        currentVal = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentVal.trim());
        if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
        currentRow = [];
        currentVal = '';
        i += 1;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentVal.trim());
        if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
        currentRow = [];
        currentVal = '';
      } else {
        currentVal += ch;
      }
    }
    if (currentVal !== '' || currentRow.length > 0) {
      currentRow.push(currentVal.trim());
      if (currentRow.some((cell) => cell !== '')) rows.push(currentRow);
    }
    if (rows.length < 2) return { headers: rows[0] || [], records: [] };

    const headers = rows[0].map((h) =>
      String(h || '')
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
    );
    const records = rows.slice(1).map((cells, idx) => {
      const obj = { _rowNumber: idx + 2 };
      headers.forEach((h, colIdx) => {
        if (h) obj[h] = cells[colIdx] ?? '';
      });
      return obj;
    });
    return { headers, records };
  }

  function pickCsvField(row, aliases) {
    for (const key of aliases) {
      if (row[key] !== undefined && String(row[key]).trim() !== '') {
        return String(row[key]).trim();
      }
    }
    return '';
  }

  function parseCsvCurrency(val) {
    if (!val) return null;
    const cleaned = String(val).replace(/[$,\s]/g, '');
    const num = Number(cleaned);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  app.get('/api/leads/import-template.csv', requireAuth, (req, res) => {
    const csv = [
      'fullName,email,phone,address,city,state,zip,estimatedValue,mortgageBalance,lenderName,foreclosureDate,referralSource,contactCategory,notes',
      '"Maria Lopez","maria.lopez@example.com","(813) 555-0192","412 Sunset Palm Ct","Tampa","FL","33604","345000","390000","Mr. Cooper","2026-12-28","Direct Mail","Seller","Behind 3 months, seeking short sale"',
      '"Devon Brooks","devon.investor@example.com","(407) 555-0144","","","","","450000","","Liquid Cash","","Website Buyers List","Investor","Interested in Central FL 3bd+ flips"'
    ].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="proaction-leads-template.csv"');
    res.send(csv);
  });

  app.post('/api/leads/import-csv', requireAuth, upload.single('file'), ah(async (req, res) => {
    let csvText = '';
    if (req.file) {
      const buf = readUploadedBuffer(req.file);
      csvText = buf ? buf.toString('utf8') : '';
    } else if (req.body?.csvText) {
      csvText = String(req.body.csvText);
    }

    if (!csvText.trim()) {
      return res.status(400).json({ error: 'Please upload a CSV file or paste CSV rows.' });
    }

    const { headers, records } = parseCsvText(csvText);
    if (records.length === 0) {
      return res.status(400).json({ error: 'CSV must contain a header row and at least 1 lead row.' });
    }
    if (records.length > 1000) {
      return res.status(400).json({ error: 'Maximum 1,000 leads per CSV import batch.' });
    }

    const pipelineId = req.body?.pipelineId || 'pip-short-sale';
    const defaultCategory = CONTACT_CATEGORIES.includes(req.body?.defaultCategory) ? req.body.defaultCategory : 'Seller';
    const defaultSource = String(req.body?.defaultReferralSource || 'CSV Lead Import').trim() || 'CSV Lead Import';
    const createProperties = req.body?.createProperties !== 'false' && req.body?.createProperties !== false;

    let importedCount = 0;
    let contactsCreated = 0;
    let contactsMatched = 0;
    let propertiesCreated = 0;
    let skippedCount = 0;
    const errors = [];
    const importedLeads = [];
    const now = new Date().toISOString();

    for (const row of records) {
      try {
        const firstName = pickCsvField(row, ['first_name', 'firstname']);
        const lastName = pickCsvField(row, ['last_name', 'lastname']);
        const combinedName = [firstName, lastName].filter(Boolean).join(' ').trim();
        const fullName = pickCsvField(row, ['full_name', 'fullname', 'name', 'seller_name', 'seller', 'lead_name', 'contact_name']) || combinedName;
        const email = pickCsvField(row, ['email', 'email_address', 'seller_email', 'e_mail']);
        const phone = pickCsvField(row, ['phone', 'phone_number', 'mobile', 'cell', 'seller_phone', 'tel']);
        const address = pickCsvField(row, ['address', 'property_address', 'street_address', 'street', 'property']);
        const city = pickCsvField(row, ['city', 'property_city']);
        const stateCode = pickCsvField(row, ['state', 'st', 'property_state']);
        const zip = pickCsvField(row, ['zip', 'zipcode', 'zip_code', 'postal_code']);
        const estimatedValue = parseCsvCurrency(pickCsvField(row, ['estimated_value', 'arv', 'value', 'property_value', 'max_budget', 'budget']));
        const mortgageBalance = parseCsvCurrency(pickCsvField(row, ['mortgage_balance', 'loan_balance', 'payoff', 'payoff_balance', 'mortgage']));
        const lenderName = pickCsvField(row, ['lender_name', 'lender', 'servicer', 'mortgage_servicer', 'mortgage_company']);
        const foreclosureDate = pickCsvField(row, ['foreclosure_date', 'auction_date', 'sale_date']) || null;
        const referralSource = pickCsvField(row, ['referral_source', 'lead_source', 'source']) || defaultSource;
        const notes = pickCsvField(row, ['notes', 'foreclosure_notes', 'hardship_reason', 'hardship', 'comments']);
        const rawCat = pickCsvField(row, ['contact_category', 'category', 'lead_type', 'type']);
        const matchedCategory = CONTACT_CATEGORIES.find((c) => c.toLowerCase() === rawCat.toLowerCase()) || defaultCategory;

        if (!fullName && !address && !email && !phone) {
          skippedCount += 1;
          errors.push({ row: row._rowNumber, reason: 'Row is empty (missing name, address, email, and phone).' });
          continue;
        }

        const resolvedName = fullName || address || email || phone;
        const { contact, created } = await upsertContactFromSubmission({
          category: matchedCategory,
          fullName: resolvedName,
          email,
          phone,
          companyEntity: pickCsvField(row, ['company', 'company_name', 'entity', 'llc']),
          mailingAddress: pickCsvField(row, ['mailing_address']),
          leadSource: referralSource,
          customFields: row,
          notes
        });
        if (created) contactsCreated += 1;
        else contactsMatched += 1;

        let propertyId = null;
        if (createProperties && address) {
          propertyId = await createPropertyRecord(
            {
              address,
              city,
              state: stateCode,
              zip,
              estimatedValue,
              mortgageBalance,
              lenderName,
              sellerName: resolvedName,
              sellerPhone: phone,
              sellerEmail: email,
              referralSource,
              foreclosureDate,
              foreclosureNotes: notes,
              pipelineId,
              primaryContactId: contact.id,
              contactCategory: matchedCategory,
              contactRole: matchedCategory === 'Buyer' ? 'Buyer' : matchedCategory === 'Investor' ? 'Investor' : 'Seller',
              skipNotification: true
            },
            'csv_import',
            req.currentUser
          );
          propertiesCreated += 1;
        }

        const subId = uid('sub');
        await db.run(
          `INSERT INTO form_submissions (
             id, form_type, contact_id, property_id, submitter_name, submitter_email, submitter_phone,
             payload_json, attachments_json, ip_address, user_agent, created_at
           ) VALUES (?, 'csv-import', ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`,
          [subId, contact.id, propertyId, resolvedName, email, phone, JSON.stringify(row), req.ip || '', 'CSV Lead Import', now]
        );

        importedCount += 1;
        importedLeads.push({ row: row._rowNumber, contactId: contact.id, propertyId, fullName: resolvedName, address });
      } catch (rowErr) {
        skippedCount += 1;
        errors.push({ row: row._rowNumber, reason: rowErr.message || 'Invalid row data' });
      }
    }

    await recordAuditLog({
      entityType: 'csv_import',
      entityId: uid('csv'),
      action: 'imported',
      summary: `CSV Lead Import by ${req.currentUser.name}: ${importedCount} lead(s) (${propertiesCreated} properties, ${contactsCreated} new contacts)`,
      actor: req.currentUser,
      metadata: { totalRows: records.length, importedCount, skippedCount, headers }
    });

    await createNotification(db, {
      eventType: 'csv_imported',
      title: `CSV Lead Import: ${importedCount} Lead(s) Added`,
      message: `${req.currentUser.name} imported ${importedCount} leads (${propertiesCreated} properties, ${contactsCreated} new contacts, ${skippedCount} skipped).`,
      entityType: 'contact',
      entityId: importedLeads[0]?.contactId || 'csv'
    });

    res.status(201).json({
      ok: true,
      headers,
      totalRows: records.length,
      importedCount,
      contactsCreated,
      contactsMatched,
      propertiesCreated,
      skippedCount,
      errors,
      importedLeads: importedLeads.slice(0, 50)
    });
  }));

  /* ---------------- DOCUMENT VERSIONING, STATUS & CONTACT DOCS ---------------- */
  app.post('/api/contacts/:id/documents', requireAuth, upload.single('file'), ah(async (req, res) => {
    const contact = await db.get('SELECT * FROM contacts WHERE id = ?', [req.params.id]);
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    if (!req.file) return res.status(400).json({ error: 'File upload is required' });

    const propertyId = req.body.propertyId || null;
    const destFolder = propertyId ? propertyId : `contact-${contact.id}`;
    const fileBuf = readUploadedBuffer(req.file);
    if (!fileBuf) return res.status(400).json({ error: 'Uploaded file could not be read.' });
    const storedName = persistFileLocallyIfWritable(db, uploadDir, destFolder, req.file, fileBuf);

    const docId = uid('doc');
    const now = new Date().toISOString();
    const title = String(req.body.title || req.file.originalname).trim();
    const category = req.body.category || 'Other';
    const status = DOCUMENT_STATUSES.includes(req.body.status) ? req.body.status : 'Approved';
    const accessLevel = req.body.accessLevel || 'all';

    await db.run(
      `INSERT INTO property_documents (
         id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
         category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
         uploaded_by_id, uploaded_by_name, notes, file_data, created_at
       ) VALUES (?, ?, ?, NULL, ?, 1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        docId, propertyId, contact.id, docId, status, category, title,
        req.file.originalname, storedName, req.file.mimetype || 'application/octet-stream',
        req.file.size, accessLevel, req.currentUser.id, req.currentUser.name, req.body.notes || '', fileBuf, now
      ]
    );

    await recordAuditLog({
      entityType: 'document',
      entityId: docId,
      action: 'uploaded',
      summary: `Uploaded document "${title}" (v1) to contact ${contact.full_name}`,
      actor: req.currentUser
    });

    const created = await db.get(
      `SELECT id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
              category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
              uploaded_by_id, uploaded_by_name, notes, created_at
       FROM property_documents WHERE id = ?`,
      [docId]
    );
    res.status(201).json({
      document: {
        ...created,
        canAccess: canAccessDocument(req.currentUser.role, created.access_level),
        downloadUrl: `/api/documents/${created.id}/download`
      }
    });
  }));

  app.post('/api/documents/:docId/versions', requireAuth, upload.single('file'), ah(async (req, res) => {
    const prev = await db.get('SELECT * FROM property_documents WHERE id = ?', [req.params.docId]);
    if (!prev) return res.status(404).json({ error: 'Original document not found' });
    if (!req.file) return res.status(400).json({ error: 'File upload is required' });

    const groupId = prev.document_group_id || prev.id;
    const maxVer = (await db.get('SELECT COALESCE(MAX(version_number), 1) AS v FROM property_documents WHERE document_group_id = ?', [groupId])).v;
    const nextVersion = Number(maxVer) + 1;

    const destFolder = prev.property_id ? prev.property_id : (prev.contact_id ? `contact-${prev.contact_id}` : 'general');
    const fileBuf = readUploadedBuffer(req.file);
    if (!fileBuf) return res.status(400).json({ error: 'Uploaded file could not be read.' });
    const storedName = persistFileLocallyIfWritable(db, uploadDir, destFolder, req.file, fileBuf);

    const newId = uid('doc');
    const now = new Date().toISOString();
    const nextStatus = req.body.status && DOCUMENT_STATUSES.includes(req.body.status) ? req.body.status : prev.status;

    await db.run('UPDATE property_documents SET is_latest = 0 WHERE document_group_id = ? OR id = ?', [groupId, prev.id]);

    await db.run(
      `INSERT INTO property_documents (
         id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
         category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
         uploaded_by_id, uploaded_by_name, notes, file_data, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId, prev.property_id, prev.contact_id, prev.stage_id, groupId, nextVersion, nextStatus,
        req.body.category || prev.category,
        req.body.title || prev.title,
        req.file.originalname,
        storedName,
        req.file.mimetype || 'application/octet-stream',
        req.file.size,
        req.body.accessLevel || prev.access_level,
        req.currentUser.id,
        req.currentUser.name,
        req.body.notes || `Version ${nextVersion}`,
        fileBuf,
        now
      ]
    );

    if (prev.property_id) {
      await logActivity(prev.property_id, {
        activityType: 'document_version_uploaded',
        title: `Uploaded v${nextVersion} of "${prev.title}"`,
        body: `Previous version preserved (${prev.original_filename}).`,
        stageId: prev.stage_id,
        author: req.currentUser
      });
    }

    await recordAuditLog({
      entityType: 'document',
      entityId: newId,
      action: 'version_uploaded',
      summary: `Uploaded version v${nextVersion} of "${prev.title}"`,
      actor: req.currentUser,
      metadata: { documentGroupId: groupId, previousDocId: prev.id }
    });

    const created = await db.get(
      `SELECT id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
              category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
              uploaded_by_id, uploaded_by_name, notes, created_at
       FROM property_documents WHERE id = ?`,
      [newId]
    );
    res.status(201).json({
      document: {
        ...created,
        canAccess: canAccessDocument(req.currentUser.role, created.access_level),
        downloadUrl: `/api/documents/${created.id}/download`
      }
    });
  }));

  app.get('/api/documents/:docId/versions', requireAuth, ah(async (req, res) => {
    const doc = await db.get('SELECT id, document_group_id FROM property_documents WHERE id = ?', [req.params.docId]);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    const groupId = doc.document_group_id || doc.id;
    const versions = (await db.all(
      `SELECT id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
              category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
              uploaded_by_id, uploaded_by_name, notes, created_at
       FROM property_documents
       WHERE document_group_id = ? OR id = ?
       ORDER BY version_number DESC, created_at DESC`,
      [groupId, doc.id]
    )).map((v) => ({
      ...v,
      canAccess: canAccessDocument(req.currentUser.role, v.access_level),
      downloadUrl: canAccessDocument(req.currentUser.role, v.access_level) ? `/api/documents/${v.id}/download` : null
    }));
    res.json({ versions });
  }));

  /* ---------------- E-SIGNATURE SYSTEM ---------------- */
  app.get('/api/signatures', requireAuth, ah(async (req, res) => {
    const { status, propertyId, contactId } = req.query;
    let sql = `
      SELECT sr.id, sr.signing_token, sr.agreement_type, sr.title, sr.contact_id, sr.property_id,
             sr.source_document_id, sr.signed_document_id, sr.signer_name, sr.signer_email,
             sr.agreement_body, sr.status, sr.document_sha256, sr.signed_sha256, sr.signature_image_path,
             sr.consent_accepted, sr.consent_text, sr.signer_ip, sr.signer_user_agent,
             sr.expires_at, sr.viewed_at, sr.signed_at, sr.created_by_id, sr.created_by_name, sr.created_at,
             c.full_name AS contact_name, p.address AS property_address
      FROM signature_requests sr
      LEFT JOIN contacts c ON c.id = sr.contact_id
      LEFT JOIN properties p ON p.id = sr.property_id
      WHERE 1=1
    `;
    const params = [];
    if (status) { sql += ' AND sr.status = ?'; params.push(status); }
    if (propertyId) { sql += ' AND sr.property_id = ?'; params.push(propertyId); }
    if (contactId) { sql += ' AND sr.contact_id = ?'; params.push(contactId); }
    sql += ' ORDER BY sr.created_at DESC';

    const requests = await db.all(sql, params);
    res.json({ signatureRequests: requests });
  }));

  app.post('/api/signatures', requireAuth, upload.single('file'), ah(async (req, res) => {
    if (!['Admin', 'Transaction Coordinator', 'Acquisitions'].includes(req.currentUser.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions to send signature requests.' });
    }

    const {
      agreementType = AGREEMENT_TYPES[0],
      title,
      contactId = null,
      propertyId = null,
      sourceDocumentId = null,
      signerName,
      signerEmail,
      agreementBody = '',
      expiresInDays = 14
    } = req.body || {};

    if (!title || !signerName || !signerEmail) {
      return res.status(400).json({ error: 'Agreement title, signer name, and signer email are required.' });
    }

    const reqId = uid('sig');
    const token = crypto.randomBytes(24).toString('hex');
    const now = new Date();
    const expiresAt = new Date(now.getTime() + Number(expiresInDays || 14) * 86400000).toISOString();

    let resolvedSourceDocId = sourceDocumentId || null;
    let docSha256 = crypto.createHash('sha256').update(String(agreementBody || title)).digest('hex');

    if (req.file) {
      const destFolder = propertyId ? propertyId : (contactId ? `contact-${contactId}` : 'signatures');
      const fileBuf = readUploadedBuffer(req.file);
      const storedName = persistFileLocallyIfWritable(db, uploadDir, destFolder, req.file, fileBuf);
      if (fileBuf) {
        docSha256 = crypto.createHash('sha256').update(fileBuf).digest('hex');
      }

      resolvedSourceDocId = uid('doc');
      await db.run(
        `INSERT INTO property_documents (
           id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
           category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
           uploaded_by_id, uploaded_by_name, notes, file_data, created_at
         ) VALUES (?, ?, ?, NULL, ?, 1, 1, 'Pending Review', 'Contracts & Agreements', ?, ?, ?, ?, ?, 'all', ?, ?, ?, ?, ?)`,
        [
          resolvedSourceDocId, propertyId || null, contactId || null, resolvedSourceDocId,
          `${title} (Unsigned Draft)`, req.file.originalname, storedName,
          req.file.mimetype || 'application/pdf', req.file.size,
          req.currentUser.id, req.currentUser.name, `Prepared for signature (${reqId})`, fileBuf, now.toISOString()
        ]
      );
    }

    await db.run(
      `INSERT INTO signature_requests (
         id, signing_token, agreement_type, title, contact_id, property_id, source_document_id,
         signer_name, signer_email, agreement_body, status, document_sha256,
         expires_at, created_by_id, created_by_name, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
      [
        reqId, token, agreementType, String(title).trim(),
        contactId || null, propertyId || null, resolvedSourceDocId,
        String(signerName).trim(), String(signerEmail).trim(),
        String(agreementBody || ''), docSha256, expiresAt,
        req.currentUser.id, req.currentUser.name, now.toISOString()
      ]
    );

    await db.run(
      `INSERT INTO signature_audit_logs (id, signature_request_id, event_type, actor_name, actor_email, ip_address, user_agent, details, created_at)
       VALUES (?, ?, 'created', ?, ?, ?, ?, ?, ?)`,
      [
        uid('sal'), reqId, req.currentUser.name, req.currentUser.email,
        req.ip || '', req.headers['user-agent'] || '',
        `Prepared ${agreementType} for ${signerName} (${signerEmail})`, now.toISOString()
      ]
    );

    const host = req.get('host') || 'localhost:4000';
    const signingPath = `/sign.html?token=${token}`;
    const signingUrl = `${req.protocol}://${host}${signingPath}`;
    await sendEmail(db, {
      to: signerEmail,
      subject: `Signature Requested: ${title} — ProAction Properties`,
      text: `Hello ${signerName},\n\nProAction Properties has sent you "${title}" (${agreementType}) for electronic signature.\n\nPlease review and sign securely here:\n${signingUrl}\n\nThis link expires on ${expiresAt.slice(0, 10)}.\n\nThank you,\nProAction Properties`
    });

    if (propertyId) {
      await logActivity(propertyId, {
        activityType: 'signature_requested',
        title: `Signature requested: ${title}`,
        body: `Sent ${agreementType} to ${signerName} (${signerEmail}).`,
        author: req.currentUser
      });
    }

    await recordAuditLog({
      entityType: 'signature',
      entityId: reqId,
      action: 'sent',
      summary: `Sent signature request "${title}" to ${signerName} (${signerEmail})`,
      actor: req.currentUser
    });

    await createNotification(db, {
      eventType: 'signature_requested',
      title: `Signature Request Sent: ${title}`,
      message: `Sent ${agreementType} to ${signerName} (${signerEmail}).`,
      entityType: propertyId ? 'property' : 'contact',
      entityId: propertyId || contactId || reqId
    });

    const created = await db.get('SELECT * FROM signature_requests WHERE id = ?', [reqId]);
    res.status(201).json({ signatureRequest: created, signingPath, signingUrl });
  }));

  app.get('/api/signatures/:id', requireAuth, ah(async (req, res) => {
    const sr = await db.get(
      `SELECT sr.*, c.full_name AS contact_name, p.address AS property_address
       FROM signature_requests sr
       LEFT JOIN contacts c ON c.id = sr.contact_id
       LEFT JOIN properties p ON p.id = sr.property_id
       WHERE sr.id = ?`,
      [req.params.id]
    );
    if (!sr) return res.status(404).json({ error: 'Signature request not found' });
    const auditLogs = await db.all('SELECT * FROM signature_audit_logs WHERE signature_request_id = ? ORDER BY created_at ASC', [sr.id]);
    res.json({ signatureRequest: sr, auditLogs });
  }));

  app.post('/api/signatures/:id/void', requireAuth, ah(async (req, res) => {
    const sr = await db.get('SELECT * FROM signature_requests WHERE id = ?', [req.params.id]);
    if (!sr) return res.status(404).json({ error: 'Signature request not found' });
    if (sr.status === 'signed') {
      return res.status(400).json({ error: 'Cannot void an already-signed document.' });
    }
    const now = new Date().toISOString();
    await db.run("UPDATE signature_requests SET status = 'voided' WHERE id = ?", [sr.id]);
    await db.run(
      `INSERT INTO signature_audit_logs (id, signature_request_id, event_type, actor_name, actor_email, details, created_at)
       VALUES (?, ?, 'voided', ?, ?, ?, ?)`,
      [uid('sal'), sr.id, req.currentUser.name, req.currentUser.email, req.body?.reason || 'Voided by team', now]
    );
    res.json({ ok: true });
  }));

  // Public Client Signing Endpoints (Token-Gated)
  app.get('/api/sign/:token', ah(async (req, res) => {
    const sr = await db.get('SELECT * FROM signature_requests WHERE signing_token = ?', [req.params.token]);
    if (!sr) return res.status(404).json({ error: 'Invalid or unknown signing link.' });
    if (sr.status === 'voided') return res.status(410).json({ error: 'This signature request has been voided.' });
    if (sr.expires_at && new Date(sr.expires_at).getTime() <= Date.now() && sr.status !== 'signed') {
      return res.status(410).json({ error: 'This signing link has expired.' });
    }

    const now = new Date().toISOString();
    if (sr.status === 'pending') {
      await db.run("UPDATE signature_requests SET status = 'viewed', viewed_at = ? WHERE id = ?", [now, sr.id]);
      await db.run(
        `INSERT INTO signature_audit_logs (id, signature_request_id, event_type, actor_name, actor_email, ip_address, user_agent, details, created_at)
         VALUES (?, ?, 'viewed', ?, ?, ?, ?, 'Signer opened signing link', ?)`,
        [uid('sal'), sr.id, sr.signer_name, sr.signer_email, req.ip || '', req.headers['user-agent'] || '', now]
      );
    }

    const refreshed = await db.get('SELECT * FROM signature_requests WHERE id = ?', [sr.id]);
    res.json({
      id: refreshed.id,
      title: refreshed.title,
      agreementType: refreshed.agreement_type,
      signerName: refreshed.signer_name,
      signerEmail: refreshed.signer_email,
      agreementBody: refreshed.agreement_body,
      status: refreshed.status,
      hasSourceDocument: Boolean(refreshed.source_document_id),
      sourceDocumentUrl: refreshed.source_document_id ? `/api/sign/${req.params.token}/document` : null,
      signedPdfUrl: refreshed.signed_document_id ? `/api/sign/${req.params.token}/signed-pdf` : null,
      signedAt: refreshed.signed_at,
      documentSha256: refreshed.document_sha256,
      signedSha256: refreshed.signed_sha256
    });
  }));

  app.get('/api/sign/:token/document', ah(async (req, res) => {
    const sr = await db.get('SELECT * FROM signature_requests WHERE signing_token = ?', [req.params.token]);
    if (!sr || !sr.source_document_id) return res.status(404).json({ error: 'Source document not found' });
    const doc = await db.get('SELECT * FROM property_documents WHERE id = ?', [sr.source_document_id]);
    if (!doc) return res.status(404).json({ error: 'Source document missing' });
    const fileBuf = readDocBuffer(uploadDir, doc);
    if (!fileBuf) return res.status(404).json({ error: 'Stored file missing' });
    res.setHeader('Content-Type', doc.mime_type || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${doc.original_filename.replace(/"/g, '')}"`);
    res.send(fileBuf);
  }));

  app.get('/api/sign/:token/signed-pdf', ah(async (req, res) => {
    const sr = await db.get('SELECT * FROM signature_requests WHERE signing_token = ?', [req.params.token]);
    if (!sr || !sr.signed_document_id) return res.status(404).json({ error: 'Signed PDF not available' });
    const doc = await db.get('SELECT * FROM property_documents WHERE id = ?', [sr.signed_document_id]);
    if (!doc) return res.status(404).json({ error: 'Document record missing' });
    const fileBuf = readDocBuffer(uploadDir, doc);
    if (!fileBuf) return res.status(404).json({ error: 'Signed PDF missing' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${doc.original_filename.replace(/"/g, '')}"`);
    res.send(fileBuf);
  }));

  app.post('/api/sign/:token', ah(async (req, res) => {
    const sr = await db.get('SELECT * FROM signature_requests WHERE signing_token = ?', [req.params.token]);
    if (!sr) return res.status(404).json({ error: 'Invalid signing link.' });
    if (sr.status === 'voided') return res.status(410).json({ error: 'This signature request has been voided.' });
    if (sr.status === 'signed') return res.status(409).json({ error: 'This document has already been signed.' });
    if (sr.expires_at && new Date(sr.expires_at).getTime() <= Date.now()) {
      return res.status(410).json({ error: 'This signing link has expired.' });
    }

    const { signerName, signerEmail, consentAccepted, signatureDataUrl } = req.body || {};
    if (!consentAccepted) {
      return res.status(400).json({ error: 'Electronic signature consent must be accepted.' });
    }
    if (!signerName || !signerEmail || normalizeEmail(signerEmail) !== normalizeEmail(sr.signer_email)) {
      return res.status(400).json({ error: 'Signer name and matching email verification are required.' });
    }
    if (!signatureDataUrl || !String(signatureDataUrl).startsWith('data:image/png;base64,')) {
      return res.status(400).json({ error: 'A valid drawn signature PNG is required.' });
    }

    const sigPngBuffer = Buffer.from(String(signatureDataUrl).replace(/^data:image\/png;base64,/, ''), 'base64');
    if (sigPngBuffer.length < 100) {
      return res.status(400).json({ error: 'Signature capture appears empty. Please sign before submitting.' });
    }

    const sigPngName = `${sr.id}-sig.png`;
    if (uploadDir && db.driver !== 'postgres' && !process.env.VERCEL) {
      const sigDir = path.join(uploadDir, 'signatures');
      fs.mkdirSync(sigDir, { recursive: true });
      fs.writeFileSync(path.join(sigDir, sigPngName), sigPngBuffer);
    }

    let sourcePdfBuffer = null;
    if (sr.source_document_id) {
      const srcDoc = await db.get('SELECT * FROM property_documents WHERE id = ?', [sr.source_document_id]);
      if (srcDoc && srcDoc.mime_type === 'application/pdf') {
        sourcePdfBuffer = readDocBuffer(uploadDir, srcDoc);
      }
    }

    const now = new Date().toISOString();
    const consentText = 'I agree to conduct this transaction electronically under ESIGN/UETA and confirm that my electronic signature is legally binding.';
    const signerIp = req.ip || '';
    const signerUa = req.headers['user-agent'] || '';

    const branding = await getBrandingSettings();
    const signedPdfBuffer = await generateSignedPdf({
      sourcePdfBuffer,
      title: sr.title,
      agreementType: sr.agreement_type,
      agreementBody: sr.agreement_body,
      signerName: String(signerName).trim(),
      signerEmail: String(signerEmail).trim(),
      signedAt: now,
      signerIp,
      signerUserAgent: signerUa,
      documentSha256: sr.document_sha256,
      consentText,
      signaturePngBuffer: sigPngBuffer,
      requestId: sr.id,
      brandName: branding.brandName,
      brandSub: branding.brandSub,
      brandPhone: branding.brandPhone,
      brandEmail: branding.brandEmail,
      brandAddress: branding.brandAddress,
      logoBuffer: branding.logoBuffer,
      logoMime: branding.logoMime,
      footerBuffer: branding.footerBuffer,
      footerMime: branding.footerMime,
      pdfLogoSize: branding.pdfLogoSize,
      pdfLogoPosition: branding.pdfLogoPosition,
      pdfWatermarkEnabled: branding.pdfWatermarkEnabled,
      pdfWatermarkOpacity: branding.pdfWatermarkOpacity,
      pdfWatermarkSize: branding.pdfWatermarkSize
    });

    const signedSha256 = crypto.createHash('sha256').update(signedPdfBuffer).digest('hex');
    const destFolder = sr.property_id ? sr.property_id : (sr.contact_id ? `contact-${sr.contact_id}` : 'signatures');
    const safeSlug = sr.title.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storedPdfName = `${Date.now()}-signed-${safeSlug}.pdf`;
    if (uploadDir && db.driver !== 'postgres' && !process.env.VERCEL) {
      const targetDir = path.join(uploadDir, destFolder);
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, storedPdfName), signedPdfBuffer);
    }

    const signedDocId = uid('doc');
    await db.run(
      `INSERT INTO property_documents (
         id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
         category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
         uploaded_by_id, uploaded_by_name, notes, file_data, created_at
       ) VALUES (?, ?, ?, NULL, ?, 1, 1, 'Signed', 'Contracts & Agreements', ?, ?, ?, 'application/pdf', ?, 'all', NULL, ?, ?, ?, ?)`,
      [
        signedDocId,
        sr.property_id || null,
        sr.contact_id || null,
        sr.source_document_id || signedDocId,
        `${sr.title} (Signed)`,
        `${safeSlug}-signed.pdf`,
        storedPdfName,
        signedPdfBuffer.length,
        String(signerName).trim(),
        `Electronically signed by ${signerName} (${signerEmail}) on ${now}`,
        signedPdfBuffer,
        now
      ]
    );

    await db.run(
      `UPDATE signature_requests
       SET status = 'signed', signer_name = ?, signed_document_id = ?, signed_sha256 = ?,
           signature_image_path = ?, signature_png = ?, consent_accepted = 1, consent_text = ?,
           signer_ip = ?, signer_user_agent = ?, signed_at = ?
       WHERE id = ?`,
      [
        String(signerName).trim(), signedDocId, signedSha256, sigPngName, sigPngBuffer,
        consentText, signerIp, signerUa, now, sr.id
      ]
    );

    await db.run(
      `INSERT INTO signature_audit_logs (id, signature_request_id, event_type, actor_name, actor_email, ip_address, user_agent, details, created_at)
       VALUES (?, ?, 'signed', ?, ?, ?, ?, ?, ?)`,
      [
        uid('sal'), sr.id, String(signerName).trim(), String(signerEmail).trim(),
        signerIp, signerUa, `Signed PDF generated (${signedDocId}, SHA-256: ${signedSha256})`, now
      ]
    );

    if (sr.property_id) {
      await logActivity(sr.property_id, {
        activityType: 'document_signed',
        title: `Signed agreement received: ${sr.title}`,
        body: `Signed by ${signerName} (${signerEmail}). Signed PDF auto-attached (${signedDocId}).`,
        author: { id: null, name: String(signerName).trim() }
      });
    }

    await recordAuditLog({
      entityType: 'signature',
      entityId: sr.id,
      action: 'signed',
      summary: `"${sr.title}" signed by ${signerName} (${signerEmail})`,
      actor: { id: null, name: String(signerName).trim() },
      metadata: { signedDocId, signedSha256 }
    });

    await createNotification(db, {
      recipientUserId: sr.created_by_id || null,
      eventType: 'document_signed',
      title: `Signed Agreement: ${sr.title}`,
      message: `${signerName} (${signerEmail}) completed signing. Signed PDF attached.`,
      entityType: sr.property_id ? 'property' : 'contact',
      entityId: sr.property_id || sr.contact_id || sr.id
    });

    await sendEmail(db, {
      to: signerEmail,
      subject: `Completed: ${sr.title} — Signed Copy Confirmation`,
      text: `Hello ${signerName},\n\nYour electronic signature on "${sr.title}" (${sr.agreement_type}) has been recorded on ${now}.\nDocument SHA-256: ${signedSha256}\n\nThank you,\nProAction Properties`
    });

    res.json({
      ok: true,
      status: 'signed',
      signedAt: now,
      signedDocumentId: signedDocId,
      signedSha256,
      signedPdfUrl: `/api/sign/${req.params.token}/signed-pdf`
    });
  }));

  /* ---------------- AUDIT LOGS, NOTIFICATIONS & DB BACKUP ---------------- */
  app.get('/api/audit-logs', requireAuth, ah(async (req, res) => {
    const { entityType, entityId, limit = 100 } = req.query;
    let sql = 'SELECT * FROM entity_audit_logs WHERE 1=1';
    const params = [];
    if (entityType) { sql += ' AND entity_type = ?'; params.push(entityType); }
    if (entityId) { sql += ' AND entity_id = ?'; params.push(entityId); }
    sql += ' ORDER BY created_at DESC LIMIT ?';
    params.push(Math.min(500, Number(limit) || 100));
    const logs = await db.all(sql, params);
    res.json({ logs });
  }));

  app.get('/api/notifications', requireAuth, ah(async (req, res) => {
    await checkDeadlinesAndGenerateNotifications(db);
    const rows = await db.all(
      `SELECT * FROM notifications
       WHERE recipient_user_id IS NULL OR recipient_user_id = ?
       ORDER BY created_at DESC
       LIMIT 60`,
      [req.currentUser.id]
    );

    const outbox = req.currentUser.role === 'Admin'
      ? await db.all('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 25')
      : [];

    res.json({
      notifications: rows,
      unreadCount: rows.filter((r) => !r.is_read).length,
      emailOutbox: outbox
    });
  }));

  app.get('/api/emails/outbox', requireAuth, ah(async (req, res) => {
    const emails = await db.all('SELECT * FROM email_outbox ORDER BY created_at DESC LIMIT 100');
    res.json({ emails });
  }));

  app.post('/api/notifications/:id/read', requireAuth, ah(async (req, res) => {
    await db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', [req.params.id]);
    res.json({ ok: true });
  }));

  app.post('/api/notifications/read-all', requireAuth, ah(async (req, res) => {
    await db.run('UPDATE notifications SET is_read = 1 WHERE recipient_user_id IS NULL OR recipient_user_id = ?', [req.currentUser.id]);
    res.json({ ok: true });
  }));

  app.post('/api/notifications/check-deadlines', requireAuth, ah(async (req, res) => {
    const generated = await checkDeadlinesAndGenerateNotifications(db);
    res.json({ ok: true, generated });
  }));

  app.get('/api/admin/backup', requireAuth, requireAdmin, ah(async (req, res) => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (db.driver === 'sqlite' && db.rawDb) {
      const baseTmp = process.env.VERCEL ? '/tmp' : uploadDir;
      fs.mkdirSync(baseTmp, { recursive: true });
      const tmpBackup = path.join(baseTmp, `backup-${Date.now()}-${crypto.randomUUID().slice(0, 6)}.db`);
      try {
        const escaped = tmpBackup.replace(/'/g, "''");
        db.rawDb.exec(`VACUUM INTO '${escaped}';`);
        const buf = fs.readFileSync(tmpBackup);
        fs.unlinkSync(tmpBackup);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="proaction-crm-backup-${stamp}.db"`);
        return res.send(buf);
      } catch (err) {
        if (fs.existsSync(tmpBackup)) fs.unlinkSync(tmpBackup);
        return res.status(500).json({ error: `Backup failed: ${err.message}` });
      }
    }

    // PostgreSQL full CRM JSON snapshot backup
    const tables = [
      'team_members', 'pipelines', 'pipeline_stages', 'stage_template_items',
      'contacts', 'properties', 'opportunity_contacts', 'property_checklist_items',
      'property_activities', 'form_submissions', 'entity_audit_logs',
      'signature_requests', 'signature_audit_logs', 'notifications', 'email_outbox',
      'follow_up_reminders', 'foreclosure_postponements', 'ghl_config', 'ghl_sync_logs'
    ];
    const snapshot = { exportedAt: new Date().toISOString(), driver: db.driver, tables: {} };
    for (const tbl of tables) {
      snapshot.tables[tbl] = await db.all(`SELECT * FROM ${tbl}`);
    }
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="proaction-crm-backup-${stamp}.json"`);
    res.send(JSON.stringify(snapshot, null, 2));
  }));

  function inferImageMime(file, fallback = 'image/png') {
    const rawMime = String(file?.mimetype || '').toLowerCase().trim();
    if (rawMime && rawMime !== 'application/octet-stream') return rawMime;
    const ext = path.extname(String(file?.originalname || '')).toLowerCase();
    if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
    if (ext === '.svg') return 'image/svg+xml';
    if (ext === '.webp') return 'image/webp';
    if (ext === '.ico') return 'image/x-icon';
    if (ext === '.png') return 'image/png';
    return fallback;
  }

  /* ---------------- CUSTOM BRANDING: WEBSITE LOGO & FAVICON ---------------- */
  app.get('/api/branding', ah(async (req, res) => {
    const b = await getBrandingSettings();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.json(serializeBrandingMeta(b));
  }));

  function setBrandingAssetCacheHeaders(req, res) {
    if (req.query?.v) {
      res.setHeader('Cache-Control', 'public, max-age=86400');
    } else {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
  }

  app.get('/api/branding/logo', ah(async (req, res) => {
    const b = await getBrandingSettings();
    setBrandingAssetCacheHeaders(req, res);
    if (b.logoBuffer) {
      res.setHeader('Content-Type', b.logoMime || 'image/png');
      return res.send(b.logoBuffer);
    }
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(DEFAULT_BRAND_SVG);
  }));

  app.get('/api/branding/favicon', ah(async (req, res) => {
    const b = await getBrandingSettings();
    setBrandingAssetCacheHeaders(req, res);
    if (b.faviconBuffer) {
      res.setHeader('Content-Type', b.faviconMime || 'image/png');
      return res.send(b.faviconBuffer);
    }
    if (b.logoBuffer) {
      res.setHeader('Content-Type', b.logoMime || 'image/png');
      return res.send(b.logoBuffer);
    }
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(DEFAULT_BRAND_SVG);
  }));

  app.get('/api/branding/footer', ah(async (req, res) => {
    const b = await getBrandingSettings();
    setBrandingAssetCacheHeaders(req, res);
    if (b.footerBuffer) {
      res.setHeader('Content-Type', b.footerMime || 'image/png');
      return res.send(b.footerBuffer);
    }
    res.status(404).end();
  }));

  const brandingMemoryUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 }
  }).fields([
    { name: 'logo', maxCount: 1 },
    { name: 'favicon', maxCount: 1 },
    { name: 'footer', maxCount: 1 }
  ]);

  app.post('/api/branding', requireAuth, requireAdmin, (req, res, next) => {
    brandingMemoryUpload(req, res, async (uploadErr) => {
      if (uploadErr) {
        const msg = uploadErr.code === 'LIMIT_FILE_SIZE'
          ? 'Logo / Favicon / Footer image must be 10MB or smaller.'
          : uploadErr.message;
        return res.status(400).json({ error: msg });
      }
      try {
        const body = req.body || {};
        if (body.brandName !== undefined && String(body.brandName).trim()) {
          await upsertAppSetting('brand_name', String(body.brandName).trim());
        }
        if (body.brandSub !== undefined) {
          await upsertAppSetting('brand_sub', String(body.brandSub).trim());
        }
        if (body.brandPhone !== undefined) {
          await upsertAppSetting('brand_phone', String(body.brandPhone).trim());
        }
        if (body.brandEmail !== undefined) {
          await upsertAppSetting('brand_email', String(body.brandEmail).trim());
        }
        if (body.brandAddress !== undefined) {
          await upsertAppSetting('brand_address', String(body.brandAddress).trim());
        }
        if (body.logoSize !== undefined) {
          await upsertAppSetting('brand_logo_size', String(body.logoSize));
        }
        if (body.pdfLogoSize !== undefined) {
          await upsertAppSetting('brand_pdf_logo_size', String(body.pdfLogoSize));
        }
        if (body.pdfLogoPosition !== undefined && ['left', 'center', 'right'].includes(body.pdfLogoPosition)) {
          await upsertAppSetting('brand_pdf_logo_position', body.pdfLogoPosition);
        }
        if (body.pdfWatermarkEnabled !== undefined) {
          await upsertAppSetting('brand_pdf_watermark_enabled', String(body.pdfWatermarkEnabled) === 'false' ? 'false' : 'true');
        }
        if (body.pdfWatermarkOpacity !== undefined) {
          await upsertAppSetting('brand_pdf_watermark_opacity', String(body.pdfWatermarkOpacity));
        }
        if (body.pdfWatermarkSize !== undefined) {
          await upsertAppSetting('brand_pdf_watermark_size', String(body.pdfWatermarkSize));
        }
        if (body.removeLogo === 'true') {
          await deleteAppSetting('brand_logo_b64');
          await deleteAppSetting('brand_logo_mime');
        }
        if (body.removeFavicon === 'true') {
          await deleteAppSetting('brand_favicon_b64');
          await deleteAppSetting('brand_favicon_mime');
        }
        if (body.removeFooter === 'true') {
          await deleteAppSetting('brand_footer_b64');
          await deleteAppSetting('brand_footer_mime');
        }

        const logoFile = req.files?.logo?.[0];
        if (logoFile) {
          const buf = readUploadedBuffer(logoFile);
          if (!buf || buf.length === 0) {
            return res.status(400).json({ error: 'Uploaded logo file appears empty.' });
          }
          await upsertAppSetting('brand_logo_b64', buf.toString('base64'));
          await upsertAppSetting('brand_logo_mime', inferImageMime(logoFile, 'image/png'));
        }
        const favFile = req.files?.favicon?.[0];
        if (favFile) {
          const buf = readUploadedBuffer(favFile);
          if (!buf || buf.length === 0) {
            return res.status(400).json({ error: 'Uploaded favicon file appears empty.' });
          }
          await upsertAppSetting('brand_favicon_b64', buf.toString('base64'));
          await upsertAppSetting('brand_favicon_mime', inferImageMime(favFile, 'image/png'));
        }
        const footerFile = req.files?.footer?.[0];
        if (footerFile) {
          const buf = readUploadedBuffer(footerFile);
          if (!buf || buf.length === 0) {
            return res.status(400).json({ error: 'Uploaded footer file appears empty.' });
          }
          await upsertAppSetting('brand_footer_b64', buf.toString('base64'));
          await upsertAppSetting('brand_footer_mime', inferImageMime(footerFile, 'image/png'));
        }

        await upsertAppSetting('branding_updated_at', String(Date.now()));
        await recordAuditLog({
          entityType: 'branding',
          entityId: 'branding',
          action: 'updated',
          summary: `Updated website Logo / Favicon / Footer / Brand Settings`,
          actor: req.currentUser
        });

        const updated = await getBrandingSettings();
        res.json({ ok: true, ...serializeBrandingMeta(updated) });
      } catch (err) {
        next(err);
      }
    });
  });

  return {
    recordAuditLog,
    recordEntityDiffs,
    upsertContactFromSubmission,
    linkContactToProperty
  };
}

module.exports = { registerCrmModules, resolveDocDiskPath, readDocBuffer, readUploadedBuffer, persistFileLocallyIfWritable };
