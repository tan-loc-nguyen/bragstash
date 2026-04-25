// Parses `claude -p --output-format stream-json --verbose` output (one JSON event per line).
export function parseStream(lines) {
  const out = { servers: [], result: null, denials: [] };
  for (const line of lines) {
    if (!line || !line.trim()) continue;
    let ev;
    try { ev = JSON.parse(line); } catch { continue; }
    if (ev?.type === 'system' && ev.subtype === 'init' && Array.isArray(ev.mcp_servers)) {
      out.servers = ev.mcp_servers.map((s) => ({ name: s.name, status: s.status }));
    } else if (ev?.type === 'result') {
      out.result = { subtype: ev.subtype, is_error: Boolean(ev.is_error) };
      out.denials = (ev.permission_denials ?? []).map((d) => d.tool_name).filter(Boolean);
    }
  }
  return out;
}
