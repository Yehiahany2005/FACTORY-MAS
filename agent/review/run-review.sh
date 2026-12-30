#!/usr/bin/env bash
# The visual reviewer (step 10, D32): a separate Claude Code run that sees only a review packet
# (agent/review/make-packet.mjs): the screenshots, the spec and REVIEW.md. No code, no builder
# notes, no shell, no writing; the network reaches only api.anthropic.com. Signed in like the
# pilot (agent/pilot/README.md).
#
#   agent/review/run-review.sh <packet folder> sonnet|opus [look]
#
# look: the short second look at single findings (LOOKER.md, look.schema.json) instead of the full
# review. REVIEW_MINUTES: where it stops (20); twice that on a second try (STEP_TRY, run-loop.sh).
#
# A packet cut into parts/ (make-packet.mjs) is judged part by part at the same time, each in a
# container of its own; join-parts.mjs makes one record of them.
#
# Output in <packet folder>/reviews/<model>/: review.json (the structured answer),
# transcript.jsonl, stderr.log, summary.txt (minutes, tokens, cost at API prices).
set -euo pipefail

REPO="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$REPO/agent/review"
TOKEN_FILE="${TWINGEN_PILOT_TOKEN:-$HOME/.config/twingen-pilot/token.env}"
IMAGE=twingen-pilot

PILOT="$REPO/agent/pilot"
ME=run-review
die() { echo "$ME: error: $*" >&2; exit 1; }
# shellcheck source=../pilot/sandbox-lib.sh
source "$PILOT/sandbox-lib.sh"
[ $# -ge 2 ] || die "usage: agent/review/run-review.sh <packet folder> sonnet|opus [look]"
PROMPT=REVIEWER.md; SCHEMA=review.schema.json
if [ "${3:-}" = look ]; then PROMPT=LOOKER.md; SCHEMA=look.schema.json; fi
PACKET="$(cd "$1" && pwd)"
case "$2" in
  sonnet) MODEL=claude-sonnet-5-5 ;;
  opus) MODEL=claude-opus-5-5 ;;
  *) die "the model is sonnet or opus" ;;
esac
[ -f "$PACKET/REVIEW.md" ] && [ -f "$PACKET/spec.json" ] && [ -d "$PACKET/shots" ] || die "$PACKET is not a review packet"
[ -r "$TOKEN_FILE" ] || die "no token file at $TOKEN_FILE (see agent/pilot/README.md)"
SANDBOX_BESIDE_SHOTS=1 wait_for_sandbox

docker build -q -t "$IMAGE" -f "$REPO/agent/pilot/Dockerfile" "$REPO" >/dev/null

OUT="$PACKET/reviews/$2"
rm -rf "$OUT"
mkdir -p "$OUT"
echo "run-review: $(basename "$PACKET") on $MODEL, started $(date +%H:%M)…"
START=$(date +%s)
STATUS=0
# Only the packet's three parts are mounted: earlier reviews in reviews/ stay out of sight.
judge() { # <packet> <folder for the record>
  docker run --rm --name "twingen-review-$$-$(basename "$1")" \
    --cpus 1 --memory 1g --memory-swap 1g --pids-limit 256 \
    --cap-add NET_ADMIN --cap-add NET_RAW --sysctl net.ipv6.conf.all.disable_ipv6=1 \
    --env-file "$TOKEN_FILE" -e REVIEW_MODEL="$MODEL" -e REVIEW_EFFORT="${REVIEW_EFFORT:-}" \
    -e REVIEW_MINUTES=$((${REVIEW_MINUTES:-20} * ${STEP_TRY:-1})) \
    -v "$1/REVIEW.md:/review/REVIEW.md:ro" \
    -v "$1/spec.json:/review/spec.json:ro" \
    -v "$1/shots:/review/shots:ro" \
    -v "$HERE/$PROMPT:/agent/REVIEWER.md:ro" \
    -v "$HERE/$SCHEMA:/agent/review.schema.json:ro" \
    -v "$HERE/review-entrypoint.sh:/agent/review-entrypoint.sh:ro" \
    --entrypoint /agent/review-entrypoint.sh \
    "$IMAGE" >"$2/transcript.jsonl" 2>"$2/stderr.log" </dev/null
}
if [ "${3:-}" != look ] && [ -d "$PACKET/parts" ]; then
  # The packet's parts are judged at the same time; their answers become one.
  PIDS=()
  for part in "$PACKET"/parts/*/; do
    n="$(basename "$part")"
    mkdir -p "$OUT/parts/$n"
    judge "${part%/}" "$OUT/parts/$n" &
    PIDS+=($!)
  done
  i=0
  for part in "$PACKET"/parts/*/; do
    n="$(basename "$part")"; one=0
    wait "${PIDS[$i]}" || one=$?
    i=$((i + 1))
    [ "$one" = 0 ] || STATUS="$one"
    echo "$one" >"$OUT/parts/$n/status"
    cat "$OUT/parts/$n/stderr.log" >>"$OUT/stderr.log"
  done
  node "$HERE/join-parts.mjs" "$OUT"
else
  judge "$PACKET" "$OUT" || STATUS=$?
fi
MINUTES=$(( ($(date +%s) - START + 30) / 60 ))

node "$REPO/agent/pilot/summarize.cjs" "$OUT/transcript.jsonl" "$MODEL" "$MINUTES" "$STATUS" >/dev/null
check_agent_run "$OUT/transcript.jsonl" "$STATUS"
node -e '
  const fs = require("fs");
  const [transcript, out] = process.argv.slice(1);
  const lines = fs.readFileSync(transcript, "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
  const result = lines.filter((line) => line.type === "result").pop();
  let review = result?.structured_output;
  if (!review && typeof result?.result === "string") { try { review = JSON.parse(result.result); } catch {} }
  const look = Array.isArray(review?.answers);
  if (!look && (!Array.isArray(review?.criteria) || !Array.isArray(review?.otherProblems))) { console.error("run-review: error: the reviewer gave no usable answer"); process.exit(1); }
  fs.writeFileSync(out, JSON.stringify(review, null, 2) + "\n");
  if (look) {
    const told = (answer) => review.answers.filter((entry) => entry.answer === answer).length;
    console.log(`run-review: ${told("real")} real, ${told("notReal")} not real, ${told("cantSee")} not to be seen`);
    process.exit(0);
  }
  const count = (verdict) => review.criteria.filter((entry) => entry.verdict === verdict).length;
  console.log(`run-review: ${count("pass")} pass, ${count("fail")} fail, ${count("unsure")} unsure; ${review.otherProblems.length} other problems`);
' "$OUT/transcript.jsonl" "$OUT/review.json"
grep -E '^(minutes|cost)' "$OUT/summary.txt" | sed 's/^/run-review: /'
