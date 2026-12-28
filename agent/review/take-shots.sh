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
[ $# -ge 2 ] || die "usage: agent/review/take-shots.sh <station-id> <out folder> [defect.json]"
ID="$1"
[[ "$ID" =~ ^[a-z0-9-]+$ ]] || die "station ids are lower-case letters, digits and dashes"
OUT="$(mkdir -p "$2" && cd "$2" && pwd)"
DEFECT="${3:-}"
# shellcheck source=../pilot/free-gb.sh
source "$REPO/agent/pilot/free-gb.sh"
[ "$FREE_GB" -ge 5 ] || die "only $FREE_GB GB of memory free; need 5"
wait_for_sandbox

docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

SNAP="$(mktemp -d "${TMPDIR:-/tmp}/twingen-shots.XXXXXX")"
cleanup() { rm -rf "$SNAP"; }
trap on_exit EXIT
rsync -a --exclude-from="$HERE/shots-exclude.txt" "$REPO/" "$SNAP/"
# No network in the container: drop the Google Fonts link, whose failed load is a console error.
perl -ni -e 'print unless /fonts\.(googleapis|gstatic)\.com/' "$SNAP/agent.html" "$SNAP/station.html"
[ -z "$DEFECT" ] || node "$HERE/apply-defect.mjs" "$SNAP" "$DEFECT"

# Only this run's pictures and report: an earlier try's must not pass for them.
rm -rf "${OUT:?}/$ID"
mkdir -p "$OUT/$ID"
echo "take-shots: $ID${DEFECT:+ with $(basename "$DEFECT")}, started $(date +%H:%M), ${GPU_NOTE}…"
STATUS=0
docker run --rm --network none \
  --cpus 4 --memory 4g --memory-swap 4g --pids-limit 512 \
  ${GPU_ARGS[@]+"${GPU_ARGS[@]}"} \
  -e VERIFY_OPEN_SECONDS="${VERIFY_OPEN_SECONDS:-300}" \
  -v "$SNAP:/snapshot:ro" -v "$OUT:/work/verify-out" \
  --entrypoint /bin/bash "$IMAGE" -c '
    set -euo pipefail
    rsync -a --delete --chown=root:root --chmod=Dgo-w,Fgo-w \
      --exclude /node_modules --exclude /verify-out /snapshot/ /work/
    /usr/local/bin/grant-gpu.sh
    cd /work
    exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --bounding-set=-all \
      env HOME=/home/node timeout --signal=TERM --kill-after=30s "$1" \
      npm run verify --silent -- "$0" --review --no-cap --t 5 --cam iso "${@:2}"
  ' "$ID" "${SHOTS_MINUTES:-30}m" ${REVIEW_VERIFY_ARGS:-} >"$OUT/$ID/verify.log" 2>&1 || STATUS=$?
tail -n 15 "$OUT/$ID/verify.log"
# verify exits 1 when a check fails; the screenshots are still there. Anything else is an error.
[ "$STATUS" -le 1 ] || die "the screenshots stopped (status $STATUS): $(node "$PILOT/outcome.mjs" --log "$OUT/$ID/verify.log")"
[ -f "$OUT/$ID/report.json" ] || die "the screenshots wrote no report: $(node "$PILOT/outcome.mjs" --log "$OUT/$ID/verify.log")"
BROKE="$(node -e 'process.stdout.write(String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).error ?? ""))' "$OUT/$ID/report.json")"
[ -z "$BROKE" ] || die "the station didn't open: $BROKE"
echo "take-shots: done, $OUT/$ID"
finished
