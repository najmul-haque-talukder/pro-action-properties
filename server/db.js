const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { PIPELINE_STAGES } = require('./seedData');

function addDaysIso(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(String(password), salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function convertPlaceholders(sql) {
  let idx = 0;
  let out = '';
  let inSingle = false;
  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    if (ch === "'") {
      out += ch;
      if (inSingle && sql[i + 1] === "'") {
        out += "'";
        i += 1;
      } else {
        inSingle = !inSingle;
      }
      continue;
    }
    if (ch === '?' && !inSingle) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function resolvePostgresUrl(options = {}) {
  if (options.useLocalSqlite) return '';
  return (
    options.databaseUrl ||
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_PRISMA_URL ||
    process.env.NEON_DATABASE_URL ||
    process.env.SUPABASE_DB_URL ||
    ''
  ).trim();
}

function resolveMongoUri(options = {}) {
  if (options.useLocalSqlite || resolvePostgresUrl(options)) return '';
  return (options.mongoUri || process.env.MONGODB_URI || process.env.MONGO_URL || '').trim();
}

function buildSchemaSql(driver) {
  const autoId = driver === 'postgres' ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  const blobType = driver === 'postgres' ? 'BYTEA' : 'BLOB';

  return `
    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      avatar_color TEXT NOT NULL DEFAULT '#5b3df5',
      is_active INTEGER NOT NULL DEFAULT 1,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      last_login_at TEXT,
      ghl_user_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      remember_me INTEGER NOT NULL DEFAULT 1,
      last_active_at TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS team_invitations (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL,
      title TEXT NOT NULL DEFAULT '',
      invite_token TEXT NOT NULL UNIQUE,
      invited_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      invited_by_name TEXT NOT NULL DEFAULT '',
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_audit_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      email TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL,
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES team_members(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pipelines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 1,
      ghl_pipeline_id TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pipeline_stages (
      id ${autoId},
      pipeline_id TEXT NOT NULL DEFAULT 'pip-short-sale' REFERENCES pipelines(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      ghl_stage_id TEXT
    );

    CREATE TABLE IF NOT EXISTS stage_template_items (
      id TEXT PRIMARY KEY,
      stage_id INTEGER NOT NULL REFERENCES pipeline_stages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      default_assignee_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      default_due_offset_days INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contacts (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL DEFAULT 'General Lead',
      full_name TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      company_entity TEXT NOT NULL DEFAULT '',
      mailing_address TEXT NOT NULL DEFAULT '',
      lead_source TEXT NOT NULL DEFAULT 'Manual Entry',
      assigned_to_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'active',
      custom_fields_json TEXT NOT NULL DEFAULT '{}',
      notes TEXT NOT NULL DEFAULT '',
      created_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS properties (
      id TEXT PRIMARY KEY,
      address TEXT NOT NULL,
      city TEXT NOT NULL DEFAULT '',
      state TEXT NOT NULL DEFAULT '',
      zip TEXT NOT NULL DEFAULT '',
      parcel_id TEXT NOT NULL DEFAULT '',
      estimated_value REAL,
      estimated_repairs REAL,
      mortgage_balance REAL,
      lender_name TEXT NOT NULL DEFAULT '',
      lender_rep_name TEXT NOT NULL DEFAULT '',
      lender_rep_contact TEXT NOT NULL DEFAULT '',
      loan_number TEXT NOT NULL DEFAULT '',
      seller_name TEXT NOT NULL DEFAULT '',
      seller_phone TEXT NOT NULL DEFAULT '',
      seller_email TEXT NOT NULL DEFAULT '',
      referral_source TEXT NOT NULL DEFAULT 'Manual Entry',
      lead_origin TEXT NOT NULL DEFAULT 'manual',
      assigned_member_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      primary_contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
      pipeline_id TEXT NOT NULL DEFAULT 'pip-short-sale' REFERENCES pipelines(id),
      current_stage_id INTEGER NOT NULL REFERENCES pipeline_stages(id),
      foreclosure_date TEXT,
      foreclosure_notes TEXT NOT NULL DEFAULT '',
      approval_expiration_date TEXT,
      expected_closing_date TEXT,
      mls_number TEXT NOT NULL DEFAULT '',
      title_company TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      ghl_opportunity_id TEXT,
      ghl_contact_id TEXT,
      ghl_location_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS opportunity_contacts (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
      relationship_role TEXT NOT NULL DEFAULT 'Seller',
      is_primary INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(property_id, contact_id, relationship_role)
    );

    CREATE TABLE IF NOT EXISTS property_checklist_items (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      stage_id INTEGER NOT NULL REFERENCES pipeline_stages(id) ON DELETE CASCADE,
      template_item_id TEXT,
      title TEXT NOT NULL,
      is_custom INTEGER NOT NULL DEFAULT 0,
      is_completed INTEGER NOT NULL DEFAULT 0,
      completed_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      completed_by_name TEXT,
      completed_at TEXT,
      assigned_to_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      due_date TEXT,
      notes TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS property_documents (
      id TEXT PRIMARY KEY,
      property_id TEXT REFERENCES properties(id) ON DELETE CASCADE,
      contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
      stage_id INTEGER REFERENCES pipeline_stages(id) ON DELETE SET NULL,
      document_group_id TEXT,
      version_number INTEGER NOT NULL DEFAULT 1,
      is_latest INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Approved',
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      access_level TEXT NOT NULL DEFAULT 'all',
      uploaded_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      uploaded_by_name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      file_data ${blobType},
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS property_activities (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      activity_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL DEFAULT '',
      stage_id INTEGER REFERENCES pipeline_stages(id) ON DELETE SET NULL,
      author_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      author_name TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS form_submissions (
      id TEXT PRIMARY KEY,
      form_type TEXT NOT NULL,
      contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
      property_id TEXT REFERENCES properties(id) ON DELETE SET NULL,
      submitter_name TEXT NOT NULL DEFAULT '',
      submitter_email TEXT NOT NULL DEFAULT '',
      submitter_phone TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL,
      attachments_json TEXT NOT NULL DEFAULT '[]',
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entity_audit_logs (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      field_name TEXT,
      old_value TEXT,
      new_value TEXT,
      summary TEXT NOT NULL,
      actor_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      metadata_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signature_requests (
      id TEXT PRIMARY KEY,
      signing_token TEXT NOT NULL UNIQUE,
      agreement_type TEXT NOT NULL,
      title TEXT NOT NULL,
      contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
      property_id TEXT REFERENCES properties(id) ON DELETE SET NULL,
      source_document_id TEXT REFERENCES property_documents(id) ON DELETE SET NULL,
      signed_document_id TEXT REFERENCES property_documents(id) ON DELETE SET NULL,
      signer_name TEXT NOT NULL,
      signer_email TEXT NOT NULL,
      agreement_body TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      document_sha256 TEXT NOT NULL DEFAULT '',
      signed_sha256 TEXT NOT NULL DEFAULT '',
      signature_image_path TEXT NOT NULL DEFAULT '',
      signature_png ${blobType},
      consent_accepted INTEGER NOT NULL DEFAULT 0,
      consent_text TEXT NOT NULL DEFAULT '',
      signer_ip TEXT NOT NULL DEFAULT '',
      signer_user_agent TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      viewed_at TEXT,
      signed_at TEXT,
      created_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      created_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signature_audit_logs (
      id TEXT PRIMARY KEY,
      signature_request_id TEXT NOT NULL REFERENCES signature_requests(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_email TEXT NOT NULL DEFAULT '',
      ip_address TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_user_id TEXT REFERENCES team_members(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      entity_type TEXT,
      entity_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS email_outbox (
      id TEXT PRIMARY KEY,
      recipient_email TEXT NOT NULL,
      subject TEXT NOT NULL,
      body_text TEXT NOT NULL,
      status TEXT NOT NULL,
      error_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS follow_up_reminders (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      stage_id INTEGER REFERENCES pipeline_stages(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      reminder_type TEXT NOT NULL DEFAULT 'Lender Follow-Up',
      due_at TEXT NOT NULL,
      remind_before_minutes INTEGER NOT NULL DEFAULT 60,
      assigned_to_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      completed_at TEXT,
      completed_by_name TEXT,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS foreclosure_postponements (
      id TEXT PRIMARY KEY,
      property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
      previous_date TEXT,
      new_date TEXT NOT NULL,
      verified_by TEXT NOT NULL,
      verification_source TEXT NOT NULL,
      confirmation_number TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      recorded_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
      recorded_by_name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ghl_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 0,
      location_id TEXT NOT NULL DEFAULT '',
      pipeline_id TEXT NOT NULL DEFAULT '',
      api_base_url TEXT NOT NULL DEFAULT 'https://services.leadconnectorhq.com',
      api_token TEXT NOT NULL DEFAULT '',
      webhook_secret TEXT NOT NULL DEFAULT '',
      auto_sync_stages INTEGER NOT NULL DEFAULT 1,
      auto_sync_notes INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ghl_sync_logs (
      id TEXT PRIMARY KEY,
      direction TEXT NOT NULL,
      event_type TEXT NOT NULL,
      property_id TEXT,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      response_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `;
}

function createSqliteAdapter(dbPath) {
  const { DatabaseSync } = require('node:sqlite');
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const rawDb = new DatabaseSync(dbPath);
  rawDb.exec('PRAGMA foreign_keys = ON;');
  rawDb.exec('PRAGMA journal_mode = WAL;');

  return {
    driver: 'sqlite',
    rawDb,
    isEphemeral: Boolean(process.env.VERCEL),
    async exec(sql) {
      rawDb.exec(sql);
    },
    async get(sql, params = []) {
      return rawDb.prepare(sql).get(...params);
    },
    async all(sql, params = []) {
      return rawDb.prepare(sql).all(...params);
    },
    async run(sql, params = []) {
      const info = rawDb.prepare(sql).run(...params);
      return {
        changes: Number(info.changes ?? 0),
        lastInsertRowid: info.lastInsertRowid != null ? Number(info.lastInsertRowid) : null
      };
    },
    async close() {
      rawDb.close();
    }
  };
}

function normalizeSqlJsParams(params = []) {
  return params.map((p) => {
    if (p === undefined) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (Buffer.isBuffer(p)) return new Uint8Array(p);
    return p;
  });
}

async function openPortableSqlite(initialBuffer, cacheDbPath) {
  try {
    const { DatabaseSync } = require('node:sqlite');
    const dir = path.dirname(cacheDbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (initialBuffer && initialBuffer.length > 0) {
      fs.writeFileSync(cacheDbPath, initialBuffer);
    }
    const rawDb = new DatabaseSync(cacheDbPath);
    rawDb.exec('PRAGMA foreign_keys = ON;');
    rawDb.exec('PRAGMA journal_mode = DELETE;');
    return {
      exec(sql) {
        rawDb.exec(sql);
      },
      get(sql, params = []) {
        return rawDb.prepare(sql).get(...params);
      },
      all(sql, params = []) {
        return rawDb.prepare(sql).all(...params);
      },
      run(sql, params = []) {
        const info = rawDb.prepare(sql).run(...params);
        return {
          changes: Number(info.changes ?? 0),
          lastInsertRowid: info.lastInsertRowid != null ? Number(info.lastInsertRowid) : null
        };
      },
      exportBuffer() {
        return fs.existsSync(cacheDbPath) ? fs.readFileSync(cacheDbPath) : null;
      },
      close() {
        rawDb.close();
      }
    };
  } catch {
    const initSqlJs = require('sql.js');
    const wasmDir = path.join(process.cwd(), 'node_modules', 'sql.js', 'dist');
    const SQL = await initSqlJs({
      locateFile: (file) => path.join(wasmDir, file)
    });
    const sqlDb = initialBuffer && initialBuffer.length > 0
      ? new SQL.Database(new Uint8Array(initialBuffer))
      : new SQL.Database();
    sqlDb.exec('PRAGMA foreign_keys = ON;');
    return {
      exec(sql) {
        sqlDb.exec(sql);
      },
      get(sql, params = []) {
        const stmt = sqlDb.prepare(sql);
        try {
          const norm = normalizeSqlJsParams(params);
          if (norm.length) stmt.bind(norm);
          return stmt.step() ? stmt.getAsObject() : undefined;
        } finally {
          stmt.free();
        }
      },
      all(sql, params = []) {
        const stmt = sqlDb.prepare(sql);
        const rows = [];
        try {
          const norm = normalizeSqlJsParams(params);
          if (norm.length) stmt.bind(norm);
          while (stmt.step()) rows.push(stmt.getAsObject());
          return rows;
        } finally {
          stmt.free();
        }
      },
      run(sql, params = []) {
        sqlDb.run(sql, normalizeSqlJsParams(params));
        const res = sqlDb.exec('SELECT changes() AS c, last_insert_rowid() AS id');
        const row = res[0]?.values?.[0] || [0, null];
        return {
          changes: Number(row[0] ?? 0),
          lastInsertRowid: row[1] != null ? Number(row[1]) : null
        };
      },
      exportBuffer() {
        return Buffer.from(sqlDb.export());
      },
      close() {
        sqlDb.close();
      }
    };
  }
}

function createMongoAdapter(connectionString, cacheDbPath) {
  const { MongoClient, Binary } = require('mongodb');

  let client = null;
  let mongoDb = null;
  let rawDb = null;
  let syncQueue = Promise.resolve();
  let syncInFlight = null;
  let initialized = false;
  let localSyncId = '';
  let dirty = false;
  let flushTimer = null;
  let lastStaleCheckMs = 0;

  async function syncSnapshotToMongo() {
    if (!mongoDb || !rawDb || !dirty) return;
    dirty = false;
    syncQueue = syncQueue.then(async () => {
      if (!mongoDb || !rawDb) return;
      const buf = rawDb.exportBuffer();
      if (!buf || buf.length === 0) return;
      const nextSyncId = crypto.randomUUID();
      await mongoDb.collection('crm_snapshots').replaceOne(
        { _id: 'proaction_main' },
        { _id: 'proaction_main', syncId: nextSyncId, data: new Binary(buf), sizeBytes: buf.length, updatedAt: new Date().toISOString() },
        { upsert: true }
      );
      localSyncId = nextSyncId;
    }).catch((err) => {
      dirty = true;
      console.error('[MongoDB Snapshot Sync Error]', err.message);
    });
    return syncQueue;
  }

  function markDirty() {
    dirty = true;
    if (!process.env.VERCEL && !flushTimer) {
      flushTimer = setTimeout(() => {
        flushTimer = null;
        syncSnapshotToMongo();
      }, 150);
      if (typeof flushTimer.unref === 'function') flushTimer.unref();
    }
  }

  return {
    driver: 'mongodb',
    isEphemeral: false,
    async init() {
      if (initialized) return;
      client = new MongoClient(connectionString, { serverSelectionTimeoutMS: 10000 });
      await client.connect();
      const parsedDbName = (() => {
        try {
          const u = new URL(connectionString);
          return (u.pathname || '').replace(/^\//, '').trim() || 'proaction_crm';
        } catch {
          return 'proaction_crm';
        }
      })();
      mongoDb = client.db(parsedDbName);

      const snap = await mongoDb.collection('crm_snapshots').findOne({ _id: 'proaction_main' });
      let initialBuf = null;
      if (snap && snap.data) {
        initialBuf = snap.data.buffer ? Buffer.from(snap.data.buffer) : Buffer.from(snap.data);
        localSyncId = String(snap.syncId || '');
      }

      rawDb = await openPortableSqlite(initialBuf, cacheDbPath);
      initialized = true;
    },
    async flush() {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (dirty) {
        await syncSnapshotToMongo();
      } else {
        await syncQueue.catch(() => {});
      }
    },
    async syncIfStale() {
      if (!initialized || !mongoDb || dirty) return;
      if (Date.now() - lastStaleCheckMs < 350) return;
      if (syncInFlight) return syncInFlight;
      syncInFlight = (async () => {
        lastStaleCheckMs = Date.now();
        await syncQueue.catch(() => {});
        const meta = await mongoDb.collection('crm_snapshots').findOne({ _id: 'proaction_main' }, { projection: { syncId: 1 } });
        const remoteSyncId = String(meta?.syncId || '');
        if (remoteSyncId && remoteSyncId !== localSyncId) {
          const snap = await mongoDb.collection('crm_snapshots').findOne({ _id: 'proaction_main' });
          if (snap && snap.data) {
            const buf = snap.data.buffer ? Buffer.from(snap.data.buffer) : Buffer.from(snap.data);
            const oldDb = rawDb;
            if (oldDb) {
              try { oldDb.close(); } catch {}
            }
            rawDb = await openPortableSqlite(buf, cacheDbPath);
            localSyncId = String(snap.syncId || remoteSyncId);
          }
        }
      })().finally(() => {
        syncInFlight = null;
      });
      return syncInFlight;
    },
    async exec(sql) {
      if (syncInFlight) await syncInFlight;
      rawDb.exec(sql);
      if (/^\s*(CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|BEGIN|COMMIT)/i.test(sql)) {
        markDirty();
      }
    },
    async get(sql, params = []) {
      if (syncInFlight) await syncInFlight;
      return rawDb.get(sql, params);
    },
    async all(sql, params = []) {
      if (syncInFlight) await syncInFlight;
      return rawDb.all(sql, params);
    },
    async run(sql, params = []) {
      if (syncInFlight) await syncInFlight;
      const info = rawDb.run(sql, params);
      markDirty();
      return info;
    },
    async close() {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (dirty) {
        await syncSnapshotToMongo();
      }
      await syncQueue.catch(() => { });
      if (rawDb) {
        try { rawDb.close(); } catch { }
        rawDb = null;
      }
      if (client) {
        try { await client.close(); } catch { }
        client = null;
      }
      initialized = false;
    }
  };
}

function createPostgresAdapter(connectionString) {
  const { Pool, types } = require('pg');
  // Parse PostgreSQL COUNT(*) / BIGINT (OID 20) as JS Number for SQLite parity
  types.setTypeParser(20, (val) => (val === null ? null : parseInt(val, 10)));

  const isLocal = /localhost|127\.0\.0\.1/.test(connectionString) || /sslmode=disable/i.test(connectionString);
  const pool = new Pool({
    connectionString,
    ssl: isLocal ? false : { rejectUnauthorized: false },
    max: Number(process.env.PG_POOL_MAX || 10)
  });

  return {
    driver: 'postgres',
    pool,
    isEphemeral: false,
    async exec(sql) {
      await pool.query(sql);
    },
    async get(sql, params = []) {
      const { rows } = await pool.query(convertPlaceholders(sql), params);
      return rows[0];
    },
    async all(sql, params = []) {
      const { rows } = await pool.query(convertPlaceholders(sql), params);
      return rows;
    },
    async run(sql, params = []) {
      let pgSql = convertPlaceholders(sql).trim();
      const insertsStage = /^\s*INSERT\s+INTO\s+pipeline_stages\b/i.test(pgSql) && !/\bRETURNING\b/i.test(pgSql);
      if (insertsStage) {
        pgSql = `${pgSql.replace(/;$/, '')} RETURNING id`;
      }
      const res = await pool.query(pgSql, params);
      return {
        changes: res.rowCount || 0,
        lastInsertRowid: res.rows?.[0]?.id != null ? Number(res.rows[0].id) : null
      };
    },
    async close() {
      await pool.end();
    }
  };
}

async function migrateLegacyColumns(db) {
  if (db.driver === 'postgres') {
    await db.exec('ALTER TABLE team_members ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0;');
    await db.exec('ALTER TABLE team_members ADD COLUMN IF NOT EXISTS locked_until TEXT;');
    await db.exec('ALTER TABLE team_members ADD COLUMN IF NOT EXISTS last_login_at TEXT;');
    await db.exec("ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip_address TEXT NOT NULL DEFAULT '';");
    await db.exec("ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '';");
    await db.exec('ALTER TABLE sessions ADD COLUMN IF NOT EXISTS remember_me INTEGER NOT NULL DEFAULT 1;');
    await db.exec('ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_active_at TEXT;');
    await db.exec("ALTER TABLE pipeline_stages ADD COLUMN IF NOT EXISTS pipeline_id TEXT NOT NULL DEFAULT 'pip-short-sale';");
    await db.exec("ALTER TABLE properties ADD COLUMN IF NOT EXISTS pipeline_id TEXT NOT NULL DEFAULT 'pip-short-sale';");
    await db.exec('ALTER TABLE properties ADD COLUMN IF NOT EXISTS primary_contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL;');
    await db.exec('ALTER TABLE properties ADD COLUMN IF NOT EXISTS expected_closing_date TEXT;');
    await db.exec('ALTER TABLE property_documents ADD COLUMN IF NOT EXISTS contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL;');
    await db.exec('ALTER TABLE property_documents ADD COLUMN IF NOT EXISTS document_group_id TEXT;');
    await db.exec('ALTER TABLE property_documents ADD COLUMN IF NOT EXISTS version_number INTEGER NOT NULL DEFAULT 1;');
    await db.exec('ALTER TABLE property_documents ADD COLUMN IF NOT EXISTS is_latest INTEGER NOT NULL DEFAULT 1;');
    await db.exec("ALTER TABLE property_documents ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'Approved';");
    await db.exec('ALTER TABLE property_documents ADD COLUMN IF NOT EXISTS file_data BYTEA;');
    await db.exec('ALTER TABLE property_documents ALTER COLUMN property_id DROP NOT NULL;');
    await db.exec('ALTER TABLE signature_requests ADD COLUMN IF NOT EXISTS signature_png BYTEA;');
    return;
  }

  const memberCols = (await db.all('PRAGMA table_info(team_members)')).map((c) => c.name);
  if (!memberCols.includes('failed_login_count')) {
    await db.exec('ALTER TABLE team_members ADD COLUMN failed_login_count INTEGER NOT NULL DEFAULT 0;');
  }
  if (!memberCols.includes('locked_until')) {
    await db.exec('ALTER TABLE team_members ADD COLUMN locked_until TEXT;');
  }
  if (!memberCols.includes('last_login_at')) {
    await db.exec('ALTER TABLE team_members ADD COLUMN last_login_at TEXT;');
  }

  const sessCols = (await db.all('PRAGMA table_info(sessions)')).map((c) => c.name);
  if (!sessCols.includes('ip_address')) {
    await db.exec("ALTER TABLE sessions ADD COLUMN ip_address TEXT NOT NULL DEFAULT '';");
  }
  if (!sessCols.includes('user_agent')) {
    await db.exec("ALTER TABLE sessions ADD COLUMN user_agent TEXT NOT NULL DEFAULT '';");
  }
  if (!sessCols.includes('remember_me')) {
    await db.exec('ALTER TABLE sessions ADD COLUMN remember_me INTEGER NOT NULL DEFAULT 1;');
  }
  if (!sessCols.includes('last_active_at')) {
    await db.exec('ALTER TABLE sessions ADD COLUMN last_active_at TEXT;');
  }

  const stageCols = (await db.all('PRAGMA table_info(pipeline_stages)')).map((c) => c.name);
  if (!stageCols.includes('pipeline_id')) {
    await db.exec("ALTER TABLE pipeline_stages ADD COLUMN pipeline_id TEXT NOT NULL DEFAULT 'pip-short-sale';");
  }

  const propCols = (await db.all('PRAGMA table_info(properties)')).map((c) => c.name);
  if (!propCols.includes('pipeline_id')) {
    await db.exec("ALTER TABLE properties ADD COLUMN pipeline_id TEXT NOT NULL DEFAULT 'pip-short-sale';");
  }
  if (!propCols.includes('primary_contact_id')) {
    await db.exec('ALTER TABLE properties ADD COLUMN primary_contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL;');
  }
  if (!propCols.includes('expected_closing_date')) {
    await db.exec('ALTER TABLE properties ADD COLUMN expected_closing_date TEXT;');
  }

  const docCols = await db.all('PRAGMA table_info(property_documents)');
  const docColNames = docCols.map((c) => c.name);
  const propIdCol = docCols.find((c) => c.name === 'property_id');
  const needsDocRebuild = !docColNames.includes('document_group_id') || (propIdCol && propIdCol.notnull === 1);

  if (needsDocRebuild) {
    await db.exec('PRAGMA foreign_keys = OFF;');
    await db.exec('BEGIN;');
    try {
      await db.exec(`
        CREATE TABLE property_documents_v2 (
          id TEXT PRIMARY KEY,
          property_id TEXT REFERENCES properties(id) ON DELETE CASCADE,
          contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
          stage_id INTEGER REFERENCES pipeline_stages(id) ON DELETE SET NULL,
          document_group_id TEXT,
          version_number INTEGER NOT NULL DEFAULT 1,
          is_latest INTEGER NOT NULL DEFAULT 1,
          status TEXT NOT NULL DEFAULT 'Approved',
          category TEXT NOT NULL,
          title TEXT NOT NULL,
          original_filename TEXT NOT NULL,
          stored_filename TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          size_bytes INTEGER NOT NULL,
          access_level TEXT NOT NULL DEFAULT 'all',
          uploaded_by_id TEXT REFERENCES team_members(id) ON DELETE SET NULL,
          uploaded_by_name TEXT NOT NULL,
          notes TEXT NOT NULL DEFAULT '',
          file_data BLOB,
          created_at TEXT NOT NULL
        );
      `);
      await db.exec(`
        INSERT INTO property_documents_v2 (
          id, property_id, contact_id, stage_id, document_group_id, version_number, is_latest, status,
          category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
          uploaded_by_id, uploaded_by_name, notes, created_at
        )
        SELECT
          id, property_id, NULL, stage_id, id, 1, 1, 'Approved',
          category, title, original_filename, stored_filename, mime_type, size_bytes, access_level,
          uploaded_by_id, uploaded_by_name, notes, created_at
        FROM property_documents;
      `);
      await db.exec('DROP TABLE property_documents;');
      await db.exec('ALTER TABLE property_documents_v2 RENAME TO property_documents;');
      await db.exec('COMMIT;');
    } catch (err) {
      await db.exec('ROLLBACK;');
      throw err;
    } finally {
      await db.exec('PRAGMA foreign_keys = ON;');
    }
  } else if (!docColNames.includes('file_data')) {
    await db.exec('ALTER TABLE property_documents ADD COLUMN file_data BLOB;');
  }

  const sigCols = (await db.all('PRAGMA table_info(signature_requests)')).map((c) => c.name);
  if (!sigCols.includes('signature_png')) {
    await db.exec('ALTER TABLE signature_requests ADD COLUMN signature_png BLOB;');
  }
}

async function seedSystemDefaults(db, options = {}) {
  const now = new Date().toISOString();

  const existingPipelines = (await db.get('SELECT COUNT(*) AS cnt FROM pipelines')).cnt;
  if (existingPipelines === 0) {
    await db.run(
      `INSERT INTO pipelines (id, name, description, is_default, sort_order, created_at)
       VALUES ('pip-short-sale', 'ProAction Properties', 'Standard 12-stage short-sale property tracking from New Lead through Closed / Funded.', 1, 1, ?)`,
      [now]
    );
  } else {
    await db.run(
      `UPDATE pipelines SET name = 'ProAction Properties' WHERE id = 'pip-short-sale' AND name = 'Short-Sale Pipeline'`
    );
  }

  if (options.seedDefaultAdmin !== false) {
    const existingUsers = (await db.get('SELECT COUNT(*) AS cnt FROM team_members')).cnt;
    if (existingUsers === 0) {
      await db.run(
        `INSERT INTO team_members (id, name, role, title, email, phone, password_hash, avatar_color, is_active, created_at)
         VALUES (?, ?, 'Admin', ?, ?, '', ?, '#5b3df5', 1, ?)`,
        [
          'usr-admin',
          'A.M. Taylor',
          'Managing Partner',
          'amtaylor80@gmail.com',
          hashPassword('Amtaylor80@'),
          now
        ]
      );
    }
  }

  const existingStages = (await db.get('SELECT COUNT(*) AS cnt FROM pipeline_stages')).cnt;
  if (existingStages === 0) {
    for (const stage of PIPELINE_STAGES) {
      await db.run(
        `INSERT INTO pipeline_stages (id, pipeline_id, slug, name, description, sort_order)
         VALUES (?, 'pip-short-sale', ?, ?, ?, ?)`,
        [stage.id, stage.slug, stage.name, stage.description, stage.id]
      );
      for (let idx = 0; idx < stage.checklist.length; idx += 1) {
        const itemTitle = stage.checklist[idx];
        const tplId = `tpl-s${stage.id}-${idx + 1}`;
        await db.run(
          `INSERT INTO stage_template_items (id, stage_id, title, sort_order, is_active, created_at, updated_at)
           VALUES (?, ?, ?, ?, 1, ?, ?)`,
          [tplId, stage.id, itemTitle, idx + 1, now, now]
        );
      }
    }
    if (db.driver === 'postgres') {
      await db.exec("SELECT setval(pg_get_serial_sequence('pipeline_stages', 'id'), COALESCE((SELECT MAX(id) FROM pipeline_stages), 1));");
    }
  }

  const existingConfig = (await db.get('SELECT COUNT(*) AS cnt FROM ghl_config')).cnt;
  if (existingConfig === 0) {
    await db.run(
      `INSERT INTO ghl_config (id, enabled, location_id, pipeline_id, api_base_url, api_token, webhook_secret, auto_sync_stages, auto_sync_notes, updated_at)
       VALUES (1, 0, '', '', 'https://services.leadconnectorhq.com', '', 'proaction-ghl-secret', 1, 1, ?)`,
      [now]
    );
  }

  const existingLoginPasskey = await db.get("SELECT setting_value FROM app_settings WHERE setting_key = 'login_passkey_hash'");
  if (!existingLoginPasskey) {
    const defaultLoginPasskey = process.env.LOGIN_PASSKEY || 'PROACTION2026';
    await db.run(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES ('login_passkey_hash', ?, ?)`,
      [hashPassword(defaultLoginPasskey), now]
    );
    await db.run(
      `INSERT INTO app_settings (setting_key, setting_value, updated_at) VALUES ('login_passkey_is_default', ?, ?)`,
      [process.env.LOGIN_PASSKEY ? '0' : '1', now]
    );
  }
}

function createDatabase(dbPath, options = {}) {
  const pgUrl = resolvePostgresUrl(options);
  const mongoUri = resolveMongoUri(options);
  const mongoCachePath = path.join(path.dirname(dbPath), 'proaction-mongo-cache.db');
  const adapter = pgUrl
    ? createPostgresAdapter(pgUrl)
    : (mongoUri ? createMongoAdapter(mongoUri, mongoCachePath) : createSqliteAdapter(dbPath));

  let initPromise = null;
  async function ensureReady() {
    if (!initPromise) {
      initPromise = (async () => {
        if (typeof adapter.init === 'function') {
          await adapter.init();
        }
        await adapter.exec(buildSchemaSql(adapter.driver));
        await migrateLegacyColumns(adapter);
        await seedSystemDefaults(adapter, options);
      })().catch((err) => {
        initPromise = null;
        throw err;
      });
    }
    return initPromise;
  }

  return {
    ...adapter,
    ensureReady
  };
}

async function createChecklistFromTemplatesForProperty(db, propertyId, pipelineId = 'pip-short-sale') {
  const templates = await db.all(
    `SELECT t.id, t.stage_id, t.title, t.sort_order, t.default_assignee_id, t.default_due_offset_days
     FROM stage_template_items t
     JOIN pipeline_stages ps ON ps.id = t.stage_id
     WHERE t.is_active = 1 AND ps.pipeline_id = ?
     ORDER BY ps.sort_order ASC, t.sort_order ASC`,
    [pipelineId]
  );

  const now = new Date().toISOString();
  for (const tpl of templates) {
    const dueDate = tpl.default_due_offset_days != null ? addDaysIso(tpl.default_due_offset_days) : null;
    await db.run(
      `INSERT INTO property_checklist_items (
         id, property_id, stage_id, template_item_id, title, is_custom,
         is_completed, assigned_to_id, due_date, sort_order, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`,
      [
        `chk-${propertyId}-s${tpl.stage_id}-${tpl.id}`,
        propertyId,
        tpl.stage_id,
        tpl.id,
        tpl.title,
        tpl.default_assignee_id || null,
        dueDate,
        tpl.sort_order,
        now,
        now
      ]
    );
  }
}

module.exports = {
  createDatabase,
  createChecklistFromTemplatesForProperty,
  hashPassword,
  verifyPassword,
  resolvePostgresUrl
};
