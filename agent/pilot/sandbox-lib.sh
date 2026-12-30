# Sourced by the scripts that run agents and screenshots in the sandbox (run-pilot.sh and
# agent/review/take-shots.sh, run-review.sh, run-fix.sh). Needs PILOT, IMAGE and die().
#
# Exit codes these scripts share, read by run-loop.sh and the agent server:
#   0 done · 75 the Claude limit is reached · 77 Claude didn't accept the sign-in · other: failed

# The Mac's bash (3.2) ends a script that names an unset variable with status 0 when a clean-up
# trap is set, so a crash looked like a success. on_exit runs the clean-up and lets only a script
# that called `finished` end with 0.
FINISHED=0
finished() { FINISHED=1; }
on_exit() {
  local status=$?
  cleanup || true
  if [ "$FINISHED" != 1 ] && [ "$status" = 0 ]; then status=1; fi
  exit "$status"
}
cleanup() { :; }

# Waits until no other build, review or fix runs in the sandbox (SANDBOX_WAIT seconds, 5 minutes
# by default), then gives up with its name. The chat containers (twingen-agent-…, 1 GB, idle
# most of the time) don't count: they stay up for 10 minutes after the last answer. The reviewer
# (run-review.sh, SANDBOX_BESIDE_SHOTS=1) may also run beside its own station's open browser
# (twingen-shots-…, take-shots.sh), which only waits then.
wait_for_sandbox() {
  local waited=0 busy beside="${SANDBOX_BESIDE_SHOTS:+twingen-shots-}"
  while true; do
    busy="$(docker ps --filter "ancestor=$IMAGE" --format '{{.Names}}' 2>/dev/null | grep -v '^twingen-agent-' | grep -v "^${beside:-no-such-name}" | head -1 || true)"
    [ -n "$busy" ] || return 0
    [ "$waited" -lt "${SANDBOX_WAIT:-300}" ] || die "another build or review container ($busy) is still running; one at a time"
    [ "$waited" -gt 0 ] || echo "waiting for the container $busy to end…"
    sleep 5
    waited=$((waited + 5))
  done
}

# Ends the script when the agent's run didn't work: 75 for the Claude limit, 77 for the sign-in,
# 1 for a run that broke off. A run stopped by its time or cost limit goes on with what it made.
check_agent_run() { # <transcript.jsonl> <docker exit status>
  local problem="" status=0
  problem="$(node "$PILOT/outcome.mjs" --run "$1" "$2")" || status=$?
  [ "$status" = 0 ] || { echo "$ME: error: $problem" >&2; exit "$status"; }
}

# line_without_scene <line/ folder> <to>: a copy of a joined line's folder without its manifest.js.
# The page loads every manifest when it opens, and that one needs every station of the line: in a
# sandbox with only one of them, no station would open at all.
line_without_scene() {
  mkdir -p "$2"
  rsync -a --exclude /manifest.js "$1/" "$2/"
}
