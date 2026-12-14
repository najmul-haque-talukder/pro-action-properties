const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { createApp } = require('../server/index');
const { PIPELINE_STAGES } = require('../server/seedData');

function setupTestApp(options = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'proaction-test-'));
  const app = createApp({
    dbPath: path.join(tmpDir, 'test.db'),
    uploadDir: path.join(tmpDir, 'uploads'),
    seedDefaultAdmin: options.seedDefaultAdmin
  });

  async function request(method, urlPath, { headers = {}, body = null, token = null } = {}) {
    const socket = new PassThrough();
    socket.remoteAddress = '127.0.0.1';
    const req = new http.IncomingMessage(socket);
    req.method = method.toUpperCase();
    req.url = urlPath;

    const normalizedHeaders = {};
    for (const [k, v] of Object.entries(headers)) {
      normalizedHeaders[k.toLowerCase()] = v;
    }
    if (token && !normalizedHeaders.authorization) {
      normalizedHeaders.authorization = `Bearer ${token}`;
    }

    let payloadBuffer = Buffer.alloc(0);
    if (body instanceof FormData) {
      const tempReq = new Request('http://localhost' + urlPath, { method: 'POST', body });
      normalizedHeaders['content-type'] = tempReq.headers.get('content-type');
      payloadBuffer = Buffer.from(await tempReq.arrayBuffer());
      normalizedHeaders['content-length'] = String(payloadBuffer.length);
    } else if (body !== null && typeof body === 'object') {
      payloadBuffer = Buffer.from(JSON.stringify(body), 'utf8');
      normalizedHeaders['content-type'] = normalizedHeaders['content-type'] || 'application/json';
      normalizedHeaders['content-length'] = String(payloadBuffer.length);
    } else if (typeof body === 'string') {
      payloadBuffer = Buffer.from(body, 'utf8');
      normalizedHeaders['content-length'] = String(payloadBuffer.length);
    }

    req.headers = normalizedHeaders;

    return new Promise((resolve, reject) => {
      const res = new http.ServerResponse(req);
      const chunks = [];

      // Capture writes without attaching a socket so large static files never backpressure
      const origWrite = res.write.bind(res);
      const origEnd = res.end.bind(res);
      res.write = (chunk, encoding, cb) => {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        if (typeof encoding === 'function') encoding();
        else if (typeof cb === 'function') cb();
        return true;
      };
      res.end = (chunk, encoding, cb) => {
        if (chunk && typeof chunk !== 'function') {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
        }
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        if (typeof chunk === 'function') chunk();
        else if (typeof encoding === 'function') encoding();
        else if (typeof cb === 'function') cb();
        resolve({ status: res.statusCode, headers: res.getHeaders(), text, json, buffer: raw });
        return origEnd();
      };

      res.on('error', reject);
      app(req, res);

      process.nextTick(() => {
        if (payloadBuffer.length > 0) req.push(payloadBuffer);
        req.push(null);
      });
    });
  }

  return {
    request,
    close: async () => {
      await app.closeDb();
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Ignore transient Windows temp folder locks during cleanup
      }
    }
  };
}

test('Seeds default admin amtaylor80@gmail.com with zero dummy properties, requires auth, and supports login/user management/reset', async () => {
  const srv = setupTestApp();
  try {
    // 1. Fresh DB has default Admin seeded (needsBootstrap: false) & blocks unauthenticated API calls
    const status1 = (await srv.request('GET', '/api/auth/status')).json;
    assert.equal(status1.needsBootstrap, false);
    assert.equal(status1.authenticated, false);

    const unauthDash = await srv.request('GET', '/api/dashboard');
    assert.equal(unauthDash.status, 401);

    // 2. Default Admin logs in with ONLY email + password (no access key required alongside email/password)
    const missingPwLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com' }
    });
    assert.equal(missingPwLogin.status, 400);

    const wrongPwLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'WrongPassword' }
    });
    assert.equal(wrongPwLogin.status, 401);

    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: {
        email: 'amtaylor80@gmail.com',
        password: 'Amtaylor80@'
      }
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.json.user.role, 'Admin');
    assert.equal(adminLogin.json.user.email, 'amtaylor80@gmail.com');
    const adminToken = adminLogin.json.token;

    // 3. Verify zero dummy properties exist
    const propsRes = await srv.request('GET', '/api/properties', { token: adminToken });
    assert.equal(propsRes.status, 200);
    assert.equal(propsRes.json.properties.length, 0);

    // 4. Subsequent public self-registration requires Login Access Passkey & cannot become Admin
    const regNoPasskey = await srv.request('POST', '/api/auth/register', {
      body: {
        name: 'Unauthorized User',
        email: 'unauth@proaction.test',
        password: 'password123'
      }
    });
    assert.equal(regNoPasskey.status, 403);

    const regTC = await srv.request('POST', '/api/auth/register', {
      body: {
        name: 'Coordinator User',
        email: 'tc@proaction.test',
        password: 'password123',
        passkey: 'PROACTION2026',
        role: 'Admin' // attempt escalation
      }
    });
    assert.equal(regTC.status, 201);
    assert.notEqual(regTC.json.user.role, 'Admin');
    assert.equal(regTC.json.user.role, 'Transaction Coordinator');

    // 5. Admin creates a Field Inspector & tests login/logout/password change
    const createInspector = await srv.request('POST', '/api/users', {
      token: adminToken,
      body: {
        name: 'Field Inspector',
        email: 'inspector@proaction.test',
        password: 'secret123',
        role: 'Field Inspector'
      }
    });
    assert.equal(createInspector.status, 201);
    assert.equal(createInspector.json.user.role, 'Field Inspector');

    const loginRes = await srv.request('POST', '/api/auth/login', {
      body: { email: 'inspector@proaction.test', password: 'secret123', passkey: 'PROACTION2026' }
    });
    assert.equal(loginRes.status, 200);
    const inspectorToken = loginRes.json.token;

    // 6. Logout invalidates token
    await srv.request('POST', '/api/auth/logout', { token: inspectorToken });
    const afterLogout = await srv.request('GET', '/api/auth/me', { token: inspectorToken });
    assert.equal(afterLogout.status, 401);

    // 7. Forgot password & reset password flow
    const loginAgain = await srv.request('POST', '/api/auth/login', {
      body: { email: 'inspector@proaction.test', password: 'secret123', passkey: 'PROACTION2026' }
    });
    const oldToken = loginAgain.json.token;

    const forgotRes = await srv.request('POST', '/api/auth/forgot-password', {
      body: { email: 'inspector@proaction.test' }
    });
    assert.equal(forgotRes.status, 200);
    assert.ok(forgotRes.json.resetCode);

    const badReset = await srv.request('POST', '/api/auth/reset-password', {
      body: { email: 'inspector@proaction.test', code: '000000', newPassword: 'newpassword99' }
    });
    assert.equal(badReset.status, 400);

    const goodReset = await srv.request('POST', '/api/auth/reset-password', {
      body: { email: 'inspector@proaction.test', code: forgotRes.json.resetCode, newPassword: 'newpassword99' }
    });
    assert.equal(goodReset.status, 200);

    // Old sessions are revoked after password reset
    const oldSessionCheck = await srv.request('GET', '/api/auth/me', { token: oldToken });
    assert.equal(oldSessionCheck.status, 401);

    // Old password fails, new password succeeds
    const failOldPw = await srv.request('POST', '/api/auth/login', {
      body: { email: 'inspector@proaction.test', password: 'secret123', passkey: 'PROACTION2026' }
    });
    assert.equal(failOldPw.status, 401);

    const okNewPw = await srv.request('POST', '/api/auth/login', {
      body: { email: 'inspector@proaction.test', password: 'newpassword99', passkey: 'PROACTION2026' }
    });
    assert.equal(okNewPw.status, 200);

    // 8. Admin updates Login Access Passkey -> old passkey stops working, new passkey works
    const rotFail = await srv.request('PUT', '/api/security/login-passkey', {
      token: adminToken,
      body: { currentPassword: 'Wrong', newPasskey: 'TEAM999' }
    });
    assert.equal(rotFail.status, 401);

    const rotOk = await srv.request('PUT', '/api/security/login-passkey', {
      token: adminToken,
      body: { currentPassword: 'Amtaylor80@', newPasskey: 'TEAM999' }
    });
    assert.equal(rotOk.status, 200);

    assert.equal(
      (await srv.request('POST', '/api/auth/login-passkey', { body: { passkey: 'PROACTION2026' } })).status,
      401
    );
    assert.equal(
      (await srv.request('POST', '/api/auth/login-passkey', { body: { passkey: 'TEAM999' } })).status,
      200
    );
    assert.equal(
      (await srv.request('POST', '/api/auth/login', { body: { email: 'inspector@proaction.test', password: 'newpassword99' } })).status,
      200
    );
  } finally {
    srv.close();
  }
});

