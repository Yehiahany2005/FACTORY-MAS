#!/usr/bin/env bash
# The review → fix loop (step 10, D32) on a generated station: screenshots, a visual review in its
# own context, and a fix; at most 2 fix rounds, then a final review, and the station goes to you.
# It stops early when the review passes every criterion with no major problem.
#
#   agent/review/run-loop.sh <slug> [builder model] [reviewer model]     (sonnet|opus; by default
#                                                         the builder is sonnet, the reviewer opus: D29, D32)
#
# Output: agent/review/runs/loop/<slug>-<time>/round<N>/ (shots/, packet/ with reviews/ and
# fix/), and loop.txt, the round-by-round record. Everything runs one at a time.
#
# A line (step 1.6, line-build.mjs) sets, in the environment:
#   REVIEW_SPEC          the spec (or a whole line's review document); by default the spec.json
#                        of generated/<slug>/, else the one whose meta.id is <slug> (a station in a line)
#   REVIEW_VERIFY_ARGS   more arguments for verify (take-shots.sh): --review-criteria, --review-views
#   MAX_FIX_ROUNDS       (default 2)
#   FIX_FOLDER, FIX_LINE where the fixer works (run-fix.sh)
#   TWINGEN_LINES_DIR    where the stations are (default src/station/generated/)
#   REVIEWS_OFF          a file of line names, one per line, whose reviews are skipped
#                        (default agent/review/runs/reviews-off.txt)
#   STEP_TRIES, STEP_WAIT  tries of each step (2), and seconds between them (20)
#
# A step that fails is tried again; the Claude limit and a refused sign-in are not, since a second
# try can't help. What happens then:
#   no review yet                     the loop stops and says why ("loop: stopped; …")
#   the fixer fails                   the station is put back as it was before the fix, and handed
#                                     over with the review it has ("loop: handed over after …")
#   the fixer changed no code         handed over: the same pictures aren't reviewed twice
#   the fixed station won't open      the fix is undone (kept in round<N>/undone-fix/), handed over
#   the next review fails             the fix stays (its code checks ran), handed over
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
MAX_FIX_ROUNDS="${MAX_FIX_ROUNDS:-2}"

PILOT="$REPO/agent/pilot"
die() { echo "run-loop: error: $*" >&2; exit 1; }
[ $# -ge 1 ] || die "usage: agent/review/run-loop.sh <slug> [builder model] [reviewer model]"
SLUG="$1"; BUILDER="${2:-sonnet}"; REVIEWER="${3:-opus}"
GENERATED="${TWINGEN_LINES_DIR:-$REPO/src/station/generated}"
SPEC="${REVIEW_SPEC:-$GENERATED/$SLUG/spec.json}"
[ -f "$SPEC" ] || SPEC="$(node "$HERE/find-spec.mjs" "$SLUG" 2>/dev/null)" || true
[ -f "$SPEC" ] || die "no spec for $SLUG"
STATION="$GENERATED/${FIX_FOLDER:-$SLUG}"
[ -d "$STATION" ] || die "no station at $STATION"
LOOP="${REVIEW_LOOPS:-$HERE/runs/loop}/$SLUG-$(date +%Y%m%d-%H%M)"
# Two loops of one station in the same minute keep a record each.
if [ -e "$LOOP" ]; then n=2; while [ -e "$LOOP-$n" ]; do n=$((n + 1)); done; LOOP="$LOOP-$n"; fi
mkdir -p "$LOOP"
echo "loop record: $LOOP"
log() { echo "$*" | tee -a "$LOOP/loop.txt"; }
log "loop: $SLUG, builder $BUILDER, reviewer $REVIEWER, at most $MAX_FIX_ROUNDS fix rounds, started $(date '+%F %H:%M')"
if [ -n "${FIX_LINE:-}" ] && grep -qxF "$FIX_LINE" "${REVIEWS_OFF:-$HERE/runs/reviews-off.txt}" 2>/dev/null; then
  log "loop: stopped; off; -; Reviews are off for this line."
  exit 0
fi

# Runs one step, again when it fails: attempt <what> <reviewer|fixer|-> <record folder> <command…>.
# Sets STATUS, and when it failed REASON (limit, signIn, failed), RESETS and WHY.
attempt() {
  local what="$1" role="$2" record="$3" try=1 cost
  shift 3
  while true; do
    STATUS=0; REASON=""; RESETS="-"; WHY=""
    "$@" 2>&1 | tee "$LOOP/step.log" || STATUS=${PIPESTATUS[0]}
    [ "$STATUS" != 0 ] || return 0
    WHY="$(node "$PILOT/outcome.mjs" --log "$LOOP/step.log")"
    if [ "$role" != - ]; then
      cost="$(sed -n 's/^cost at API prices (USD): \([0-9.][0-9.]*\)$/\1/p' "$record/summary.txt" 2>/dev/null || true)"
      [ -z "$cost" ] || log "loop: a failed try of the $role · cost at API prices (USD): $cost"
    fi
    case "$STATUS" in
      75) REASON=limit; RESETS="$(node "$PILOT/outcome.mjs" --resets "$record/transcript.jsonl")"; return 0 ;;
      77) REASON=signIn; return 0 ;;
    esac
    REASON=failed
    [ "$try" -lt "${STEP_TRIES:-2}" ] || return 0
    try=$((try + 1))
    log "loop: $what failed ($WHY); trying again ($try of ${STEP_TRIES:-2})"
    sleep "${STEP_WAIT:-20}"
  done
}

