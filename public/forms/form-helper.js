(function () {
  function getQueryParam(key) {
    return new URLSearchParams(window.location.search).get(key) || '';
  }

  function setupEmbedMode(formType) {
    const isEmbed = getQueryParam('embed') === '1';
    const isTransparent = getQueryParam('bg') === 'transparent';
    if (isEmbed) {
      document.body.classList.add('embed-mode');
      document.body.style.padding = '10px';
      if (isTransparent) {
        document.body.style.background = 'transparent';
      }
      const header = document.querySelector('.intake-header');
      if (header) header.classList.add('hidden');
      const shell = document.querySelector('.intake-shell');
      if (shell) shell.style.width = '100%';
    }

    function notifyResize() {
      if (window.parent && window.parent !== window) {
        const h = Math.max(
          document.documentElement.scrollHeight || 0,
          document.body.scrollHeight || 0
        );
        window.parent.postMessage({ type: 'proaction-form-resize', formType, height: h }, '*');
      }
    }

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => notifyResize());
      ro.observe(document.body);
    }
    window.addEventListener('load', notifyResize);
    setTimeout(notifyResize, 120);
    return notifyResize;
  }

  function initConditionalSections(form, notifyResize) {
    function sync() {
      form.querySelectorAll('[data-show-when]').forEach((el) => {
        const spec = el.getAttribute('data-show-when') || '';
        const [fieldName, rawValues] = spec.split('=');
        const accepted = (rawValues || '').split('|').map((v) => v.trim());
        let actual = '';
        const inputs = form.querySelectorAll(`[name="${fieldName}"]`);
        inputs.forEach((inp) => {
          if (inp.type === 'radio' || inp.type === 'checkbox') {
            if (inp.checked) actual = inp.value;
          } else {
            actual = inp.value;
          }
        });
        const visible = accepted.includes(actual);
        el.classList.toggle('hidden', !visible);
        el.querySelectorAll('input, select, textarea').forEach((child) => {
          if (child.hasAttribute('data-req-when-visible')) {
            child.required = visible;
          }
        });
      });
      if (notifyResize) setTimeout(notifyResize, 40);
    }
    form.addEventListener('change', sync);
    sync();
  }

  function initSignaturePad(form, notifyResize) {
    const reqSlot = form.querySelector('[data-required-signature]');
    const optSlot = form.querySelector('[data-optional-signature]');
    const slot = reqSlot || optSlot;
    if (!slot) return null;

    const isRequired = Boolean(reqSlot);
    const title = slot.getAttribute('data-agreement-title') || 'Client Authorization & Intake Acknowledgment';
    slot.className = 'form-group full';
    slot.innerHTML = `
      <div class="form-section-title" style="margin-bottom:8px;">
        <i class="fi fi-sr-file-signature"></i>
        <span>${isRequired ? '5. Required Authorization &amp; Electronic Signature *' : 'Optional Electronic Signature &amp; Authorization'}</span>
      </div>
      ${isRequired ? `
        <div style="font-size:12.5px;color:var(--text-muted);background:#f7f5fe;border:1px solid var(--border);border-radius:10px;padding:10px 13px;margin-bottom:10px;line-height:1.5;">
          <strong>Authorization to Release Information:</strong> By signing below, I authorize ProAction Properties and its representatives to communicate with my mortgage lender/servicer, review loan/payoff details, and process this property evaluation and short-sale authorization.
        </div>
      ` : `
        <label class="choice-pill" style="width:fit-content;">
          <input type="checkbox" id="optSigToggle" />
          <span>Include my electronic signature now (Optional)</span>
        </label>
      `}
      <div id="optSigPanel" class="${isRequired ? '' : 'hidden'}" style="margin-top:${isRequired ? '0' : '10px'};padding:14px;border:1px solid var(--border);border-radius:12px;background:#faf9ff;">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <span style="font-size:12.5px;font-weight:600;color:var(--text);">Draw Signature Below Using Mouse or Touchscreen (${title})${isRequired ? ' *' : ''}</span>
          <button type="button" id="optSigClearBtn" class="btn btn-secondary btn-sm">Clear Signature</button>
        </div>
        <div class="form-sig-pad-wrap">
          <canvas id="optSigCanvas" class="form-sig-canvas"></canvas>
        </div>
        <label style="display:flex;align-items:flex-start;gap:8px;margin-top:10px;font-size:12.5px;color:var(--text-muted);font-weight:500;">
          <input type="checkbox" id="optSigConsent" style="margin-top:2px;" ${isRequired ? 'required' : ''} />
          <span>I agree that my electronic signature above is legally binding under ESIGN/UETA for "${title}".${isRequired ? ' *' : ''}</span>
        </label>
      </div>
    `;

    const toggle = slot.querySelector('#optSigToggle');
    const panel = slot.querySelector('#optSigPanel');
    const canvas = slot.querySelector('#optSigCanvas');
    const consent = slot.querySelector('#optSigConsent');
    const clearBtn = slot.querySelector('#optSigClearBtn');
    const ctx = canvas.getContext('2d');

    let sized = false;
    let drawing = false;
    let hasStroke = false;

    function ensureCanvasSize() {
      if (sized) return;
      const rect = canvas.getBoundingClientRect();
      const w = rect.width || 680;
      const h = rect.height || 170;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      canvas.width = w * ratio;
      canvas.height = h * ratio;
      ctx.scale(ratio, ratio);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#181433';
      sized = true;
    }

    if (isRequired) {
      setTimeout(() => { ensureCanvasSize(); if (notifyResize) notifyResize(); }, 40);
    }

    if (toggle) {
      toggle.addEventListener('change', () => {
        panel.classList.toggle('hidden', !toggle.checked);
        if (toggle.checked) {
          setTimeout(() => { ensureCanvasSize(); if (notifyResize) notifyResize(); }, 20);
        } else {
          if (sized) ctx.clearRect(0, 0, canvas.width, canvas.height);
          hasStroke = false;
          consent.checked = false;
          if (notifyResize) setTimeout(notifyResize, 20);
        }
      });
    }

    const getPos = (ev) => {
      const r = canvas.getBoundingClientRect();
      const pt = ev.touches ? ev.touches[0] : ev;
      return { x: pt.clientX - r.left, y: pt.clientY - r.top };
    };
    const start = (ev) => {
      ev.preventDefault();
      ensureCanvasSize();
      drawing = true;
      hasStroke = true;
      const p = getPos(ev);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    };
    const move = (ev) => {
      if (!drawing) return;
      ev.preventDefault();
      const p = getPos(ev);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    };
    const end = () => { drawing = false; };

    canvas.addEventListener('pointerdown', start);
    canvas.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);

    clearBtn.addEventListener('click', () => {
      if (sized) ctx.clearRect(0, 0, canvas.width, canvas.height);
      hasStroke = false;
    });

    const isActive = () => isRequired || Boolean(toggle && toggle.checked);
    return {
      title,
      isRequired,
      isEnabled: isActive,
      hasSignature: () => isActive() && hasStroke,
      isConsentAccepted: () => consent.checked,
      getDataUrl: () => (isActive() && hasStroke ? canvas.toDataURL('image/png') : ''),
      reset: () => {
        if (toggle) {
          toggle.checked = false;
          panel.classList.add('hidden');
        }
        if (sized) ctx.clearRect(0, 0, canvas.width, canvas.height);
        hasStroke = false;
        consent.checked = false;
      }
    };
  }

  function bindPublicForm(formId, formType, options = {}) {
    const form = document.getElementById(formId);
    if (!form) return;

    const notifyResize = setupEmbedMode(formType);
    const sigPad = initSignaturePad(form, notifyResize);

    const prePropId = getQueryParam('propertyId');
    if (prePropId && form.querySelector('[name="propertyId"]')) {
      form.querySelector('[name="propertyId"]').value = prePropId;
    }

    initConditionalSections(form, notifyResize);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = document.getElementById('formError');
      const okBox = document.getElementById('formSuccess');
      if (errBox) errBox.classList.add('hidden');
      if (okBox) okBox.classList.add('hidden');

      const email = (form.querySelector('[name="email"]')?.value || '').trim();
      const phone = (form.querySelector('[name="phone"]')?.value || '').trim();
      if (!email && !phone) {
        if (errBox) {
          errBox.textContent = 'Please provide at least an email address or a phone number so our team can contact you.';
          errBox.classList.remove('hidden');
          errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
          notifyResize();
        }
        return;
      }

      if (sigPad && sigPad.isRequired && !sigPad.hasSignature()) {
        if (errBox) {
          errBox.textContent = 'Please draw your electronic signature above before submitting.';
          errBox.classList.remove('hidden');
          errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
          notifyResize();
        }
        return;
      }

      if (sigPad && (sigPad.isRequired || sigPad.hasSignature()) && !sigPad.isConsentAccepted()) {
        if (errBox) {
          errBox.textContent = sigPad.isRequired
            ? 'Please check the electronic signature consent box before submitting.'
            : 'Please check the electronic signature consent box or clear your signature.';
          errBox.classList.remove('hidden');
          errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
          notifyResize();
        }
        return;
      }

      const btn = form.querySelector('button[type="submit"]');
      const origHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<i class="fi fi-rr-spinner"></i> Submitting...';

      try {
        const fd = new FormData();
        const checkboxesByName = new Map();
        const selectedFiles = [];
        Array.from(form.elements).forEach((el) => {
          if (!el.name || el.disabled) return;
          if (el.type === 'file') {
            Array.from(el.files || []).forEach((f) => {
              selectedFiles.push(f);
              fd.append('files', f);
            });
            return;
          }
          if (el.type === 'checkbox') {
            if (!checkboxesByName.has(el.name)) checkboxesByName.set(el.name, []);
            if (el.checked) checkboxesByName.get(el.name).push(el.value || 'Yes');
            return;
          }
          if (el.type === 'radio') {
            if (el.checked) fd.append(el.name, el.value);
            return;
          }
          if (el.value !== '') {
            fd.append(el.name, el.value.trim ? el.value.trim() : el.value);
          }
        });

        if (selectedFiles.length > 15) {
          throw new Error('Too many files selected (maximum 15 files per submission).');
        }
        const oversized = selectedFiles.find((f) => f.size > 25 * 1024 * 1024);
        if (oversized) {
          throw new Error(`File "${oversized.name}" exceeds the 25MB limit per file.`);
        }

        checkboxesByName.forEach((vals, name) => {
          if (vals.length > 0) fd.append(name, vals.join(', '));
        });

        if (sigPad && sigPad.hasSignature()) {
          fd.append('signatureDataUrl', sigPad.getDataUrl());
          fd.append('signatureConsentAccepted', 'true');
          fd.append('signatureTitle', sigPad.title);
        }

        const res = await fetch(`/api/forms/${encodeURIComponent(formType)}`, {
          method: 'POST',
          body: fd
        });
        const ct = res.headers.get('content-type') || '';
        const data = ct.includes('application/json') ? await res.json() : { error: await res.text() };
        if (!res.ok) {
          if (res.status === 413) {
            throw new Error('Uploaded file(s) exceed the server payload limit (try smaller files or fewer attachments at once).');
          }
          const cleanErr = typeof data?.error === 'string' && data.error.trim().startsWith('<')
            ? `Upload failed (${res.status}).`
            : data?.error;
          throw new Error(cleanErr || `Submission failed (${res.status}).`);
        }

        if (okBox) {
          const escHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const summaryRows = [
            `<li><strong>Submission Reference:</strong> <code>${escHtml(data.submissionId)}</code></li>`,
            `<li><strong>Contact Record:</strong> ${escHtml(data.contact?.full_name || 'Saved')} (${escHtml(data.contact?.category || 'Lead')}) — ${data.contactCreated ? 'Created' : 'Matched &amp; Updated'}</li>`
          ];
          if (data.propertyId) {
            summaryRows.push(`<li><strong>Pipeline Property &amp; Checklists:</strong> Opportunity <code>${escHtml(data.propertyId)}</code> updated with 12-stage tracking</li>`);
          }
          if (data.attachments && data.attachments.length > 0) {
            summaryRows.push(`<li><strong>Uploaded Documents:</strong> ${data.attachments.length} file(s) saved securely (${data.attachments.map((a) => escHtml(a.filename)).join(', ')})</li>`);
          }
          if (data.signedDocumentId) {
            summaryRows.push('<li><strong>Signed Authorization PDF:</strong> Executed &amp; attached to your CRM file</li>');
          }
          summaryRows.push('<li><strong>CRM Team Notification:</strong> Saved and team alerted immediately</li>');

          okBox.innerHTML = `
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
              <div style="width:44px;height:44px;border-radius:50%;background:var(--success);color:#fff;display:grid;place-items:center;font-size:20px;flex-shrink:0;">
                <i class="fi fi-sr-check"></i>
              </div>
              <div>
                <div style="font-weight:800;font-size:18px;color:var(--success);">Thank You! Everything Has Been Updated!</div>
                <div style="font-size:13.5px;color:var(--text-muted);margin-top:2px;">Thank you for submitting your form to ProAction Properties. Everything is updated in our CRM and a team member will review and follow up shortly.</div>
              </div>
            </div>
            <ul style="margin:0 0 14px 18px;padding:0;font-size:13px;line-height:1.7;color:var(--text);">
              ${summaryRows.join('')}
            </ul>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="button" id="formSubmitAnotherBtn" class="btn btn-primary btn-sm">
                <i class="fi fi-rr-refresh"></i> Submit Another Form
              </button>
              <a href="/forms/" class="btn btn-secondary btn-sm">
                <i class="fi fi-rr-apps"></i> All Forms Hub
              </a>
            </div>
          `;
          form.classList.add('hidden');
          okBox.classList.remove('hidden');
          okBox.scrollIntoView({ behavior: 'smooth', block: 'center' });

          const anotherBtn = document.getElementById('formSubmitAnotherBtn');
          if (anotherBtn) {
            anotherBtn.onclick = () => {
              okBox.classList.add('hidden');
              form.classList.remove('hidden');
              notifyResize();
            };
          }
        }
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({
            type: 'proaction-form-submitted',
            formType,
            submissionId: data.submissionId,
            contactId: data.contactId,
            propertyId: data.propertyId,
            signedDocumentId: data.signedDocumentId || null
          }, '*');
        }
        form.reset();
        if (sigPad) sigPad.reset();
        initConditionalSections(form, notifyResize);
        notifyResize();
        if (options.onSuccess) options.onSuccess(data);
      } catch (err) {
        if (errBox) {
          errBox.textContent = err.message;
          errBox.classList.remove('hidden');
          errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
          notifyResize();
        } else {
          alert(err.message);
        }
      } finally {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    });
  }

  async function applyPublicBranding() {
    try {
      const res = await fetch(`/api/branding?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const b = await res.json();
      const bust = `t=${Date.now()}`;
      if (b.faviconUrl) {
        document.querySelectorAll('link[rel*="icon"]').forEach((el) => el.remove());
        const link = document.createElement('link');
        link.rel = 'icon';
        link.href = `${b.faviconUrl}${b.faviconUrl.includes('?') ? '&' : '?'}${bust}`;
        document.head.appendChild(link);
      }
      if (b.hasLogo && b.logoUrl) {
        const logoSrc = `${b.logoUrl}${b.logoUrl.includes('?') ? '&' : '?'}${bust}`;
        document.querySelectorAll('.intake-header .brand-mark').forEach((el) => {
          el.style.background = '#ffffff';
          el.style.overflow = 'hidden';
          el.innerHTML = `<img src="${logoSrc}" alt="Logo" style="width:100%;height:100%;max-width:100%;max-height:100%;object-fit:contain;display:block;padding:3px;" />`;
        });
      }
      if (b.brandName) {
        document.querySelectorAll('.intake-header .brand-name').forEach((el) => { el.textContent = b.brandName; });
      }
    } catch {
      // Non-fatal
    }
  }

  applyPublicBranding();

  window.ProActionPublicForms = { bindPublicForm };
})();
