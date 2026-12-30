#!/usr/bin/env bash
# The fixer (step 10, D32): a fresh Claude Code run in the pilot's sandbox (D28: offline but for
# api.anthropic.com, capped, the original ST2 and other generated stations hidden) that mends the
# confirmed problems of a generated station. It sees the station's folder (writable), the handbook,
# and the problems with their pictures (read-only, in /review).
#
#   agent/review/run-fix.sh <slug> <fix folder> sonnet|opus <n> [report.json]
#
# <fix folder>/packet/ holds what is left to mend (problems.mjs packet): problems.json, worst first,
# and shots/. report.json: the automatic checks from the last pictures (verify's report), shown to
# the fixer as /review/checks.json.
#
# Output: the station changed in place in src/station/generated/<slug>/ (NOTES.md gets a
# "Fix round" section), the run's record in <fix folder> (transcript.jsonl, stderr.log,
# verify-out/ with answers.json and steps/, summary.txt).
#
# FIX_WAY=component: the component each problem is about is written again (FIXER_AGAIN.md).
# FIX_MINUTES: where it stops (45). FIX_PART=product: the line's product is mended instead of the
# station, for a problem only the product can solve; the stations are then read-only.
#
# A line (step 1.6) sets FIX_LINE=<line> and FIX_FOLDER: <line>/<code> for a station of it, or
# <line> for the whole line. The folder is writable; the line's product/ and line/ are mounted
# read-only (the product is the line's, the program writes line/), and FIXER_LINE.md is added to
# the prompt. TWINGEN_LINES_DIR: where the stations are, when not in src/station/generated/.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
PILOT="$REPO/agent/pilot"
# shellcheck source=../pilot/gpu.sh
source "$PILOT/gpu.sh"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot
NAME=twingen-fix
MINUTES_ALLOWED=$((${FIX_MINUTES:-45} * ${STEP_TRY:-1}))
LIMIT_SECONDS=$(((MINUTES_ALLOWED + 2) * 60))

ME=run-fix
die() { echo "$ME: error: $*" >&2; exit 1; }
# shellcheck source=../pilot/sandbox-lib.sh
source "$PILOT/sandbox-lib.sh"
[ $# -ge 4 ] || die "usage: agent/review/run-fix.sh <slug> <fix folder> sonnet|opus <n> [report.json]"
SLUG="$1"; RUN="$(cd "$2" && pwd)"; PACKET="$RUN/packet"; ROUND="$4"; CHECKS="${5:-}"; PART="${FIX_PART:-station}"
case "$3" in
  sonnet) MODEL=claude-sonnet-5-5 ;;
  opus) MODEL=claude-opus-5-5 ;;
  *) die "the model is sonnet or opus" ;;
