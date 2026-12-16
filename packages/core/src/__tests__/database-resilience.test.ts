import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { RelayDatabase } from '../db/database.js';

type RawHandle = { db: { run: (sql: string, params?: unknown[]) => void }; persist: () => void };

describe('Q-11 a single malformed JSON row does not take the app down', () => {
  it('reopens and lists rows with safe fallbacks when stored JSON is corrupted', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kite-q11-')), 'kite.sqlite');
    const db = await RelayDatabase.open(file);
    const ws = db.createWorkspace({ name: 'w', repoPath: os.tmpdir() });
    const req = db.createRequirement({ workspaceId: ws.id, title: 'T' });
    const sub = db.createSubtask({ requirementId: req.id, prefix: 'BE', type: 'dev', title: 's' });
    db.createSpecVersion({ requirementId: req.id, contentMd: '# a', acChecklist: [], authorActorId: 'a', changeSummary: '' });
    db.createMessage({ requirementId: req.id, actorId: 'actor_dev', msgType: 'text', content: 'hi' });

    const raw = db as unknown as RawHandle;
    raw.db.run("UPDATE subtasks SET ac_ids = 'AC-1,AC-2' WHERE id = ?", [sub.id]);
    raw.db.run("UPDATE actors SET allowed_tools = 'read_file', model_config = '{oops' WHERE id = 'actor_dev'");
    raw.db.run("UPDATE requirement_specs SET ac_checklist = 'not-json'");
    raw.db.run("UPDATE messages SET payload_json = '{broken'");
    raw.persist();
    db.close();

    const reopened = await RelayDatabase.open(file);
    expect(reopened.listSubtasks(req.id)[0].acIds).toEqual([]);
    const dev = reopened.listActors().find((a) => a.id === 'actor_dev');
    expect(dev?.allowedTools).toEqual([]);
    expect(dev?.modelConfig).toBeNull();
    expect(reopened.getLatestSpec(req.id)?.acChecklist).toEqual([]);
    expect(reopened.listMessages(req.id).every((m) => m.payload === null)).toBe(true);
    reopened.close();
  });
});