# The station's code, without what the fixer can't write (a line's product/ and line/) or the program made (sim/).
KEEP=()
[ -z "${FIX_LINE:-}" ] || [ "${FIX_FOLDER:-}" != "$FIX_LINE" ] || KEEP=(--exclude /product --exclude /line --exclude /sim)
copy_station() { mkdir -p "$2"; rsync -a --delete ${KEEP[@]+"${KEEP[@]}"} "$1/" "$2/"; }

hand_over() { # <fix rounds that count> <reason> <resets> <why>
  log "loop: handed over after $1 fix rounds; $2; $3; $4"
}
give_up() { # <what failed>
  log "loop: stopped; $REASON; $RESETS; $1: $WHY"
  exit "$STATUS"
}

ROUND=0
while true; do
  DIR="$LOOP/round$ROUND"
  attempt "taking the screenshots" - "" "$HERE/take-shots.sh" "$SLUG" "$DIR/shots"
  if [ "$STATUS" != 0 ]; then
    [ "$ROUND" -gt 0 ] || give_up "The screenshots failed"
    copy_station "$STATION" "$DIR/undone-fix"
    copy_station "$LOOP/round$((ROUND - 1))/before-fix" "$STATION"
    hand_over $((ROUND - 1)) "$REASON" "$RESETS" "The screenshots failed after the fix, so the fix was undone: $WHY"
    break
  fi
  attempt "preparing the review" - "" node "$HERE/make-packet.mjs" "$DIR/shots/$SLUG" "$SPEC" "$DIR/packet"
  if [ "$STATUS" = 0 ]; then
    attempt "the visual review" reviewer "$DIR/packet/reviews/$REVIEWER" "$HERE/run-review.sh" "$DIR/packet" "$REVIEWER"
  fi
  if [ "$STATUS" != 0 ]; then
    [ "$ROUND" -gt 0 ] || give_up "The visual review failed"
    hand_over "$ROUND" "$REASON" "$RESETS" "The fix was made but not reviewed again: $WHY"
    break
  fi
  VERDICT=$(node -e '
    const fs = require("fs");
    const [reviewFile, reportFile] = process.argv.slice(1);
    const review = JSON.parse(fs.readFileSync(reviewFile, "utf8"));
    const report = JSON.parse(fs.readFileSync(reportFile, "utf8"));
    const failed = review.criteria.filter((entry) => entry.verdict === "fail").map((entry) => entry.id);
    const unsure = review.criteria.filter((entry) => entry.verdict === "unsure").map((entry) => entry.id);
    const majors = [...review.criteria.flatMap((entry) => entry.problems), ...review.otherProblems].filter((problem) => problem.severity === "major").length;
    const minors = [...review.criteria.flatMap((entry) => entry.problems), ...review.otherProblems].filter((problem) => problem.severity === "minor").length;
    const done = report.passed && failed.length === 0 && majors === 0;
    console.log(`${done ? "accepted" : "fix"} · code checks ${report.passed ? "pass" : "FAIL"} · failed ${failed.join(", ") || "none"} · unsure ${unsure.join(", ") || "none"} · ${majors} major, ${minors} minor problems`);
  ' "$DIR/packet/reviews/$REVIEWER/review.json" "$DIR/shots/$SLUG/report.json")
  log "round $ROUND review: $VERDICT · $(grep -E '^cost' "$DIR/packet/reviews/$REVIEWER/summary.txt")"
  case "$VERDICT" in accepted*) log "loop: accepted after $ROUND fix rounds"; break ;; esac
  if [ "$ROUND" -ge "$MAX_FIX_ROUNDS" ]; then log "loop: $MAX_FIX_ROUNDS fix rounds done; handed over with the last review's problems"; break; fi
  copy_station "$STATION" "$DIR/before-fix"
  attempt "the fix" fixer "$DIR/packet/fix" "$HERE/run-fix.sh" "$SLUG" "$DIR/packet" "$REVIEWER" "$BUILDER" $((ROUND + 1)) "$DIR/shots/$SLUG/report.json"
  if [ "$STATUS" != 0 ]; then
    copy_station "$DIR/before-fix" "$STATION"
    hand_over "$ROUND" "$REASON" "$RESETS" "The fixer didn't finish, so its changes were undone: $WHY"
    break
  fi
  ROUND=$((ROUND + 1))
  log "fix round $ROUND: $(grep -E '^(minutes|cost)' "$DIR/packet/fix/summary.txt" | tr '\n' ' ')"
  if diff -rq -x NOTES.md ${KEEP[@]+-x product -x line -x sim} "$DIR/before-fix" "$STATION" >/dev/null; then
    hand_over $((ROUND - 1)) unchanged - "The fixer changed no code; its reasons are in the station's NOTES.md."
    break
  fi
done
log "loop: finished $(date '+%F %H:%M'). Record: $LOOP"
