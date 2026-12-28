#!/usr/bin/env bash
# The review → fix loop (step 10, D32; repaired 28 December 2026, docs/planning/Scene and Review Plan.md)
# on a generated station:
#
#   1 find       pictures with a clear view and the contact check, side by side; one full review
#   2 confirm    by code where the scene can answer, else two new close-ups and one short question each
#   3 fix        one fixer run, worst first, each problem proved
#   4 recheck    contact check and close-ups, only of what was open; a fix that breaks something is undone
#   5 fix again  only what is still open, by the stronger model, told what was tried; then recheck
#
# It works from one list, problems.json, that only the program writes (problems.mjs). It is accepted
# only when nothing confirmed is open and no question waits. What is still open is handed over with
# the list: the line gives it one last try before it is joined, then it goes to you.
#
#   agent/review/run-loop.sh <slug> [builder model] [reviewer model]     (sonnet|opus; by default
#                                                         the builder is sonnet, the reviewer opus: D29, D32)
#
# Output: agent/review/runs/loop/<slug>-<time>/: problems.json, loop.txt (the record), find/
# (shots/, packet/), confirm<N>/, fix<N>/ (packet/, before/, the run), recheck<N>/. One thing at a time.
#
# In the environment:
#   REVIEW_CONTINUE      an earlier record to go on with: its open problems are tried again (the last
#                        try, or your words), without a new review
#   REVIEW_SPEC          the spec (or a whole line's review document); by default the spec.json
#                        of generated/<slug>/, else the one whose meta.id is <slug> (a station in a line)
#   REVIEW_VERIFY_ARGS   more arguments for verify (take-shots.sh): --review-criteria, --review-views
#   MAX_FIX_ROUNDS       (default 2)
#   FIX_FOLDER, FIX_LINE where the fixer works (run-fix.sh)
#   FIND_MINUTES, REVIEW_MINUTES, LOOK_SHOTS_MINUTES, LOOK_MINUTES, FIX_MINUTES, FIX_AGAIN_MINUTES
#                        where each step stops (5, 6, 4, 2, 8, 5)
#   TWINGEN_LINES_DIR    where the stations are (default src/station/generated/)
#   REVIEWS_OFF          a file of line names, one per line, whose reviews are skipped
#                        (default agent/review/runs/reviews-off.txt)
#   STEP_TRIES, STEP_WAIT  tries of each step (2; the second one gets twice the time), and seconds between them (20)
#
# A step that fails is tried again; the Claude limit and a refused sign-in are not, since a second
# try can't help. What happens then:
#   no review yet                     the loop stops and says why ("loop: stopped; …"); what the contact
#                                     check found stays on the list
#   the second look fails             what isn't confirmed becomes a question for you; the rest is fixed
#   the fixer fails                   the station is put back as it was before the fix, and handed over
#   the fixer changed no code         its problems stay open, for the stronger model
#   the fixed station won't open      the fix is undone (kept in fix<N>/undone/)
#   the recheck fails                 the fix stays, its problems stay open, handed over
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
if [ -n "${REVIEW_CONTINUE:-}" ]; then
  [ -f "$REVIEW_CONTINUE/problems.json" ] || die "no problems.json in $REVIEW_CONTINUE"
  LOOP="$(cd "$REVIEW_CONTINUE" && pwd)"
else
  LOOP="${REVIEW_LOOPS:-$HERE/runs/loop}/$SLUG-$(date +%Y%m%d-%H%M)"
  # Two loops of one station in the same minute keep a record each.
  if [ -e "$LOOP" ]; then n=2; while [ -e "$LOOP-$n" ]; do n=$((n + 1)); done; LOOP="$LOOP-$n"; fi
  mkdir -p "$LOOP"
fi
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
    export STEP_TRY="$try"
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