test('12 stages & exact template checklist items match requirements', async () => {
  const srv = setupTestApp();
  try {
    const login = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = login.json.token;

    const res = await srv.request('GET', '/api/templates', { token });
    assert.equal(res.status, 200);
    assert.equal(res.json.stages.length, 12);

    for (let i = 0; i < PIPELINE_STAGES.length; i += 1) {
      const expected = PIPELINE_STAGES[i];
      const actual = res.json.stages[i];
      assert.equal(actual.id, expected.id);
      assert.equal(actual.name, expected.name);
      assert.deepEqual(
        actual.items.map((x) => x.title),
        expected.checklist
      );
    }
  } finally {
    srv.close();
  }
});

test('Website intake creates property with checklists & custom items + reorder + audit stamps + preserved across stage moves', async () => {
  const srv = setupTestApp({ seedDefaultAdmin: false });
  try {
    const reg = await srv.request('POST', '/api/auth/register', {
      body: { name: 'Jordan Lee', email: 'jordan@test.com', password: 'password123' }
    });
    const token = reg.json.token;

    // 1. Public website intake (no auth required)
    const intakeRes = await srv.request('POST', '/api/leads/intake', {
      body: {
        address: '999 Palm Bay Rd',
        city: 'Miami',
        state: 'FL',
        zip: '33131',
        sellerName: 'Carlos Mendez',
        sellerPhone: '(305) 555-0100',
        referralSource: 'Website Short Sale Form'
      }
    });
    assert.equal(intakeRes.status, 201);
    const { propertyId } = intakeRes.json;

    // 2. Fetch property file & add custom checklist item in Stage 1
    let detail = (await srv.request('GET', `/api/properties/${propertyId}`, { token })).json;
    assert.equal(detail.property.current_stage_id, 1);
    assert.equal(detail.stages[0].progress.total, 4);

    const customRes = await srv.request('POST', `/api/properties/${propertyId}/checklists`, {
      token,
      body: {
        stageId: 1,
        title: 'Verify wholesaler JV agreement',
        assignedToId: reg.json.user.id,
        dueDate: '2026-12-15'
      }
    });
    assert.equal(customRes.status, 201);
    const { item: customItem } = customRes.json;

    // 3. Reorder checklist items
    const stage1Ids = detail.stages[0].items.map((x) => x.id);
    const reorderedIds = [customItem.id, ...stage1Ids];
    const reorderRes = await srv.request('POST', `/api/properties/${propertyId}/checklists/reorder`, {
      token,
      body: { orderedIds: reorderedIds }
    });
    assert.equal(reorderRes.status, 200);

    // 4. Complete task and verify authenticated user stamp
    const checkRes = await srv.request('PATCH', `/api/properties/${propertyId}/checklists/${customItem.id}`, {
      token,
      body: { isCompleted: true }
    });
    assert.equal(checkRes.status, 200);
    assert.equal(checkRes.json.item.is_completed, 1);
    assert.equal(checkRes.json.item.completed_by_name, 'Jordan Lee');
    assert.ok(checkRes.json.item.completed_at);

    // 5. Move property manually from Stage 1 to Stage 6 and confirm Stage 1 checklist stays saved
    const moveRes = await srv.request('POST', `/api/properties/${propertyId}/move-stage`, {
      token,
      body: { targetStageId: 6, reason: 'Fast-tracked seller already has docs' }
    });
    assert.equal(moveRes.status, 200);

    detail = (await srv.request('GET', `/api/properties/${propertyId}`, { token })).json;
    assert.equal(detail.property.current_stage_id, 6);
    assert.equal(detail.stages[0].progress.completed, 1);
    assert.equal(detail.stages[0].progress.total, 5);
    assert.equal(detail.stages[0].items[0].id, customItem.id);

    // 6. Export pipeline CSV
    const csvRes = await srv.request('GET', '/api/export/pipeline.csv', { token });
    assert.equal(csvRes.status, 200);
    assert.ok(csvRes.text.includes('999 Palm Bay Rd'));
  } finally {
    srv.close();
  }
});

test('Modifying stage template does NOT alter existing deals unless explicitly chosen', async () => {
  const srv = setupTestApp();
  try {
    const login = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = login.json.token;

    const existingDeal = (await srv.request('POST', '/api/properties', {
      token,
      body: { address: '418 Existing St' }
    })).json.property;

    const beforeProp = (await srv.request('GET', `/api/properties/${existingDeal.id}`, { token })).json;
    const beforeStage2Count = beforeProp.stages[1].progress.total;

    const tplRes1 = await srv.request('POST', '/api/templates/2/items', {
      token,
      body: {
        title: 'Confirm HOA monthly dues',
        applyToExistingDeals: false
      }
    });
    assert.equal(tplRes1.status, 201);
    assert.equal(tplRes1.json.updatedDealsCount, 0);

    const midProp = (await srv.request('GET', `/api/properties/${existingDeal.id}`, { token })).json;
    assert.equal(midProp.stages[1].progress.total, beforeStage2Count);

    const newDeal = (await srv.request('POST', '/api/properties', {
      token,
      body: { address: '123 New Template St' }
    })).json.property;
    const newDealDetail = (await srv.request('GET', `/api/properties/${newDeal.id}`, { token })).json;
    assert.equal(newDealDetail.stages[1].progress.total, beforeStage2Count + 1);

    const syncRes = await srv.request('POST', '/api/templates/2/sync-existing', {
      token,
      body: { propertyIds: [existingDeal.id] }
    });
    assert.equal(syncRes.json.addedItems, 1);

    const afterProp = (await srv.request('GET', `/api/properties/${existingDeal.id}`, { token })).json;
    assert.equal(afterProp.stages[1].progress.total, beforeStage2Count + 1);
  } finally {
    srv.close();
  }
});

