import { NotSetUpError, SETUP_HINT } from './config.mjs';

export class UsageError extends Error {}

function emit(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

// Runs mainFn, prints its returned object as the single JSON line on stdout and sets
// the exit code: 0 ok, 2 usage error, 3 not set up, 1 anything else. Never prints a stack trace.
// To report a failed check (exit 1) without throwing, set process.exitCode = 1 inside mainFn.
export async function runCli(mainFn) {
  let code = 0;
  try {
    const result = await mainFn();
    emit(result ?? {});
  } catch (err) {
    if (err instanceof NotSetUpError) {
      code = 3;
      emit({ error: SETUP_HINT });
      process.stderr.write(SETUP_HINT + '\n');
    } else if (err instanceof UsageError) {
      code = 2;
      emit({ error: err.message });
      process.stderr.write(err.message + '\n');
    } else {
      code = 1;
      const message = err && err.message ? err.message : String(err);
      emit({ error: message });
      process.stderr.write(message + '\n');
    }
  }
  if (code !== 0) process.exitCode = code; // a successful mainFn may set its own (e.g. 1 for a failed check)
  return code;
}
