import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const RISKY_MODES = new Set(['auto', 'bypassPermissions']);
const WRITE_TOOLS = 'Bash|Edit|Write|MultiEdit|NotebookEdit';
const BARE = new RegExp(`^(?:${WRITE_TOOLS})(?:\\(\\*?\\))?$`);
// A path rule that starts at the root: **, /**, //**, ~/** or ./**
const ROOT_GLOB = new RegExp(`^(?:${WRITE_TOOLS})\\((?:\\./|~/|//?)?\\*\\*\\)$`);

// The allow rules that grant a whole tool or a whole filesystem root. Reads only permissions.allow.
export function broadAllowRules(settingsJson) {
  const allow = settingsJson?.permissions?.allow;
  if (!Array.isArray(allow)) return [];
  return allow.filter((r) => typeof r === 'string' && (BARE.test(r.trim()) || ROOT_GLOB.test(r.trim())));
}

// The user's default permission mode when it is one that scheduled runs must not inherit, else null.
export function riskyDefaultMode(settingsJson) {
  const mode = settingsJson?.permissions?.defaultMode;
  return RISKY_MODES.has(mode) ? mode : null;
}

export function defaultSettingsFile() {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json');
}

// Reads the user's Claude settings but keeps only permissions.allow and permissions.defaultMode.
export async function loadUserSettings(file = defaultSettingsFile()) {
  let json;
  try {
    json = JSON.parse((await fs.readFile(file, 'utf8')).replace(/^﻿/, ''));
  } catch {
    return {};
  }
  const p = json?.permissions;
  const permissions = {};
  if (Array.isArray(p?.allow)) permissions.allow = p.allow;
  if (typeof p?.defaultMode === 'string') permissions.defaultMode = p.defaultMode;
  return Object.keys(permissions).length ? { permissions } : {};
}