test('Document upload enforces role-based access restrictions, reminders, foreclosure postponement, GHL webhook, and static assets', async () => {
  const srv = setupTestApp();
  try {
    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const adminToken = adminLogin.json.token;

    await srv.request('POST', '/api/users', {
      token: adminToken,
      body: { name: 'Inspector', email: 'insp@test.com', password: 'password123', role: 'Field Inspector' }
    });
    const inspLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'insp@test.com', password: 'password123', passkey: 'PROACTION2026' }
    });
    const inspToken = inspLogin.json.token;

    const prop = (await srv.request('POST', '/api/properties', {
      token: adminToken,
      body: { address: '700 Harbor Dr', foreclosureDate: '2026-12-10' }
    })).json.property;

    const fd = new FormData();
    fd.append('file', new Blob(['Confidential settlement terms'], { type: 'text/plain' }), 'approval.txt');
    fd.append('title', 'Confidential Lender Approval');
    fd.append('category', 'Lender Approvals');
    fd.append('accessLevel', 'admin_only');

    const upRes = await srv.request('POST', `/api/properties/${prop.id}/documents`, {
      token: adminToken,
      body: fd
    });
    assert.equal(upRes.status, 201);
    const { document: doc } = upRes.json;

    const deniedRes = await srv.request('GET', `/api/documents/${doc.id}/download`, { token: inspToken });
    assert.equal(deniedRes.status, 403);

    const allowedRes = await srv.request('GET', `/api/documents/${doc.id}/download`, { token: adminToken });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.text, 'Confidential settlement terms');

    const ppRes = await srv.request('POST', `/api/properties/${prop.id}/foreclosure/postponement`, {
      token: adminToken,
      body: {
        newDate: '2027-02-15',
        verifiedBy: 'Marcus Vance',
        verificationSource: 'Lender Written Confirmation',
        confirmationNumber: 'PP-7788'
      }
    });
    assert.equal(ppRes.status, 201);

    const remRes = await srv.request('POST', `/api/properties/${prop.id}/reminders`, {
      token: adminToken,
      body: {
        title: 'Confirm title receipt of postponement',
        reminderType: 'Title / Closing',
        dueAt: '2026-12-20T14:00:00.000Z',
        assignedToId: adminLogin.json.user.id
      }
    });
    assert.equal(remRes.status, 201);

    const ghlRes = await srv.request('POST', '/api/ghl/webhook', {
      headers: { 'x-ghl-secret': 'proaction-ghl-secret' },
      body: {
        opportunityId: 'ghl-test-opp-1',
        contactId: 'ghl-test-cnt-1',
        property_address: '2020 Brickell Ave',
        full_name: 'Sofia Chen',
        stageName: 'Seller Contacted'
      }
    });
    assert.equal(ghlRes.status, 201);
    assert.equal(ghlRes.json.action, 'created');

    const ghlProp = (await srv.request('GET', `/api/properties/${ghlRes.json.propertyId}`, { token: adminToken })).json;
    assert.equal(ghlProp.property.current_stage_id, 2);

    const dash = (await srv.request('GET', '/api/dashboard', { token: adminToken })).json;
    assert.equal(dash.stageCounts.length, 12);
    assert.equal(dash.teamAccountability.length, 2);

    // Verify public pages and local Flaticon UIcons CSS
    const htmlRes = await srv.request('GET', '/');
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.text.includes('/vendor/flaticon/css/regular/rounded.css'));
    assert.ok(htmlRes.text.includes('openForgotPwBtn'));
    assert.ok(htmlRes.text.includes('data-toggle-pw'));

    const leadFormRes = await srv.request('GET', '/lead-form.html');
    assert.equal(leadFormRes.status, 200);
    assert.ok(leadFormRes.text.includes('Short-Sale Property Intake Portal'));

    const flaticonReg = await srv.request('GET', '/vendor/flaticon/css/regular/rounded.css');
    assert.equal(flaticonReg.status, 200);
    assert.ok(flaticonReg.text.includes('uicons-regular-rounded'));
  } finally {
    srv.close();
  }
});

test('Supports creating custom pipelines and stages, isolated stage checklists, and bottom scrollbar layout', async () => {
  const srv = setupTestApp();
  try {
    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = adminLogin.json.token;

    // Default pipeline must be named "ProAction Properties"
    const listPip = (await srv.request('GET', '/api/pipelines', { token })).json;
    assert.equal(listPip.pipelines[0].name, 'ProAction Properties');
    assert.equal(listPip.pipelines[0].is_default, 1);

    // 1. Create a brand new pipeline with initial stages
    const pipRes = await srv.request('POST', '/api/pipelines', {
      token,
      body: {
        name: 'Wholesale Acquisitions',
        description: 'Direct cash wholesale pipeline',
        stages: [
          { name: 'New Wholesale Lead', description: 'Incoming deal', checklist: ['Verify ARV', 'Check seller motivation'] },
          { name: 'Under Contract', description: 'Executed AB contract', checklist: ['Send to title'] }
        ]
      }
    });
    assert.equal(pipRes.status, 201);
    const customPip = pipRes.json.pipeline;
    assert.equal(customPip.stages.length, 2);

    // 2. Add a new stage to the custom pipeline
    const addStageRes = await srv.request('POST', `/api/pipelines/${customPip.id}/stages`, {
      token,
      body: {
        name: 'Buyer Assigned',
        description: 'Dispo complete',
        checklistItems: ['Collect EMD']
      }
    });
    assert.equal(addStageRes.status, 201);
    const stage3 = addStageRes.json.stage;
    assert.equal(stage3.name, 'Buyer Assigned');

    // 3. Edit and delete an empty temporary stage
    const tempStage = (await srv.request('POST', `/api/pipelines/${customPip.id}/stages`, {
      token,
      body: { name: 'Temp Stage' }
    })).json.stage;
    const patchStage = await srv.request('PATCH', `/api/stages/${tempStage.id}`, {
      token,
      body: { name: 'Renamed Temp Stage' }
    });
    assert.equal(patchStage.status, 200);
    assert.equal(patchStage.json.stage.name, 'Renamed Temp Stage');

    // Stage delete succeeds directly with single confirmation
    const delStage = await srv.request('DELETE', `/api/stages/${tempStage.id}`, { token });
    assert.equal(delStage.status, 200);

    // 4. Create a property inside the new custom pipeline and verify it receives only that pipeline's 3 stages
    const propRes = await srv.request('POST', '/api/properties', {
      token,
      body: {
        pipelineId: customPip.id,
        address: '888 Wholesale Way',
        sellerName: 'Sam Buyer'
      }
    });
    assert.equal(propRes.status, 201);
    const prop = propRes.json.property;
    assert.equal(prop.pipeline_id, customPip.id);
    assert.equal(prop.current_stage_id, customPip.stages[0].id);

    const propDetail = (await srv.request('GET', `/api/properties/${prop.id}`, { token })).json;
    assert.equal(propDetail.stages.length, 3);
    assert.equal(propDetail.stages[0].items.length, 2);
    assert.equal(propDetail.stages[2].items.length, 1);

    // 5. Verify bottom scrollbar CSS & pipeline creation controls in served static assets
    const cssRes = await srv.request('GET', '/styles.css');
    assert.equal(cssRes.status, 200);
    assert.ok(cssRes.text.includes('.view-content.pipeline-active'));

    const jsRes = await srv.request('GET', '/app.js');
    assert.equal(jsRes.status, 200);
    assert.ok(jsRes.text.includes('openNewPipelineModal'));
    assert.ok(jsRes.text.includes('openNewStageModal'));
  } finally {
    srv.close();
  }
});

