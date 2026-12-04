#!/usr/bin/env node
/* =============================================================================
   Sakartvelo Defenders remaster — shared test recorder
   -----------------------------------------------------------------------------
   The smallest thing that lets four Node suites report the same way. It is not a
   framework: there is no discovery, no lifecycle, no assertion library. It
   records named checks and tells you which ones failed.

   A suite returns { checks, failures } so tools/verify.js can fold its result
   into the gate instead of trusting a separate green run.
   ========================================================================== */
'use strict';

function makeRecorder() {
  const checks = [];
  return {
    checks,
    ok(name, detail) { checks.push({ name, ok: true, detail: detail || '' }); },
    bad(name, detail) { checks.push({ name, ok: false, detail: detail || '' }); },
    expect(name, condition, detail) {
      if (condition) this.ok(name, detail);
      else this.bad(name, detail || 'condition was false');
    },
    /* A guard that does not throw is not a guard. This records the message so a
       failure says what the code was willing to accept. */
    throws(name, fn, detail) {
      try {
        fn();
        this.bad(name, 'expected a throw and got none' + (detail ? ' — ' + detail : ''));
      } catch (error) {
        this.ok(name, detail || String((error && error.message) || error));
      }
    },
    result() {
      return { checks, failures: checks.filter((c) => !c.ok) };
    },
  };
}

/* Run a suite from the command line and exit with its verdict. */
function main(suite, run) {
  if (require.main !== suite) return;
  let result;
  try {
    result = run();
  } catch (error) {
    console.error('suite crashed: ' + String((error && error.stack) || error));
    process.exit(1);
  }
  for (const check of result.checks) {
    console.log((check.ok ? '  ok   ' : '  FAIL ') + check.name + (check.detail ? '  — ' + check.detail : ''));
  }
  console.log('');
  console.log(result.failures.length === 0
    ? 'OK — ' + result.checks.length + ' checks passed'
    : 'FAILED — ' + result.failures.length + ' of ' + result.checks.length + ' checks');
  process.exit(result.failures.length === 0 ? 0 : 1);
}

module.exports = { makeRecorder, main };