esac
[[ "$SLUG" =~ ^[a-z0-9-]+$ ]] || die "bad slug"
[[ "$ROUND" =~ ^[0-9]+$ ]] || die "the round is a number"
FOLDER="${FIX_FOLDER:-$SLUG}"
LINE="${FIX_LINE:-}"
if [ "$PART" = product ]; then [ -n "$LINE" ] || die "only a line has a product of its own"; FOLDER="$LINE/product"; fi
[[ "$FOLDER" =~ ^[a-z0-9-]+(/[a-z0-9-]+)?$ ]] || die "bad folder"
[ -z "$LINE" ] || [[ "$LINE" =~ ^[a-z0-9-]+$ && ( "$FOLDER" == "$LINE" || "$FOLDER" == "$LINE"/* ) ]] || die "the folder must be the line or one of its stations"
# A line's product/ and line/ are read-only for the fixer (mounted over the writable folder when
# the whole line is fixed).
GENERATED="${TWINGEN_LINES_DIR:-$REPO/src/station/generated}"
LINE_MOUNTS=()
if [ -n "$LINE" ]; then
  READ_ONLY="product line"
  if [ "$PART" = product ]; then READ_ONLY="line $(cd "$GENERATED/$LINE" && ls -d st[0-9]* 2>/dev/null | tr '\n' ' ')"; fi
  for part in $READ_ONLY; do
    [ -d "$GENERATED/$LINE/$part" ] || die "the line has no $part/"
    LINE_MOUNTS+=(-v "$GENERATED/$LINE/$part:/work/src/station/generated/$LINE/$part:ro")
  done
fi
STATION="$GENERATED/$FOLDER"
[ -d "$STATION" ] || die "no station at $STATION"
[ -f "$PACKET/problems.json" ] || die "no problems at $PACKET/problems.json"
[ -z "$CHECKS" ] || [ -f "$CHECKS" ] || die "no check report at $CHECKS"
[ -r "$TOKEN_FILE" ] || die "no token file at $TOKEN_FILE (see agent/pilot/README.md)"
wait_for_sandbox
# shellcheck source=../pilot/free-gb.sh
source "$PILOT/free-gb.sh"
[ "$FREE_GB" -ge 7 ] || die "only $FREE_GB GB of memory free; need 7 (stop other containers first)"

docker build -q -t "$IMAGE" -f "$PILOT/Dockerfile" "$REPO" >/dev/null

rm -rf "$RUN/verify-out" "$RUN/snapshot"
mkdir -p "$RUN/verify-out"
# One station of a line that is already joined: without the joined line's own scene.
if [ -n "$LINE" ] && [ "$PART" != product ] && [ "$FOLDER" != "$LINE" ] && [ -f "$GENERATED/$LINE/line/manifest.js" ]; then
  line_without_scene "$GENERATED/$LINE/line" "$RUN/line"
  for i in "${!LINE_MOUNTS[@]}"; do
    case "${LINE_MOUNTS[$i]}" in "$GENERATED/$LINE/line:"*) LINE_MOUNTS[$i]="$RUN/line:${LINE_MOUNTS[$i]#"$GENERATED/$LINE/line:"}" ;; esac
  done
fi
rsync -a --exclude-from="$PILOT/snapshot-exclude.txt" "$REPO/" "$RUN/snapshot/"
# The tools it proves a fix with; nothing else of the agents' folder.
mkdir -p "$RUN/snapshot/agent/review" "$RUN/snapshot/agent/editor"
cp "$HERE/check-contact.mjs" "$HERE/timetable-watch.mjs" "$HERE/prove.mjs" "$HERE/problems.mjs" "$RUN/snapshot/agent/review/"
# What prove.mjs puts back when a fix makes something worse: first of all, the station as it is now.
mkdir -p "$RUN/verify-out/steps/0/station"
rsync -a "$STATION/" "$RUN/verify-out/steps/0/station/"
chmod -R a+rwX "$RUN/verify-out"
cp "$REPO/agent/editor/contact.mjs" "$REPO/agent/editor/run-line.mjs" "$REPO/agent/editor/scene-diff.mjs" "$RUN/snapshot/agent/editor/"
perl -ni -e 'print unless /fonts\.(googleapis|gstatic)\.com/' "$RUN/snapshot/agent.html" "$RUN/snapshot/station.html"
fill() { sed -e "s/{{ROUND}}/$ROUND/g" -e "s/{{MINUTES}}/$MINUTES_ALLOWED/g" "$HERE/$1"; }
fill FIXER.md >"$RUN/PROMPT.md"
[ -z "$LINE" ] || fill FIXER_LINE.md >>"$RUN/PROMPT.md"
[ "$PART" != product ] || fill FIXER_PRODUCT.md >>"$RUN/PROMPT.md"
[ "${FIX_WAY:-}" != component ] || fill FIXER_AGAIN.md >>"$RUN/PROMPT.md"

echo "run-fix: $SLUG, round $ROUND, on $MODEL, started $(date +%H:%M)…"
START=$(date +%s)
( sleep "$LIMIT_SECONDS"; docker stop -t 20 "$NAME" >/dev/null 2>&1 ) &
WATCHDOG=$!
STATUS=0
docker run --rm --name "$NAME" \
  --cpus 4 --memory 6g --memory-swap 6g --pids-limit 512 \
  --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
  --env-file "$TOKEN_FILE" -e PILOT_MODEL="$MODEL" -e PILOT_EFFORT="${PILOT_EFFORT:-}" -e PILOT_SLUG="$SLUG" \
  -e PILOT_FOLDER="$FOLDER" -e PILOT_LINE="$LINE" -e PILOT_MINUTES="$MINUTES_ALLOWED" \
  ${GPU_ARGS[@]+"${GPU_ARGS[@]}"} \
  -v "$RUN/snapshot:/snapshot:ro" \
  -v "$RUN/PROMPT.md:/pilot/PROMPT.md:ro" \
  -v "$PACKET/problems.json:/review/problems.json:ro" \
  -v "$PACKET/shots:/review/shots:ro" \
  ${CHECKS:+-v "$(cd "$(dirname "$CHECKS")" && pwd)/$(basename "$CHECKS"):/review/checks.json:ro"} \
  -v "$STATION:/work/src/station/generated/$FOLDER" \
  ${LINE_MOUNTS[@]+"${LINE_MOUNTS[@]}"} \
  -v "$RUN/verify-out:/work/verify-out" \
  "$IMAGE" >"$RUN/transcript.jsonl" 2>"$RUN/stderr.log" || STATUS=$?
# Stop the watchdog and its sleep: a leftover sleep keeps the output pipe open for the full limit.
kill $(pgrep -P "$WATCHDOG") "$WATCHDOG" 2>/dev/null || true
MINUTES=$(( ($(date +%s) - START + 30) / 60 ))
rm -rf "$RUN/snapshot"
node "$PILOT/summarize.cjs" "$RUN/transcript.jsonl" "$MODEL" "$MINUTES" "$STATUS" | grep -E '^(exit|minutes|cost)' | sed 's/^/run-fix: /'
check_agent_run "$RUN/transcript.jsonl" "$STATUS"
