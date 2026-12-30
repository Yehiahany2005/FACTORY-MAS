#!/usr/bin/env bash
# The review screenshots (step 10, D32): runs `npm run verify -- <id> --review` on a snapshot of
# the repo inside the pilot image, with no network at all. Plain code, no AI: the station's code
# runs in the container, never on this machine.
#
#   agent/review/take-shots.sh <station-id> <out folder> [defect.json]
#
# <out folder>/<station-id>/ gets report.json and the PNGs. With a defect file
# (agent/review/defects/), its edits are made to the snapshot first: a planted-defect copy for the
# reviewer benchmark; the repo itself is never changed. Caps: 4 cores, 4 GB, 512 processes,
# SHOTS_MINUTES minutes (30 by default). Refuses to start with less than 5 GB of free memory. REVIEW_VERIFY_ARGS (a line's
# reviews: --review-criteria <file in the repo> --review-views 2 --run <s>) is passed to verify.
# On the second try of a step (STEP_TRY=2, run-loop.sh) it gets twice the time.
#
# Instead of the review's pictures (run-loop.sh):
#   KEEP_OPEN=1             beside the review's pictures: the browser stays open, up to 10 minutes after
#                           the last request, and answers through files in <out>/<station-id>/asks/
#                           (verify --serve). `take-shots.sh --close <out>/<station-id>` ends it
#   FROM_OPEN=<folder>      with ONLY_SHOTS: ask that open browser (<out>/<station-id> of the run
#                           that kept it); when it has gone, everything is started anew
#   ONLY_SHOTS=<ask.json>   only close-ups of the problems named there (problems.mjs ask);
#                           with SHOTS_CONTACT=1 the contact check too
#   CHECK_PRODUCT=<line>    first the line's product check; when it fails, nothing else runs
#   CHECK_COPIES=<folder>   no pictures: the contact check on each <n>/station in it, the station's
#                           copies a fixer kept; <out>/<station-id>/<n>.json each
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
# shellcheck source=../pilot/gpu.sh
source "$REPO/agent/pilot/gpu.sh"
IMAGE=twingen-pilot