test('full CRM lifecycle: contacts, 4 public forms, multi-opportunity linking, versioning, audit history, e-signature PDF, notifications & backup', async () => {
  const srv = setupTestApp();
  try {
    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = adminLogin.json.token;

    // Register a second team member for task assignment notifications & RBAC checks
    const tcRes = await srv.request('POST', '/api/auth/register', {
      body: {
        name: 'Taylor Coordinator',
        email: 'taylor@proaction.test',
        password: 'password123',
        passkey: 'PROACTION2026',
        role: 'Transaction Coordinator',
        title: 'TC'
      }
    });
    assert.equal(tcRes.status, 201);
    const tcToken = tcRes.json.token;
    const tcUser = tcRes.json.user;

    // 1. Public Form 1: New Lead Registration Form with attachment
    const newLeadFd = new FormData();
    newLeadFd.append('fullName', 'Jordan Seller');
    newLeadFd.append('contactCategory', 'Seller');
    newLeadFd.append('phone', '(555) 111-2233');
    newLeadFd.append('email', 'jordan.seller@example.com');
    newLeadFd.append('leadSource', 'Wholesaler');
    newLeadFd.append('address', '742 Evergreen Terrace');
    newLeadFd.append('city', 'Tampa');
    newLeadFd.append('state', 'FL');
    newLeadFd.append('zip', '33604');
    newLeadFd.append('estimatedValue', '360000');
    newLeadFd.append('mortgageBalance', '395000');
    newLeadFd.append('files', new Blob(['Notice of Default PDF content'], { type: 'application/pdf' }), 'foreclosure-notice.pdf');

    const nlRes = await srv.request('POST', '/api/forms/new-lead', { body: newLeadFd });
    assert.equal(nlRes.status, 201);
    assert.ok(nlRes.json.contact.id);
    assert.ok(nlRes.json.propertyId);
    assert.equal(nlRes.json.attachments.length, 1);

    const sellerContactId = nlRes.json.contact.id;
    const prop1Id = nlRes.json.propertyId;

    // 2. Public Form 2: Seller Information & Authorization Form rejects missing signature (400),
    // and when signed preserves BOTH submissions without overwriting
    const sampleSigPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mP8z8BQz0BAwMDAwMDIQCRgJEYR0QpwApgRTAqmCV0B0QpQ3gQA8wYICd2x5fUAAAAASUVORK5CYII=';
    const unsignedSellerFd = new FormData();
    unsignedSellerFd.append('fullName', 'Jordan Seller');
    unsignedSellerFd.append('email', 'jordan.seller@example.com');
    unsignedSellerFd.append('address', '742 Evergreen Terrace');
    const unsignedSlRes = await srv.request('POST', '/api/forms/seller', { body: unsignedSellerFd });
    assert.equal(unsignedSlRes.status, 400);

    const sellerFd = new FormData();
    sellerFd.append('fullName', 'Jordan Seller');
    sellerFd.append('email', 'jordan.seller@example.com');
    sellerFd.append('address', '742 Evergreen Terrace');
    sellerFd.append('city', 'Tampa');
    sellerFd.append('state', 'FL');
    sellerFd.append('zip', '33604');
    sellerFd.append('occupancy', 'Owner-Occupied');
    sellerFd.append('hardshipReason', 'Medical bills & job transition');
    sellerFd.append('propertyId', prop1Id);
    sellerFd.append('signatureConsentAccepted', 'true');
    sellerFd.append('signatureDataUrl', sampleSigPng);

    const slRes = await srv.request('POST', '/api/forms/seller', { body: sellerFd });
    assert.equal(slRes.status, 201);
    assert.equal(slRes.json.contact.id, sellerContactId);
    assert.ok(slRes.json.signedDocumentId, 'Signed seller submission should generate signed authorization PDF');

    const contactDetail = (await srv.request('GET', `/api/contacts/${sellerContactId}`, { token })).json;
    assert.equal(contactDetail.submissions.length, 2, 'Both public form submissions must be preserved');

    // 3. Public Forms 3 & 4: Buyer & Investor Information Forms
    const buyerFd = new FormData();
    buyerFd.append('fullName', 'Morgan Buyer');
    buyerFd.append('email', 'morgan.buyer@example.com');
    buyerFd.append('maxBudget', '420000');
    buyerFd.append('financingType', 'Conventional');
    buyerFd.append('preApprovalLender', 'Chase Home Lending');
    const byRes = await srv.request('POST', '/api/forms/buyer', { body: buyerFd });
    assert.equal(byRes.status, 201);
    assert.equal(byRes.json.contact.category, 'Buyer');

    const investorFd = new FormData();
    investorFd.append('fullName', 'Devon Investor');
    investorFd.append('companyName', 'Suncoast Capital LLC');
    investorFd.append('phone', '813-555-9000');
    investorFd.append('maxBudget', '650000');
    investorFd.append('propertyId', prop1Id);
    const invRes = await srv.request('POST', '/api/forms/investor', { body: investorFd });
    assert.equal(invRes.status, 201);
    assert.equal(invRes.json.contact.category, 'Investor');

    // 4. Duplicate contact detection & multi-opportunity linking
    const dupCheck = await srv.request('POST', '/api/contacts', {
      token,
      body: { fullName: 'Duplicate Seller', email: 'JORDAN.SELLER@example.com', category: 'Seller' }
    });
    assert.equal(dupCheck.status, 409);
    assert.equal(dupCheck.json.duplicates.length, 1);

    const prop2Res = await srv.request('POST', '/api/properties', {
      token,
      body: { address: '910 Bayshore Blvd', city: 'Tampa', state: 'FL', zip: '33606' }
    });
    assert.equal(prop2Res.status, 201);
    const prop2Id = prop2Res.json.property.id;

    const linkSecondOpp = await srv.request('POST', `/api/properties/${prop2Id}/contacts`, {
      token,
      body: { contactId: invRes.json.contact.id, relationshipRole: 'Investor' }
    });
    assert.equal(linkSecondOpp.status, 201);

    const invDetail = (await srv.request('GET', `/api/contacts/${invRes.json.contact.id}`, { token })).json;
    assert.equal(invDetail.opportunities.length, 2, 'Investor contact linked to 2 opportunities');

    // 5. Historical change tracking on contact & property edits
    await srv.request('PATCH', `/api/contacts/${sellerContactId}`, {
      token,
      body: { notes: 'Confirmed short-sale hardship package requested', assignedToId: tcUser.id }
    });
    await srv.request('PATCH', `/api/properties/${prop1Id}`, {
      token,
      body: { expectedClosingDate: '2026-12-30', estimatedValue: 372000 }
    });

    const updatedProp = (await srv.request('GET', `/api/properties/${prop1Id}`, { token })).json;
    assert.equal(updatedProp.property.expected_closing_date, '2026-12-30');
    assert.ok(updatedProp.auditLogs.some((l) => l.field_name === 'expected_closing_date' && l.new_value === '2026-12-30'));
    assert.ok(updatedProp.auditLogs.some((l) => l.field_name === 'estimated_value' && l.old_value === '360000' && l.new_value === '372000'));

    // 6. Document versioning & contact document upload
    const cDocFd = new FormData();
    cDocFd.append('title', 'Hardship Affidavit');
    cDocFd.append('category', 'Authorization & Hardship');
    cDocFd.append('status', 'Draft');
    cDocFd.append('file', new Blob(['Draft v1'], { type: 'text/plain' }), 'hardship-v1.txt');
    const cDocRes = await srv.request('POST', `/api/contacts/${sellerContactId}/documents`, { token, body: cDocFd });
    assert.equal(cDocRes.status, 201);
    const docV1Id = cDocRes.json.document.id;

    const v2Fd = new FormData();
    v2Fd.append('status', 'Approved');
    v2Fd.append('notes', 'Signed wet-ink copy uploaded');
    v2Fd.append('file', new Blob(['Final Approved v2'], { type: 'text/plain' }), 'hardship-v2.txt');
    const v2Res = await srv.request('POST', `/api/documents/${docV1Id}/versions`, { token, body: v2Fd });
    assert.equal(v2Res.status, 201);
    assert.equal(v2Res.json.document.version_number, 2);
    assert.equal(v2Res.json.document.status, 'Approved');

    const versionsRes = await srv.request('GET', `/api/documents/${v2Res.json.document.id}/versions`, { token });
    assert.equal(versionsRes.status, 200);
    assert.equal(versionsRes.json.versions.length, 2);
    assert.equal(versionsRes.json.versions[0].is_latest, 1);
    assert.equal(versionsRes.json.versions[1].is_latest, 0);

    // 7. E-Signature workflow: prepare, view, validate consent/email, sign, generate PDF & auto-attach
    const sigFd = new FormData();
    sigFd.append('agreementType', 'Seller Authorization Agreement');
    sigFd.append('title', 'Seller Third-Party Authorization');
    sigFd.append('signerName', 'Jordan Seller');
    sigFd.append('signerEmail', 'jordan.seller@example.com');
    sigFd.append('contactId', sellerContactId);
    sigFd.append('propertyId', prop1Id);
    sigFd.append('agreementBody', 'Homeowner authorizes ProAction Properties to negotiate short sale with lender.');
    const createSig = await srv.request('POST', '/api/signatures', { token, body: sigFd });
    assert.equal(createSig.status, 201);
    const sigToken = createSig.json.signatureRequest.signing_token;
    const sigId = createSig.json.signatureRequest.id;

    const viewSig = await srv.request('GET', `/api/sign/${sigToken}`);
    assert.equal(viewSig.status, 200);
    assert.equal(viewSig.json.status, 'viewed');

    // Valid 1x1 PNG signature sample (>100 bytes padded PNG via clean valid 8x8 white PNG data URL)
    const samplePngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mP8z8BQz0BAwMDAwMDIQCRgJEYR0QpwApgRTAqmCV0B0QpQ3gQA8wYICd2x5fUAAAAASUVORK5CYII=';

    // Missing email match must be rejected
    const badEmailSign = await srv.request('POST', `/api/sign/${sigToken}`, {
      body: { signerName: 'Jordan Seller', signerEmail: 'wrong@example.com', consentAccepted: true, signatureDataUrl: samplePngDataUrl }
    });
    assert.equal(badEmailSign.status, 400);

    const completeSign = await srv.request('POST', `/api/sign/${sigToken}`, {
      body: { signerName: 'Jordan Seller', signerEmail: 'jordan.seller@example.com', consentAccepted: true, signatureDataUrl: samplePngDataUrl }
    });
    assert.equal(completeSign.status, 200);
    assert.equal(completeSign.json.status, 'signed');
    assert.ok(completeSign.json.signedDocumentId);
    assert.ok(completeSign.json.signedSha256);

    // Download generated signed PDF and verify %PDF- header
    const pdfDl = await srv.request('GET', `/api/sign/${sigToken}/signed-pdf`);
    assert.equal(pdfDl.status, 200);
    assert.equal(pdfDl.buffer.subarray(0, 4).toString('utf8'), '%PDF');

    // Audit trail must include created, viewed, signed events & signed document auto-attached to property
    const sigAudit = (await srv.request('GET', `/api/signatures/${sigId}`, { token })).json;
    assert.deepEqual(sigAudit.auditLogs.map((a) => a.event_type), ['created', 'viewed', 'signed']);

    const propAfterSign = (await srv.request('GET', `/api/properties/${prop1Id}`, { token })).json;
    assert.ok(propAfterSign.documents.some((d) => d.id === completeSign.json.signedDocumentId && d.status === 'Signed'));

    // 8. Notifications, Deadline Checks, Email Outbox & Admin DB Backup RBAC
    const checklistItemId = propAfterSign.stages[0].items[0].id;
    const assignItem = await srv.request('PATCH', `/api/properties/${prop1Id}/checklists/${checklistItemId}`, {
      token,
      body: { assignedToId: tcUser.id }
    });
    assert.equal(assignItem.status, 200);

    const adminNotifs = (await srv.request('GET', '/api/notifications', { token })).json;
    assert.ok(adminNotifs.notifications.some((n) => n.event_type === 'new_lead'));
    assert.ok(adminNotifs.notifications.some((n) => n.event_type === 'form_submitted'));
    assert.ok(adminNotifs.notifications.some((n) => n.event_type === 'document_signed'));

    const tcNotifs = (await srv.request('GET', '/api/notifications', { token: tcToken })).json;
    assert.ok(tcNotifs.notifications.some((n) => n.event_type === 'task_assigned'));

    const outbox = (await srv.request('GET', '/api/emails/outbox', { token })).json;
    assert.ok(outbox.emails.length >= 4, 'Automated emails logged for forms & signatures');

    // Non-admin cannot download full DB backup
    const nonAdminBackup = await srv.request('GET', '/api/admin/backup', { token: tcToken });
    assert.equal(nonAdminBackup.status, 403);

    const adminBackup = await srv.request('GET', '/api/admin/backup', { token });
    assert.equal(adminBackup.status, 200);
    assert.equal(adminBackup.buffer.subarray(0, 15).toString('utf8'), 'SQLite format 3');

    // 9. Public pages & frontend module availability checks
    for (const urlPath of ['/forms/new-lead.html', '/forms/buyer.html', '/forms/seller.html', '/forms/investor.html', '/sign.html', '/crmModulesUi.js']) {
      const pageRes = await srv.request('GET', urlPath);
      assert.equal(pageRes.status, 200, `${urlPath} should return 200 OK`);
    }
  } finally {
    await srv.close();
  }
});