LIST="$LOOP/problems.json"
list() { local what="$1"; shift; node "$HERE/problems.mjs" "$what" "$LIST" "$@"; }
now() { log "now: $1 · $2 · $3"; } # <phase> · <minutes it may take> · <words>
cost_of() { grep -E '^cost' "$1/summary.txt" 2>/dev/null || true; }
FIXES=0 # fixes that count, in this run
finish() { # [<reason> <resets> <why>]
  local said status=0
  said="$(list end)" || status=$?
  if [ "$status" = 0 ]; then log "loop: accepted after $FIXES fix rounds; $said"
  elif [ $# -gt 0 ]; then log "loop: handed over after $FIXES fix rounds; $1; $2; $3 ($said)"
  else log "loop: handed over after $FIXES fix rounds; open; -; $said"; fi
  log "loop: finished $(date '+%F %H:%M'). Record: $LOOP"
  exit 0
}
give_up() { # <what failed>
  log "loop: stopped; $REASON; $RESETS; $1: $WHY"
  exit "$STATUS"
}
# Pictures and measurements inside the sandbox: shots <what> <minutes> <out folder> [NAME=value…]
shots() {
  local what="$1" minutes="$2" out="$3"
  shift 3
  attempt "$what" - "" env SHOTS_MINUTES="$minutes" "$@" "$HERE/take-shots.sh" "$SLUG" "$out"
}

find_problems() {
  local dir="$LOOP/find" report
  report="$dir/shots/$SLUG/report.json"
  now pictures "${FIND_MINUTES:-5}" "Taking the pictures and measuring every contact"
  shots "taking the screenshots" "${FIND_MINUTES:-5}" "$dir/shots"
  [ "$STATUS" = 0 ] || give_up "The screenshots failed"
  # Measured findings are on the list before anybody looks: no failed review can lose them.
  list contact "$report"
  attempt "preparing the review" - "" node "$HERE/make-packet.mjs" "$dir/shots/$SLUG" "$SPEC" "$dir/packet"
  if [ "$STATUS" = 0 ]; then
    now review "${REVIEW_MINUTES:-6}" "The visual reviewer looks at every picture"
    attempt "the visual review" reviewer "$dir/packet/reviews/$REVIEWER" env REVIEW_MINUTES="${REVIEW_MINUTES:-6}" "$HERE/run-review.sh" "$dir/packet" "$REVIEWER"
  fi
  [ "$STATUS" = 0 ] || give_up "The visual review failed"
  list review "$dir/packet/reviews/$REVIEWER/review.json" "$report"
  log "review: $(node -e '
    const review = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const count = (verdict) => review.criteria.filter((entry) => entry.verdict === verdict).length;
    console.log(`${count("pass")} pass, ${count("fail")} fail, ${count("unsure")} unsure`);
  ' "$dir/packet/reviews/$REVIEWER/review.json") · $(cost_of "$dir/packet/reviews/$REVIEWER")"
}

# The short second look at what only an eye can judge: look <folder> [recheck]. Prints nothing; STATUS as attempt.
look() {
  local dir="$1" mode="${2:-}" report
  report="$dir/shots/$SLUG/report.json"
  attempt "preparing the second look" - "" node "$HERE/make-packet.mjs" --look "$dir/shots/$SLUG" "$SPEC" "$dir/packet" "$LIST" $mode
  [ "$STATUS" = 0 ] || return 0
  attempt "the second look" reviewer "$dir/packet/reviews/$REVIEWER" env REVIEW_MINUTES="${LOOK_MINUTES:-2}" "$HERE/run-review.sh" "$dir/packet" "$REVIEWER" look
  [ "$STATUS" = 0 ] || return 0
  list answers "$dir/packet/reviews/$REVIEWER/review.json" "$report" $mode >/dev/null
  log "second look: done · $(cost_of "$dir/packet/reviews/$REVIEWER")"
}

confirm_problems() {
  local n=0 left dir
  while [ "$n" -lt 2 ]; do
    n=$((n + 1))
    dir="$LOOP/confirm$n"
    while [ -e "$dir" ]; do dir="$dir-again"; done
    mkdir -p "$dir"
    left="$(list ask "$dir/ask.json")"
    [ "$left" -gt 0 ] || break
    now confirm $((${LOOK_SHOTS_MINUTES:-4} + ${LOOK_MINUTES:-2})) "Checking $left finding$([ "$left" = 1 ] || echo s) a second time, from other sides"
    shots "the close-ups" "${LOOK_SHOTS_MINUTES:-4}" "$dir/shots" ONLY_SHOTS="$dir/ask.json"
    [ "$STATUS" = 0 ] || return 0
    left="$(list facts "$dir/shots/$SLUG/report.json")"
    [ "$left" -gt 0 ] || break
    look "$dir"
    [ "$STATUS" = 0 ] || return 0
  done
  STATUS=0
  log "confirmed: $(list count open) real problem$([ "$(list count open)" = 1 ] || echo s) to mend"
}

PRODUCT="$GENERATED/${FIX_LINE:-none}/product"
# One fixer run and its recheck: fix_once <station|product>. Sets STATUS; ends the loop when it can't go on.
fix_once() {
  local part="$1" where="$STATION" mode="" n dir before model="$BUILDER" left broken best again minutes="${FIX_MINUTES:-8}" checks
  if [ "$part" = product ]; then where="$PRODUCT"; mode=product; fi
  n=$(($(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).fixes' "$LIST") + 1))
  # From the second fix of this station on, the stronger model.
  if [ "$n" -gt 1 ] && [ "$part" = station ]; then model=opus; minutes="${FIX_AGAIN_MINUTES:-5}"; fi
  dir="$LOOP/fix$n"
  rm -rf "$dir"
  left="$(list packet "$dir/packet" $mode)"
  if [ "$part" = product ]; then rsync -a "$where/" "$dir/before/"; else copy_station "$where" "$dir/before"; fi
  put_back() { if [ "$part" = product ]; then rsync -a --delete "$dir/before/" "$where/"; else copy_station "$dir/before" "$where"; fi; }
  now fix "$minutes" "Fixing $left problem$([ "$left" = 1 ] || echo s)$([ "$part" = station ] || echo " in the product")$([ "$n" = 1 ] || echo ", try $n")"
  checks="$(ls -t "$LOOP"/*/shots/"$SLUG"/report.json 2>/dev/null | head -1)"
  attempt "the fix" fixer "$dir" env FIX_MINUTES="$minutes" FIX_PART="$part" "$HERE/run-fix.sh" "$SLUG" "$dir" "$model" "$n" "$checks"
  if [ "$STATUS" != 0 ]; then
    put_back
    list giveup "$WHY" "$model" $mode
    finish "$REASON" "$RESETS" "The fixer didn't finish, so its changes were undone: $WHY"
  fi
  list tried "$dir/verify-out/answers.json" "$model" $mode
  log "fix round $n: $(grep -E '^(minutes|cost)' "$dir/summary.txt" | tr '\n' ' ')"
  if diff -rq -x NOTES.md ${KEEP[@]+-x product -x line -x sim} "$dir/before" "$where" >/dev/null; then
    list undone "nothing was changed"
    log "loop: the fixer changed no code"
    return 0
  fi
  FIXES=$((FIXES + 1))

  # Recheck: only what was open. At most twice more, when a fix has to be taken back.
  for again in 1 2 3; do
    local check="$LOOP/recheck$n"
    [ "$again" = 1 ] || check="$check-$again"
    rm -rf "$check"; mkdir -p "$check"
    list ask "$check/ask.json" recheck >/dev/null
    now recheck $((${LOOK_SHOTS_MINUTES:-4} + ${LOOK_MINUTES:-2})) "Measuring and looking again at what was mended"
    shots "the pictures after the fix" "${LOOK_SHOTS_MINUTES:-4}" "$check/shots" ONLY_SHOTS="$check/ask.json" SHOTS_CONTACT=1 CHECK_PRODUCT="$([ "$part" = station ] || echo "$FIX_LINE")"
    broken=""
    if [ "$STATUS" != 0 ]; then
      # The Claude limit has no part in pictures: the station itself doesn't open, or Docker is gone.
      case "$WHY" in *"didn't open"*) broken="the station didn't open: $WHY" ;; *"product check"*) broken="$WHY" ;; esac
      [ -n "$broken" ] || finish "$REASON" "$RESETS" "The fix was made but not checked again: $WHY"
    else
      broken="$(list broke "$check/shots/$SLUG/report.json")" || true
    fi
    [ -n "$broken" ] || break
    log "loop: the fix broke something: $broken"
    rm -rf "$dir/undone"; cp -R "$where" "$dir/undone"
    best=""
    if [ "$again" = 1 ] && [ "$part" = station ] && [ -d "$dir/verify-out/steps" ] && [ "${FIX_FOLDER:-$SLUG}" != "${FIX_LINE:-}" ]; then
      # The fixer kept a copy after each problem: the last one that broke nothing stays.
      shots "measuring the fixer's copies" "${LOOK_SHOTS_MINUTES:-4}" "$check/copies" CHECK_COPIES="$dir/verify-out/steps"
      [ "$STATUS" != 0 ] || best="$(list best "$check/copies/$SLUG")"
    fi
    if [ -n "$best" ] && [ -d "$dir/verify-out/steps/$best/station" ]; then
      copy_station "$dir/verify-out/steps/$best/station" "$where"
      log "loop: went back to the station as it was after proof $best"
    else
      put_back
      list undone "$broken"
      FIXES=$((FIXES - 1))
      STATUS=0
      return 0
    fi
  done
  list measured "$check/shots/$SLUG/report.json" "$check/shots/$SLUG"
  if [ "$(list facts "$check/shots/$SLUG/report.json" recheck)" -gt 0 ]; then
    look "$check" recheck
    [ "$STATUS" = 0 ] || finish "$REASON" "$RESETS" "The fix was made but not looked at again: $WHY"
  fi
  log "rechecked: $(list count all) still open"
}

list start "$SLUG" "${FIX_LINE:-}"
if [ "$(node -p 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).reviewed' "$LIST")" != true ]; then find_problems; fi
confirm_problems
if [ "$STATUS" != 0 ]; then
  case "$REASON" in
    limit | signIn) finish "$REASON" "$RESETS" "The findings weren't all checked a second time: $WHY" ;;
    *) log "loop: the second look failed ($WHY); what isn't confirmed is a question for you" ;;
  esac
fi
ROUND=0
while [ "$ROUND" -lt "$MAX_FIX_ROUNDS" ]; do
  [ "$(list count open)" -gt 0 ] || [ "$(list count product)" -gt 0 ] || break
  ROUND=$((ROUND + 1))
  if [ "$(list count open)" -gt 0 ]; then fix_once station; fi
  if [ "$(list count product)" -gt 0 ] && [ -n "${FIX_LINE:-}" ] && [ -d "$PRODUCT" ]; then fix_once product; fi
done
finish