PILOT="$REPO/agent/pilot"
ME=take-shots
die() { echo "$ME: error: $*" >&2; exit 1; }
# shellcheck source=../pilot/sandbox-lib.sh
source "$PILOT/sandbox-lib.sh"
is_open() { [ -f "$1/asks/pid" ] && kill -0 "$(cat "$1/asks/pid")" 2>/dev/null; }
# Ends the browser that was kept open; nothing to do when it has gone.
close_open() {
  local waited=0
  if is_open "$1"; then
    touch "$1/asks/stop"
    while is_open "$1" && [ "$waited" -lt 50 ]; do sleep 0.2; waited=$((waited + 1)); done
    if is_open "$1"; then docker rm -f "$(cat "$1/asks/name")" >/dev/null 2>&1 || true; fi
  fi
  rm -f "$1/asks/pid"
}
if [ "${1:-}" = --close ]; then close_open "${2:?}"; exit 0; fi
[ $# -ge 2 ] || die "usage: agent/review/take-shots.sh <station-id> <out folder> [defect.json]"
ID="$1"
[[ "$ID" =~ ^[a-z0-9-]+$ ]] || die "station ids are lower-case letters, digits and dashes"
OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
DEFECT="${3:-}"

if [ -n "${FROM_OPEN:-}" ] && [ -n "${ONLY_SHOTS:-}" ] && [ -z "${SHOTS_CONTACT:-}" ] && is_open "$FROM_OPEN"; then
  ASK="$(mktemp -d "$FROM_OPEN/asks/ask-XXXXXX")"
  chmod 777 "$ASK" # the container writes as another user
  cp "$ONLY_SHOTS" "$ASK/ask.part" && chmod 644 "$ASK/ask.part" && mv "$ASK/ask.part" "$ASK/ask.json"
  echo "take-shots: $ID, asking the browser that is still open…"
  UNTIL=$(($(date +%s) + ${SHOTS_MINUTES:-30} * 60))
  while [ ! -f "$ASK/report.json" ] && is_open "$FROM_OPEN" && [ "$(date +%s)" -lt "$UNTIL" ]; do sleep 0.3; done
  if [ -f "$ASK/report.json" ] && node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).error ? 1 : 0)' "$ASK/report.json"; then
    rm -rf "${OUT:?}/$ID"
    mkdir -p "$OUT/$ID"
    cp "$ASK"/* "$OUT/$ID/"
    echo "take-shots: done, $OUT/$ID"
    exit 0
  fi
  echo "take-shots: the open browser gave no answer; starting anew"
  close_open "$FROM_OPEN"
fi
# shellcheck source=../pilot/free-gb.sh
source "$REPO/agent/pilot/free-gb.sh"
[ "$FREE_GB" -ge 5 ] || die "only $FREE_GB GB of memory free; need 5"
wait_for_sandbox

docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

SNAP="$(mktemp -d "${TMPDIR:-/tmp}/twingen-shots.XXXXXX")"
KEPT=""
cleanup() { rm -rf "$SNAP"; [ -n "$KEPT" ] || [ -z "${KEEP_OPEN:-}" ] || close_open "$OUT/$ID"; }
trap on_exit EXIT
rsync -a --exclude-from="$HERE/shots-exclude.txt" "$REPO/" "$SNAP/"
# No network in the container: drop the Google Fonts link, whose failed load is a console error.
perl -ni -e 'print unless /fonts\.(googleapis|gstatic)\.com/' "$SNAP/agent.html" "$SNAP/station.html"
[ -z "$DEFECT" ] || node "$HERE/apply-defect.mjs" "$SNAP" "$DEFECT"

# Only this run's pictures and report: an earlier try's must not pass for them.
rm -rf "${OUT:?}/$ID"
mkdir -p "$OUT/$ID"
MODE_ARGS=(--review)
MOUNTS=()
if [ -n "${ONLY_SHOTS:-}" ]; then
  MODE_ARGS=(--only-shots /ask.json)
  [ -z "${SHOTS_CONTACT:-}" ] || MODE_ARGS+=(--contact)
  MOUNTS+=(-v "$ONLY_SHOTS:/ask.json:ro")
fi
if [ -n "${CHECK_COPIES:-}" ]; then MOUNTS+=(-v "$CHECK_COPIES:/copies:ro"); fi
MINUTES=$((${SHOTS_MINUTES:-30} * ${STEP_TRY:-1}))
RUN_MINUTES="$MINUTES"
NAME_ARGS=()
if [ -n "${KEEP_OPEN:-}" ]; then
  mkdir -p "$OUT/$ID/asks"
  chmod 777 "$OUT/$ID/asks"
  echo "twingen-shots-$ID-$$" >"$OUT/$ID/asks/name"
  NAME_ARGS=(--name "$(cat "$OUT/$ID/asks/name")")
  MODE_ARGS+=(--serve "verify-out/$ID/asks")
  RUN_MINUTES=$((MINUTES + 30)) # its own limit; the pictures' is kept below
fi
echo "take-shots: $ID${DEFECT:+ with $(basename "$DEFECT")}, started $(date +%H:%M), ${GPU_NOTE}…"
STATUS=0
in_sandbox() { docker run --rm --network none ${NAME_ARGS[@]+"${NAME_ARGS[@]}"} \
  --cpus 4 --memory 4g --memory-swap 4g --pids-limit 512 \
  ${GPU_ARGS[@]+"${GPU_ARGS[@]}"} \
  -e VERIFY_OPEN_SECONDS="${VERIFY_OPEN_SECONDS:-300}" \
  -e CHECK_PRODUCT="${CHECK_PRODUCT:-}" -e CHECK_COPIES="${CHECK_COPIES:+1}" -e STATION_FOLDER="${FIX_FOLDER:-$ID}" \
  -v "$SNAP:/snapshot:ro" -v "$OUT:/work/verify-out" ${MOUNTS[@]+"${MOUNTS[@]}"} \
  --entrypoint /bin/bash "$IMAGE" -c '
    set -euo pipefail
    rsync -a --delete --chown=root:root --chmod=Dgo-w,Fgo-w \
      --exclude /node_modules --exclude /verify-out /snapshot/ /work/
    /usr/local/bin/grant-gpu.sh
    cd /work
    as_node() {
      setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
        env HOME=/home/node timeout --signal=TERM --kill-after=30s "$@"
    }
    if [ -n "$CHECK_PRODUCT" ]; then
      as_node 300 node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/check-product.mjs "src/station/generated/$CHECK_PRODUCT" --out verify-out/product/report.json \
        || { echo "Error: the product check fails after the fix"; exit 3; }
    fi
    if [ -n "$CHECK_COPIES" ]; then
      # Each copy stands beside the station, so its imports still work. Four at once.
      for copy in /copies/[1-9]*/station; do
        n="$(basename "$(dirname "$copy")")"
        rsync -a --chown=root:root --chmod=Dgo-w,Fgo-w "$copy/" "src/station/generated/$STATION_FOLDER-copy$n/"
        echo "$n"
      done | sort -n | as_node "$1" xargs -P 4 -I "{}" sh -c "node --no-warnings agent/review/check-contact.mjs \"src/station/generated/$STATION_FOLDER-copy{}\" --json \"verify-out/$0/{}.json\" || echo \"{\\\"error\\\":\\\"it does not run\\\"}\" >\"verify-out/$0/{}.json\""
      echo "{\"passed\":true}" >"verify-out/$0/report.json"
      exit 0
    fi
    as_node "$1" npm run verify --silent -- "$0" --no-cap --t 5 --cam iso "${@:2}"
  ' "$ID" "${RUN_MINUTES}m" "${MODE_ARGS[@]}" ${REVIEW_VERIFY_ARGS:-} >"$OUT/$ID/verify.log" 2>&1; }
if [ -n "${KEEP_OPEN:-}" ]; then
  # With no hold on this script's output: whoever reads that would wait for the browser to end.
  in_sandbox </dev/null >/dev/null 2>&1 &
  echo $! >"$OUT/$ID/asks/pid"
  UNTIL=$(($(date +%s) + MINUTES * 60))
  while [ ! -f "$OUT/$ID/asks/open" ] && is_open "$OUT/$ID" && [ "$(date +%s)" -lt "$UNTIL" ]; do sleep 0.3; done
  if [ -f "$OUT/$ID/asks/open" ]; then KEPT=1
  elif is_open "$OUT/$ID"; then STATUS=124
  else wait "$(cat "$OUT/$ID/asks/pid")" || STATUS=$?; fi
else
  in_sandbox || STATUS=$?
fi
tail -n 15 "$OUT/$ID/verify.log"
# verify exits 1 when a check fails; the screenshots are still there. Anything else is an error.
[ "$STATUS" -le 1 ] || die "the screenshots stopped (status $STATUS): $(node "$PILOT/outcome.mjs" --log "$OUT/$ID/verify.log")"
[ -f "$OUT/$ID/report.json" ] || die "the screenshots wrote no report: $(node "$PILOT/outcome.mjs" --log "$OUT/$ID/verify.log")"
BROKE="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).error ?? ""))' "$OUT/$ID/report.json")"
[ -z "$BROKE" ] || { KEPT=""; die "the station didn't open: $BROKE"; }
echo "take-shots: done, $OUT/$ID"
finished