test('stateless hosting readiness: health metadata, DB-stored file_data retrieval without disk, and Vercel api/index.js handler export', async () => {
  const srv = setupTestApp();
  try {
    const health = await srv.request('GET', '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.databaseDriver, 'sqlite');

    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = adminLogin.json.token;

    const propRes = await srv.request('POST', '/api/properties', {
      token,
      body: { address: '500 Serverless Cloud Ave', city: 'Miami', state: 'FL' }
    });
    const propId = propRes.json.property.id;

    // Upload a file, verify DB blob serves it even if ephemeral disk files disappear
    const fd = new FormData();
    fd.append('title', 'Cloud Contract PDF');
    fd.append('category', 'Contracts & Agreements');
    fd.append('file', new Blob(['Cloud stored contract bytes'], { type: 'application/pdf' }), 'cloud-contract.pdf');
    const upRes = await srv.request('POST', `/api/properties/${propId}/documents`, { token, body: fd });
    assert.equal(upRes.status, 201);
    const docId = upRes.json.document.id;

    // Confirm /api/properties/:id does not leak raw binary file_data in JSON list
    const detail = (await srv.request('GET', `/api/properties/${propId}`, { token })).json;
    assert.equal(detail.documents[0].file_data, undefined);

    // Download serves straight from DB file_data
    const dlRes = await srv.request('GET', `/api/documents/${docId}/download`, { token });
    assert.equal(dlRes.status, 200);
    assert.equal(dlRes.text, 'Cloud stored contract bytes');

    // Verify Vercel serverless entry exports Express handler cleanly
    const vercelApp = require('../api/index');
    assert.equal(typeof vercelApp, 'function');
    if (vercelApp.closeDb) await vercelApp.closeDb();
  } finally {
    await srv.close();
  }
});

test('production auth security: team invitations, brute-force lockout + admin unlock, multi-device sessions, emailed reset & audit logs', async () => {
  const srv = setupTestApp();
  try {
    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026', rememberMe: true }
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = adminLogin.json.token;

    // 1. Admin invites a new Acquisitions specialist via secure invite token
    const invRes = await srv.request('POST', '/api/auth/invitations', {
      token: adminToken,
      body: { email: 'acq@proaction.test', name: 'Alex Acq', role: 'Acquisitions', title: 'Lead Buyer' }
    });
    assert.equal(invRes.status, 201);
    const inviteToken = invRes.json.invitation.invite_token;

    const invInfo = await srv.request('GET', `/api/auth/invite/${inviteToken}`);
    assert.equal(invInfo.status, 200);
    assert.equal(invInfo.json.role, 'Acquisitions');

    // Mismatched email rejected
    const badReg = await srv.request('POST', '/api/auth/register', {
      body: { name: 'Wrong Email', email: 'other@proaction.test', password: 'password123', inviteToken }
    });
    assert.equal(badReg.status, 400);

    // Valid invited registration receives invited role & marks invite accepted
    const goodReg = await srv.request('POST', '/api/auth/register', {
      body: { name: 'Alex Acq', email: 'acq@proaction.test', password: 'AcqPassword1!', inviteToken }
    });
    assert.equal(goodReg.status, 201);
    assert.equal(goodReg.json.user.role, 'Acquisitions');
    const acqUserId = goodReg.json.user.id;
    const acqToken1 = goodReg.json.token;

    // Second login creates second device session
    const acqLogin2 = await srv.request('POST', '/api/auth/login', {
      body: { email: 'acq@proaction.test', password: 'AcqPassword1!', passkey: 'PROACTION2026', rememberMe: false }
    });
    assert.equal(acqLogin2.status, 200);
    const acqToken2 = acqLogin2.json.token;

    // List active sessions & revoke other session cleanly
    const sessionsRes = await srv.request('GET', '/api/auth/sessions', { token: acqToken2 });
    assert.equal(sessionsRes.status, 200);
    assert.equal(sessionsRes.json.sessions.length, 2);
    const otherSess = sessionsRes.json.sessions.find((s) => !s.isCurrent);
    assert.ok(otherSess);

    const revokeRes = await srv.request('DELETE', `/api/auth/sessions/${otherSess.sessionKey}`, {
      token: acqToken2
    });
    assert.equal(revokeRes.status, 200);

    const checkRevoked = await srv.request('GET', '/api/auth/me', { token: acqToken1 });
    assert.equal(checkRevoked.status, 401);
    const checkCurrent = await srv.request('GET', '/api/auth/me', { token: acqToken2 });
    assert.equal(checkCurrent.status, 200);

    // 2. Brute-force lockout after 5 wrong password attempts
    for (let i = 0; i < 4; i += 1) {
      const failRes = await srv.request('POST', '/api/auth/login', {
        body: { email: 'acq@proaction.test', password: 'WrongPassword!', passkey: 'PROACTION2026' }
      });
      assert.equal(failRes.status, 401);
    }
    const lockRes = await srv.request('POST', '/api/auth/login', {
      body: { email: 'acq@proaction.test', password: 'WrongPassword!', passkey: 'PROACTION2026' }
    });
    assert.equal(lockRes.status, 429);

    // Correct password is blocked while locked
    const blockedGoodPw = await srv.request('POST', '/api/auth/login', {
      body: { email: 'acq@proaction.test', password: 'AcqPassword1!', passkey: 'PROACTION2026' }
    });
    assert.equal(blockedGoodPw.status, 429);

    // Admin unlocks account -> login succeeds immediately
    const unlockRes = await srv.request('PATCH', `/api/users/${acqUserId}`, {
      token: adminToken,
      body: { unlock: true }
    });
    assert.equal(unlockRes.status, 200);

    const unlockedLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'acq@proaction.test', password: 'AcqPassword1!', passkey: 'PROACTION2026' }
    });
    assert.equal(unlockedLogin.status, 200);

    // 3. Logout-all & Security Audit Log verification
    await srv.request('POST', '/api/auth/logout-all', { token: unlockedLogin.json.token, body: { keepCurrent: false } });
    const afterLogoutAll = await srv.request('GET', '/api/auth/me', { token: unlockedLogin.json.token });
    assert.equal(afterLogoutAll.status, 401);

    const auditLogs = (await srv.request('GET', '/api/auth/audit-logs', { token: adminToken })).json.logs;
    assert.ok(auditLogs.some((l) => l.event_type === 'invite_created'));
    assert.ok(auditLogs.some((l) => l.event_type === 'invite_accepted'));
    assert.ok(auditLogs.some((l) => l.event_type === 'account_locked'));
    assert.ok(auditLogs.some((l) => l.event_type === 'logout_all'));
  } finally {
    await srv.close();
  }
});

