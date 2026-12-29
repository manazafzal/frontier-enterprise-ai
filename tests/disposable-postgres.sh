#!/usr/bin/env bash
# Sourced by local-only native integration suites. The caller owns the work dir.
# A socket opened briefly with bind(port=0) lets the kernel pick a free port.
# A second process can claim it before postgres starts; retry only that error.
pg_fixture_start() {
  local attempt max_attempts=4
  local log="$work/postgres.log"
  if [[ -n "${PG_TEST_PORT:-}" ]]; then
    if [[ ! "$PG_TEST_PORT" =~ ^[0-9]{1,5}$ ]] || (( 10#$PG_TEST_PORT < 1024 || 10#$PG_TEST_PORT > 65535 )); then
      echo 'Invalid PG_TEST_PORT: use 1024 through 65535' >&2
      return 1
    fi
    port="$((10#$PG_TEST_PORT))"
    max_attempts=1
  fi
  for (( attempt=1; attempt<=max_attempts; attempt++ )); do
    if [[ -z "${PG_TEST_PORT:-}" ]]; then
      port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1]); s.close()')" || return 1
    fi
    : > "$log"
    if "${bin}pg_ctl" -D "$data" -l "$log" -o "-k '' -p $port -h 127.0.0.1" -w -t 60 start; then
      return 0
    fi
    printf 'Disposable PostgreSQL startup failed on port %s (attempt %s/%s)\n' "$port" "$attempt" "$max_attempts" >&2
    cat "$log" >&2
    # If server started but pg_ctl timed out, do not treat a running cluster as
    # a port conflict; EXIT cleanup owns termination.
    if "${bin}pg_ctl" -D "$data" status >/dev/null 2>&1; then
      return 1
    fi
    if ! grep -qi 'address already in use' "$log" || (( attempt == max_attempts )); then
      return 1
    fi
  done
  return 1
}

pg_fixture_cleanup() {
  local status="$?"
  trap - EXIT
  if (( status != 0 )) && [[ -f "$work/postgres.log" ]]; then
    printf '\nDisposable PostgreSQL log (exit %s):\n' "$status" >&2
    cat "$work/postgres.log" >&2
  fi
  if "${bin}pg_ctl" -D "$data" status >/dev/null 2>&1; then
    if ! "${bin}pg_ctl" -D "$data" -m immediate -w -t 60 stop; then
      printf 'PostgreSQL failed to stop; retained data/log at %s\n' "$work" >&2
      (( status != 0 )) || status=1
      exit "$status"
    fi
  fi
  rm -rf "$work"
  exit "$status"
}
trap pg_fixture_cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
