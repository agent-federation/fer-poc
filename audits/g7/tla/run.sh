#!/usr/bin/env bash
# Reproduce the G7-TLC cross-check.
#
# Requires: Java 21+ and tla2tools.jar on the TLC classpath (the `tlc`
# launcher).
#
#   ./run.sh
#
# TLC is a SINGLE EXECUTABLE (a path or command name), not a command line with
# arguments.  If you need arguments, wrap them in your own script and point TLC
# at that script.
#
# Writes raw TLC logs to results/*.out, one stable line per run to
# results/runs.tsv, and the machine-readable summary to results/summary.json.
# The counterexample run is expected to FAIL with TLC's invariant-violation
# exit code (12): that is the W1-O01 witness, not an error in the harness.
set -u
cd "$(dirname "$0")"

TLC=${TLC:-tlc}
OUT=results
META=$(mktemp -d)
mkdir -p "$OUT"

cleanup() {
  rm -f G7TLC_TTrace_*.bin
  rm -rf "$META"
}
trap cleanup EXIT

check_tool() {
  # Executable only: reject a value with embedded arguments such as
  # "java -cp tla2tools.jar tlc2.TLC" instead of silently mis-running it.
  case "$TLC" in
    *" "*)
      echo "error: TLC must be a single executable path, not a command with arguments: '$TLC'" >&2
      echo "       wrap the command in a script and set TLC to that script" >&2
      exit 2
      ;;
  esac
  if ! command -v "$TLC" >/dev/null 2>&1; then
    echo "error: TLC launcher '$TLC' not found; install tla2tools or set TLC" >&2
    exit 2
  fi
}

# run_case NAME CONFIG EXPECTED_EXIT EXPECTED_OUTCOME
run_case() {
  name=$1
  cfg=$2
  expect_code=$3
  expect=$4
  out="$OUT/$name.out"

  "$TLC" -nowarning -cleanup -metadir "$META" -config "$cfg" G7TLC.tla > "$out" 2>&1
  code=$?

  if grep -q 'No error has been found' "$out"; then
    observed=NO-ERROR
  elif grep -q 'Invariant VerdictDefined is violated' "$out"; then
    observed=UNDEFINED-COUNTEREXAMPLE
  else
    observed=UNEXPECTED
  fi

  printf '%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$name" "$cfg" "$code" "$expect_code" "$expect" "$observed" >> "$OUT/runs.tsv"
  echo "$name: exit=$code observed=$observed expected=$expect (exit $expect_code)"

  status=0
  if [ "$code" != "$expect_code" ]; then
    echo "error: $name exited $code, expected $expect_code" >&2
    status=1
  fi
  if [ "$observed" != "$expect" ]; then
    echo "error: $name outcome '$observed', expected '$expect'" >&2
    status=1
  fi
  return "$status"
}

check_tool
: > "$OUT/runs.tsv"
status=0
run_case literal                G7TLC-literal.cfg                0  NO-ERROR                 || status=1
run_case d7a2                   G7TLC-d7a2.cfg                   0  NO-ERROR                 || status=1
run_case literal-counterexample G7TLC-literal-counterexample.cfg 12 UNDEFINED-COUNTEREXAMPLE || status=1

python3 summarize.py || status=1
exit "$status"