test('public forms directory hub, universal embed.js script, ?embed=1 support, and cross-origin CORS headers', async () => {
  const srv = setupTestApp();
  try {
    const hubRes = await srv.request('GET', '/forms/index.html');
    assert.equal(hubRes.status, 200);
    assert.ok(hubRes.text.includes('New Lead Registration Form'));
    assert.ok(hubRes.text.includes('Investor Information Form'));

    const embedJsRes = await srv.request('GET', '/forms/embed.js');
    assert.equal(embedJsRes.status, 200);
    assert.equal(embedJsRes.headers['access-control-allow-origin'], '*');
    assert.ok(embedJsRes.text.includes('data-proaction-form'));

    const helperRes = await srv.request('GET', '/forms/form-helper.js');
    assert.equal(helperRes.status, 200);
    assert.ok(helperRes.text.includes('proaction-form-resize'));

    // Cross-origin OPTIONS preflight & POST CORS check on public forms API
    const preflight = await srv.request('OPTIONS', '/api/forms/seller');
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers['access-control-allow-origin'], '*');
  } finally {
    await srv.close();
  }
});

test('mandatory signature on Seller Authorization form only (none on ordinary intake forms), assignment notifications & form UI polish', async () => {
  const srv = setupTestApp();
  try {
    const adminLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const adminToken = adminLogin.json.token;

    const tcRes = await srv.request('POST', '/api/users', {
      token: adminToken,
      body: { name: 'Notif TC', email: 'notiftc@proaction.test', password: 'password123', role: 'Transaction Coordinator' }
    });
    const tcUserId = tcRes.json.user.id;
    const tcLogin = await srv.request('POST', '/api/auth/login', {
      body: { email: 'notiftc@proaction.test', password: 'password123', passkey: 'PROACTION2026' }
    });
    const tcToken = tcLogin.json.token;

    // Unsigned Seller form must be rejected (mandatory Seller Authorization signature)
    const unsignedFd = new FormData();
    unsignedFd.append('fullName', 'Riley Unsigned');
    unsignedFd.append('email', 'riley.unsigned@example.com');
    unsignedFd.append('address', '321 Harbor View');
    const rejRes = await srv.request('POST', '/api/forms/seller', { body: unsignedFd });
    assert.equal(rejRes.status, 400);

    // Submit Seller Form WITH mandatory electronic signature
    const samplePngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mP8z8BQz0BAwMDAwMDIQCRgJEYR0QpwApgRTAqmCV0B0QpQ3gQA8wYICd2x5fUAAAAASUVORK5CYII=';
    const sellerFd = new FormData();
    sellerFd.append('fullName', 'Riley SignedSeller');
    sellerFd.append('email', 'riley.seller@example.com');
    sellerFd.append('address', '321 Harbor View');
    sellerFd.append('city', 'Tampa');
    sellerFd.append('state', 'FL');
    sellerFd.append('zip', '33602');
    sellerFd.append('signatureTitle', 'Seller Authorization & Information Release Agreement');
    sellerFd.append('signatureConsentAccepted', 'true');
    sellerFd.append('signatureDataUrl', samplePngDataUrl);

    const formRes = await srv.request('POST', '/api/forms/seller', { body: sellerFd });
    assert.equal(formRes.status, 201);
    assert.ok(formRes.json.signedDocumentId, 'Mandatory Seller signature must generate & attach signed PDF');

    const propDetail = (await srv.request('GET', `/api/properties/${formRes.json.propertyId}`, { token: adminToken })).json;
    const signedDoc = propDetail.documents.find((d) => d.id === formRes.json.signedDocumentId);
    assert.ok(signedDoc);
    assert.equal(signedDoc.status, 'Signed');

    // Add custom checklist item & reminder assigned to Notif TC -> triggers notifications
    const chkRes = await srv.request('POST', `/api/properties/${formRes.json.propertyId}/checklists`, {
      token: adminToken,
      body: { stageId: 1, title: 'Call Servicer for Hardship Packet', assignedToId: tcUserId, dueDate: '2026-12-20' }
    });
    assert.equal(chkRes.status, 201);

    const remRes = await srv.request('POST', `/api/properties/${formRes.json.propertyId}/reminders`, {
      token: adminToken,
      body: { title: 'Follow up with Lender Rep', dueAt: new Date(Date.now() + 86400000).toISOString(), assignedToId: tcUserId }
    });
    assert.equal(remRes.status, 201);

    const tcNotifs = (await srv.request('GET', '/api/notifications', { token: tcToken })).json.notifications;
    assert.ok(tcNotifs.some((n) => n.title.includes('New Task Assigned')));
    assert.ok(tcNotifs.some((n) => n.title.includes('Reminder Assigned')));

    // Verify upgraded form CSS & signature placement: mandatory on seller.html ONLY, none on ordinary intake forms
    const cssRes = await srv.request('GET', '/styles.css');
    assert.ok(cssRes.text.includes('.choice-pill'));
    assert.ok(cssRes.text.includes('.form-sig-pad-wrap'));

    const sellerPage = await srv.request('GET', '/forms/seller.html');
    assert.equal(sellerPage.status, 200);
    assert.ok(sellerPage.text.includes('data-required-signature="true"'));
    assert.ok(sellerPage.text.includes('choice-pill'));

    for (const fPath of ['/forms/new-lead.html', '/forms/buyer.html', '/forms/investor.html']) {
      const fRes = await srv.request('GET', fPath);
      assert.equal(fRes.status, 200);
      assert.ok(!fRes.text.includes('data-optional-signature'));
      assert.ok(!fRes.text.includes('data-required-signature'));
      assert.ok(fRes.text.includes('choice-pill'));
    }
  } finally {
    await srv.close();
  }
});

