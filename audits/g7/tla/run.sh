#!/usr/bin/env bash
# Reproduce the G7-TLC cross-check.
#
# Requires: Java 21+ and tla2tools.jar on the TLC classpath (the `tlc`
# launcher), or set TLC to your own launcher command.
#
#   ./run.sh
#
# Writes raw TLC logs to results/*.out, one stable line per run to
# results/runs.tsv, and the machine-readable summary to results/summary.json.
# The counterexample run is expected to FAIL (exit 12): that is the W1-O01
# witness, not an error in the harness.
set -u
cd "$(dirname "$0")"

TLC=${TLC:-tlc}
OUT=results
META=$(mktemp -d)
mkdir -p "$OUT"
: > "$OUT/runs.tsv"

cleanup() {
  rm -f G7TLC_TTrace_*.bin
  rm -rf "$META"
}
trap cleanup EXIT

check_tool() {
  if ! command -v "$TLC" >/dev/null 2>&1; then
    echo "error: TLC launcher '$TLC' not found; install tla2tools or set TLC" >&2
    exit 2
  fi
}

run_case() {
  name=$1
  cfg=$2
  expect=$3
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

  printf '%s\t%s\t%s\t%s\t%s\n' "$name" "$cfg" "$code" "$expect" "$observed" >> "$OUT/runs.tsv"
  echo "$name: exit=$code observed=$observed expected=$expect"

  if [ "$observed" != "$expect" ]; then
    echo "error: $name did not match its expected outcome" >&2
    return 1
  fi
  return 0
}

check_tool
status=0
run_case literal                     G7TLC-literal.cfg                NO-ERROR                   || status=1
run_case d7a2                        G7TLC-d7a2.cfg                   NO-ERROR                   || status=1
run_case literal-counterexample      G7TLC-literal-counterexample.cfg UNDEFINED-COUNTEREXAMPLE   || status=1

python3 summarize.py || status=1
exit "$status"