test('single-confirmation deletes across stage, reminder, pipeline, property, and contact (no delete passkey)', async () => {
  const srv = setupTestApp();
  try {
    const login = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = login.json.token;

    const contactRes = await srv.request('POST', '/api/contacts', {
      token,
      body: { fullName: 'Delete Test Contact', email: 'deltest@example.com', category: 'Seller' }
    });
    const contactId = contactRes.json.contact.id;

    const propRes = await srv.request('POST', '/api/properties', {
      token,
      body: { address: '123 Delete Guard Way', sellerName: 'Delete Owner' }
    });
    const propId = propRes.json.property.id;

    const remRes = await srv.request('POST', `/api/properties/${propId}/reminders`, {
      token,
      body: { title: 'Test Reminder', dueAt: new Date(Date.now() + 3600000).toISOString() }
    });
    const remId = remRes.json.reminder.id;

    const pipRes = await srv.request('POST', '/api/pipelines', {
      token,
      body: {
        name: 'Temp Guard Pipeline',
        stages: [{ name: 'Step A' }, { name: 'Step B' }]
      }
    });
    assert.equal(pipRes.status, 201);
    const pipId = pipRes.json.pipeline.id;
    const stageAId = pipRes.json.pipeline.stages[0].id;

    // Single confirmation deletes work cleanly across stage, reminder, pipeline, property, and contact
    assert.equal((await srv.request('DELETE', `/api/stages/${stageAId}`, { token })).status, 200);
    assert.equal((await srv.request('DELETE', `/api/reminders/${remId}`, { token })).status, 200);
    assert.equal((await srv.request('DELETE', `/api/pipelines/${pipId}`, { token })).status, 200);
    assert.equal((await srv.request('DELETE', `/api/properties/${propId}`, { token })).status, 200);
    assert.equal((await srv.request('DELETE', `/api/contacts/${contactId}`, { token })).status, 200);
  } finally {
    await srv.close();
  }
});

test('contact & document upload collection pages and bulk CSV lead import', async () => {
  const srv = setupTestApp();
  try {
    // 1. Verify collection pages serve cleanly
    for (const p of ['/forms/contact.html', '/forms/documents.html']) {
      const pageRes = await srv.request('GET', p);
      assert.equal(pageRes.status, 200, `Expected ${p} to return 200`);
    }
    const embedRes = await srv.request('GET', '/forms/embed.js');
    assert.ok(embedRes.text.includes("contact: '/forms/contact.html'"));
    assert.ok(embedRes.text.includes("documents: '/forms/documents.html'"));

    // 2. Contact Us public form works without street address
    const contactFd = new FormData();
    contactFd.append('fullName', 'Pat Homeowner');
    contactFd.append('email', 'pat.homeowner@example.com');
    contactFd.append('contactCategory', 'Seller');
    contactFd.append('message', 'Need short sale consultation');
    const cFormRes = await srv.request('POST', '/api/forms/contact', { body: contactFd });
    assert.equal(cFormRes.status, 201);
    assert.ok(cFormRes.json.contact.id);

    // 3. Authenticate as Admin & test CSV Lead Import
    const login = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = login.json.token;

    const tplRes = await srv.request('GET', '/api/leads/import-template.csv', { token });
    assert.equal(tplRes.status, 200);
    assert.ok(tplRes.text.includes('fullName,email,phone,address'));

    const csvPayload = [
      'fullName,email,phone,address,city,state,zip,estimatedValue,mortgageBalance,lenderName,foreclosureDate,referralSource,category,notes',
      '"Elena Gomez","elena.csv@example.com","(813) 555-7701","901 Magnolia Blvd","Tampa","FL","33606","$380,000","$415,000","Shellpoint","2026-12-30","Direct Mail","Seller","Needs fast package"',
      '"Marcus Investor","marcus.csv@example.com","(407) 555-8802","","","","","$500,000","","Liquid Cash","","Buyers List","Investor","Cash buyer Central FL"',
      '"","","","","Tampa","","","","","","","","","Missing name, address, email, and phone"'
    ].join('\n');

    const csvFd = new FormData();
    csvFd.append('file', new Blob([csvPayload], { type: 'text/csv' }), 'leads.csv');
    csvFd.append('defaultCategory', 'Seller');

    const importRes = await srv.request('POST', '/api/leads/import-csv', { token, body: csvFd });
    assert.equal(importRes.status, 201);
    assert.equal(importRes.json.totalRows, 3);
    assert.equal(importRes.json.importedCount, 2);
    assert.equal(importRes.json.propertiesCreated, 1);
    assert.equal(importRes.json.contactsCreated, 2);
    assert.equal(importRes.json.skippedCount, 1);

    // Verify imported property has initialized checklists and notifications
    const propsRes = await srv.request('GET', '/api/properties', { token });
    const importedProp = propsRes.json.properties.find((p) => p.address === '901 Magnolia Blvd');
    assert.ok(importedProp);
    assert.equal(importedProp.estimated_value, 380000);
    assert.equal(importedProp.mortgage_balance, 415000);

    // 4. Document Upload Portal rejects missing files, and attaches files to matching property by address
    const noFilesFd = new FormData();
    noFilesFd.append('fullName', 'Elena Gomez');
    noFilesFd.append('email', 'elena.csv@example.com');
    assert.equal((await srv.request('POST', '/api/forms/documents', { body: noFilesFd })).status, 400);

    const docFd = new FormData();
    docFd.append('fullName', 'Elena Gomez');
    docFd.append('email', 'elena.csv@example.com');
    docFd.append('address', '901 Magnolia Blvd');
    docFd.append('documentCategory', 'Authorization & Hardship');
    docFd.append('files', new Blob(['Hardship letter content'], { type: 'application/pdf' }), 'hardship-letter.pdf');

    const docUploadRes = await srv.request('POST', '/api/forms/documents', { body: docFd });
    assert.equal(docUploadRes.status, 201);
    assert.equal(docUploadRes.json.propertyId, importedProp.id);
    assert.equal(docUploadRes.json.attachments.length, 1);

    const notifsRes = await srv.request('GET', '/api/notifications', { token });
    assert.ok(notifsRes.json.notifications.some((n) => n.event_type === 'csv_imported'));
  } finally {
    await srv.close();
  }
});

test('custom Logo & Favicon upload, PDF low-opacity watermark embedding, and executive Document Report styling', async () => {
  const srv = setupTestApp();
  try {
    // 1. Default SVG logo & favicon serve cleanly before upload
    const defMeta = await srv.request('GET', '/api/branding');
    assert.equal(defMeta.status, 200);
    assert.equal(defMeta.json.hasLogo, false);
    assert.ok(String(defMeta.headers['cache-control'] || '').includes('no-store'));
    assert.equal((await srv.request('GET', '/api/branding/logo')).status, 200);
    assert.equal((await srv.request('GET', '/api/branding/favicon')).status, 200);

    // 2. Admin uploads custom PNG Logo & Favicon
    const login = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = login.json.token;

    const samplePngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAALElEQVR42mP8z8BQz0BAwMDAwMDIQCRgJEYR0QpwApgRTAqmCV0B0QpQ3gQA8wYICd2x5fUAAAAASUVORK5CYII=',
      'base64'
    );
    const brandFd = new FormData();
    brandFd.append('brandName', 'ProAction Custom Brand');
    brandFd.append('brandSub', 'Foreclosure Relief CRM');
    brandFd.append('logo', new Blob([samplePngBytes], { type: 'image/png' }), 'logo.png');
    brandFd.append('favicon', new Blob([samplePngBytes], { type: 'image/png' }), 'favicon.png');

    const upBrand = await srv.request('POST', '/api/branding', { token, body: brandFd });
    assert.equal(upBrand.status, 200);
    assert.equal(upBrand.json.hasLogo, true);
    assert.equal(upBrand.json.hasFavicon, true);
    assert.equal(upBrand.json.brandName, 'ProAction Custom Brand');

    const servedLogo = await srv.request('GET', '/api/branding/logo');
    assert.equal(servedLogo.status, 200);
    assert.equal(servedLogo.headers['content-type'], 'image/png');
    assert.ok(String(servedLogo.headers['cache-control'] || '').includes('no-store'));

    // 3. Submit signed Seller form -> generates PDF with custom PNG logo watermark & aligned Certificate
    const sellerFd = new FormData();
    sellerFd.append('fullName', 'Watermark Test Seller');
    sellerFd.append('email', 'wm.seller@example.com');
    sellerFd.append('address', '777 Watermark Pkwy');
    sellerFd.append('city', 'Miami');
    sellerFd.append('state', 'FL');
    sellerFd.append('zip', '33101');
    sellerFd.append('signatureConsentAccepted', 'true');
    sellerFd.append('signatureDataUrl', `data:image/png;base64,${samplePngBytes.toString('base64')}`);

    const sellerRes = await srv.request('POST', '/api/forms/seller', { body: sellerFd });
    assert.equal(sellerRes.status, 201);
    assert.ok(sellerRes.json.signedDocumentId);

    const pdfRes = await srv.request('GET', `/api/documents/${sellerRes.json.signedDocumentId}/download`, { token });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers['content-type'], 'application/pdf');
    assert.ok(pdfRes.text.startsWith('%PDF-'));

    const sigList = await srv.request('GET', `/api/signatures?propertyId=${encodeURIComponent(sellerRes.json.propertyId)}`, { token });
    assert.equal(sigList.status, 200);
    assert.ok(sigList.json.signatureRequests[0].agreement_body.includes('1. HOMEOWNER & SUBJECT PROPERTY DETAILS'));
    assert.ok(sigList.json.signatureRequests[0].agreement_body.includes('Authorization to Communicate'));

    // 4. Verify favicon link in HTML pages and Document Report watermark styling in CSS/UI
    for (const p of ['/', '/lead-form.html', '/sign.html', '/forms/seller.html']) {
      const htmlRes = await srv.request('GET', p);
      assert.ok(htmlRes.text.includes('/api/branding/favicon'), `Favicon missing on ${p}`);
    }
    const cssRes = await srv.request('GET', '/styles.css');
    assert.ok(cssRes.text.includes('.doc-report-watermark'));
    assert.ok(cssRes.text.includes('opacity: 0.08'));

    // 5. Replace logo with SVG and test removeLogo=true
    const svgLogo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
    const replaceFd = new FormData();
    replaceFd.append('logo', new Blob([svgLogo], { type: 'application/octet-stream' }), 'new-logo.svg');
    const replaced = await srv.request('POST', '/api/branding', { token, body: replaceFd });
    assert.equal(replaced.status, 200);
    assert.equal(replaced.json.hasLogo, true);
    assert.notEqual(replaced.json.updatedAt, upBrand.json.updatedAt);

    const servedSvg = await srv.request('GET', '/api/branding/logo');
    assert.equal(servedSvg.status, 200);
    assert.equal(servedSvg.headers['content-type'], 'image/svg+xml');
    assert.ok(servedSvg.text.includes('<circle'));

    const remFd = new FormData();
    remFd.append('removeLogo', 'true');
    const removed = await srv.request('POST', '/api/branding', { token, body: remFd });
    assert.equal(removed.status, 200);
    assert.equal(removed.json.hasLogo, false);

    // 6. Upload separate Footer image & contact details, verify GET /api/branding/footer and removeFooter
    const footerFd = new FormData();
    footerFd.append('footer', new Blob([samplePngBytes], { type: 'image/png' }), 'footer.png');
    footerFd.append('brandPhone', '+1 (555) 777-8899');
    footerFd.append('brandEmail', 'closing@proactionproperties.com');
    footerFd.append('brandAddress', '500 Brickell Ave, Miami, FL');
    const upFooter = await srv.request('POST', '/api/branding', { token, body: footerFd });
    assert.equal(upFooter.status, 200);
    assert.equal(upFooter.json.hasFooter, true);
    assert.equal(upFooter.json.brandPhone, '+1 (555) 777-8899');
    assert.ok(upFooter.json.footerUrl.startsWith('/api/branding/footer?v='));

    const servedFooter = await srv.request('GET', '/api/branding/footer');
    assert.equal(servedFooter.status, 200);
    assert.equal(servedFooter.headers['content-type'], 'image/png');
    assert.ok(String(servedFooter.headers['cache-control'] || '').includes('no-store'));

    const remFooterFd = new FormData();
    remFooterFd.append('removeFooter', 'true');
    const remFooter = await srv.request('POST', '/api/branding', { token, body: remFooterFd });
    assert.equal(remFooter.status, 200);
    assert.equal(remFooter.json.hasFooter, false);
    assert.equal((await srv.request('GET', '/api/branding/footer')).status, 404);
  } finally {
    await srv.close();
  }
});

test('file uploads use memoryStorage + DB primary storage across 15-file form uploads, properties, contacts, versions & signatures', async () => {
  const srv = setupTestApp();
  try {
    // 1. Public Documents form accepts 8 files (> old 6-file limit)
    const docsFd = new FormData();
    docsFd.append('fullName', 'Multi Upload Client');
    docsFd.append('email', 'multiupload@example.com');
    docsFd.append('documentCategory', 'Short Sale Package');
    for (let i = 1; i <= 8; i += 1) {
      docsFd.append('files', new Blob([Buffer.from(`doc-content-${i}`)], { type: 'application/pdf' }), `statement-${i}.pdf`);
    }
    const formRes = await srv.request('POST', '/api/forms/documents', { body: docsFd });
    assert.equal(formRes.status, 201);
    assert.equal(formRes.json.attachments.length, 8);

    // 2. Authenticated property, contact, version, and signature PDF uploads all persist to DB and download cleanly
    const login = await srv.request('POST', '/api/auth/login', {
      body: { email: 'amtaylor80@gmail.com', password: 'Amtaylor80@', passkey: 'PROACTION2026' }
    });
    const token = login.json.token;

    const propRes = await srv.request('POST', '/api/properties', {
      token,
      body: { address: '888 Memory Storage Way', sellerName: 'Multi Upload Client' }
    });
    assert.equal(propRes.status, 201);
    const propId = propRes.json.property.id;

    const propDocFd = new FormData();
    propDocFd.append('file', new Blob([Buffer.from('hello-prop-doc')], { type: 'text/plain' }), 'notes (final).txt');
    propDocFd.append('title', 'Inspection Notes');
    const propDoc = await srv.request('POST', `/api/properties/${propId}/documents`, { token, body: propDocFd });
    assert.equal(propDoc.status, 201);
    const dlPropDoc = await srv.request('GET', propDoc.json.document.downloadUrl, { token });
    assert.equal(dlPropDoc.status, 200);
    assert.equal(dlPropDoc.text, 'hello-prop-doc');

    const contactDocFd = new FormData();
    contactDocFd.append('file', new Blob([Buffer.from('hello-contact-doc')], { type: 'application/pdf' }), 'id-card.pdf');
    const contactDoc = await srv.request('POST', `/api/contacts/${formRes.json.contactId}/documents`, { token, body: contactDocFd });
    assert.equal(contactDoc.status, 201);

    const verFd = new FormData();
    verFd.append('file', new Blob([Buffer.from('hello-contact-doc-v2')], { type: 'application/pdf' }), 'id-card-v2.pdf');
    const verDoc = await srv.request('POST', `/api/documents/${contactDoc.json.document.id}/versions`, { token, body: verFd });
    assert.equal(verDoc.status, 201);
    assert.equal(verDoc.json.document.version_number, 2);

    const dlVer = await srv.request('GET', verDoc.json.document.downloadUrl, { token });
    assert.equal(dlVer.status, 200);
    assert.equal(dlVer.text, 'hello-contact-doc-v2');
  } finally {
    await srv.close();
  }
});

test('access-key-only login option authenticates cleanly with valid passkey and rejects invalid keys', async () => {
  const srv = setupTestApp();
  try {
    const htmlRes = await srv.request('GET', '/');
    assert.equal(htmlRes.status, 200);
    assert.ok(htmlRes.text.includes('tabPasskeyBtn'));
    assert.ok(htmlRes.text.includes('passkeyLoginForm'));

    const blankRes = await srv.request('POST', '/api/auth/login-passkey', { body: { passkey: '' } });
    assert.equal(blankRes.status, 400);

    const wrongRes = await srv.request('POST', '/api/auth/login-passkey', { body: { passkey: 'WRONG-KEY' } });
    assert.equal(wrongRes.status, 401);

    const okRes = await srv.request('POST', '/api/auth/login-passkey', { body: { passkey: 'PROACTION2026', rememberMe: true } });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.json.user.role, 'Admin');
    assert.ok(okRes.json.token);

    const dash = await srv.request('GET', '/api/dashboard', { token: okRes.json.token });
    assert.equal(dash.status, 200);
  } finally {
    await srv.close();
  }
});
