#!/usr/bin/env bash
# Offline engineering receipt. Run from source; no internet, no deployment.
# EXAMPLE: CHROMIUM_PATH=/path/chrome bash tools/verify-perf2601.sh low ../2401.html ../2601.html ../fresh-evidence
# Semantic failures must not be turned into green metrics; keep raw logs.
set -eu
stage="${1:?low|night|rush|lifecycle|normal|lighting}";a="$(realpath "${2:?original offline HTML}")";b="$(realpath "${3:?candidate offline HTML}")";dir="$(realpath -m "${4:?NEW result directory}")"
if test -e "$dir";then echo 'Use a new evidence folder; never replace a previous run.' >&2;exit 2;fi
mkdir -p "$dir";cd "$(dirname "$0")/.."
nodecase(){ local n=$1;shift;printf 'RUN %s\n' "$n"; node "$@" > "$dir/$n.log" 2>&1 || { local rc=$?;echo "FAIL $n $rc" >&2;tail -15 "$dir/$n.log" >&2;return "$rc";};printf 'PASS %s\n' "$n"; }
# Operator opt-in, only by an exactly named zero-byte marker next to the new
# campaign's results. Supports one fixed built-in diagnostic; never interprets
# marker contents as a command or follows it to another path. Running this
# before ordinary mobile mode avoids two benchmark processes using the GPU.
if [[ "$stage" == normal && -f "$(dirname "$dir")/REQUEST-PERF2601-BUS-TRIAGE" && ! -L "$(dirname "$dir")/REQUEST-PERF2601-BUS-TRIAGE" && ! -s "$(dirname "$dir")/REQUEST-PERF2601-BUS-TRIAGE" ]]; then
 echo 'Optional bus/metro single-variable tests take the serial graphics slot; their times are reported separately.'
 extra=(); req="$(dirname "$dir")/REQUEST-PERF2601-GROUP-GUARD"
 if [[ -f "$req" && ! -L "$req" && ! -s "$req" && -d ../evidence/render-owned/candidate-g8-base && -d ../evidence/render-owned/candidate-g8 ]]; then extra=(../evidence/render-owned/candidate-g8-base ../evidence/render-owned/candidate-g8);fi
 node tools/triage-perf2601-bus.mjs "$a" "$b" "$(dirname "$dir")/bus-metro-triage" "${extra[@]}" > "$dir/priority-triage.log" 2>&1 || echo 'Review bus/metro diagnosis; unrelated normal modes continue.'
fi
if [[ "$stage" == lifecycle && -f "$(dirname "$dir")/REQUEST-PERF2601-CONDITIONAL" && ! -L "$(dirname "$dir")/REQUEST-PERF2601-CONDITIONAL" && ! -s "$(dirname "$dir")/REQUEST-PERF2601-CONDITIONAL" ]]; then
 echo 'Opt-in shader recovery, only following a successful original-shader causal probe; separate raw timings.'
 node tools/probe-perf2601-env-path.mjs "$a" "$b" "$(dirname "$dir")" "$(dirname "$dir")/env-recovery" > "$dir/priority-env-path.log" 2>&1 || echo 'Conditional candidate inconclusive; independent lifecycle checks continue.'
fi
# A reviewed build can receive present/future gameplay checks instead of F1.
# The decision is not produced by the game and cannot name arbitrary files.
if [[ "$stage" == lighting || "$stage" == rush ]]; then
  reviewed="$(dirname "$dir")/reviewed-build.json"
  if [[ -f "$reviewed" && ! -L "$reviewed" ]]; then
    b="$(node tools/select-perf2601-tested.mjs "$(dirname "$dir")" "$b" "$dir/actual-build.json")"
    if [[ "$stage" == lighting ]]; then
      # Original normal/lifecycle results remain tagged F1. Repeat actual
      # mobile entry and resource/AA checks for the separately selected HTML.
      # Optional packaging is serialized before any measured frame below.
      # Output outside the live source; original backups are immutable.
      pack="$(dirname "$dir")/REQUEST-PERF2601-SOURCE-CHECK"
      if [[ -f "$pack" && ! -L "$pack" && ! -s "$pack" ]]; then
        pycase(){ local name=$1;shift;echo "RUN $name";python3 "$@" > "$dir/$name.log" 2>&1 || { local rc=$?;echo "FAIL $name ($rc)";tail -12 "$dir/$name.log";return "$rc";};echo "PASS $name"; }
        pycase source-manifest tools/manifest-perf2601.py ../baseline . "$(dirname "$dir")/release-files.json"
        pycase source-package tools/pack-perf2601.py . ../input/临江公交-2026122401-完整源码.zip "$b" ../deliver/临江公交-2026122601-完整源码.zip
        pycase independent-rebuild tools/verify-perf2601-delivery.py ../deliver/临江公交-2026122601-完整源码.zip "$b" ../unpacked-2601-release "$(dirname "$dir")/dist-rebuilt.json"
      fi
      mkdir -p "$dir/selected-normal" "$dir/selected-cycle"
      for actual in bus-moving roam-walk metro tram-auto ride102; do
        arm=();if [[ "$actual" = bus-moving ]];then arm=(--arm-while-playing);fi
        nodecase "selected-$actual" tests/perf2601-live-entry.mjs "$b" "$dir/selected-normal/$actual" "$actual" low 32 --native-preset --device-sample --cadence-only "${arm[@]}" --expected-version=2026122601
      done
      nodecase selected-settings tests/perf2601-quality-switch.mjs "$b" "$dir/selected-cycle/settings" low,high 3 --touch-settings
      nodecase selected-mode-cycle tests/perf2601-mode-cycle.mjs "$b" "$dir/selected-cycle/mode-cycle" 2 --require-release
    fi
  fi
fi
# Independently reproduce any actual new-build test failures on an explicitly
# requested pristine *separate* baseline copy. The benchmark remains serial.
if [[ "$stage" == rush && -f "$(dirname "$dir")/REQUEST-PERF2601-ORIGINAL-RECHECK" && ! -L "$(dirname "$dir")/REQUEST-PERF2601-ORIGINAL-RECHECK" && ! -s "$(dirname "$dir")/REQUEST-PERF2601-ORIGINAL-RECHECK" ]]; then
  r="$(dirname "$dir")/regress-final/report.json"; p="$(dirname "$dir")/candidate-pristine-2401-recheck"
  if [[ -f "$r" && ! -e "$p" && ! -e "$(dirname "$dir")/regression-baseline-recheck" ]]; then
    cp -a ../baseline "$p" && node tools/recheck-perf2601-failures.mjs "$p" "$r" "$(dirname "$dir")/regression-baseline-recheck" > "$dir/original-assertion-signatures.log" 2>&1 || echo 'Review original failures separately; continue real rush test.'
  fi
fi
case "$stage" in
low) nodecase production tests/perf-benchmark.mjs "$a" "$b" --phone --native-preset --quality low --scenes bus,bus-driving,roam,metro --frames 20 --warmup 5 --rounds 2 --settled --gpu-timer --actor-trace --profile-phases --require-parity --out "$dir";;
night) nodecase production tests/perf-benchmark.mjs "$a" "$b" --phone --native-preset --quality high --weather rain --hour 21 --scenes bus,metro --frames 20 --warmup 5 --rounds 2 --settled --gpu-timer --actor-trace --profile-phases --require-parity --out "$dir";;
rush) nodecase morning tests/perf-benchmark.mjs "$a" "$b" --phone --native-preset --quality low --scenes roam --peak-mins 5 --frames 20 --warmup 5 --rounds 2 --settled --gpu-timer --actor-trace --profile-phases --require-parity --out "$dir";;
lifecycle) nodecase settings tests/perf2601-quality-switch.mjs "$b" "$dir/settings" low,high 3 --touch-settings
 nodecase game-mode tests/perf2601-mode-cycle.mjs "$b" "$dir/mode-cycle" 2 --require-release ;;
normal) for mode in bus-moving roam-walk metro tram-auto ride102;do arm=();if [[ "$mode" = "bus-moving" ]];then arm=(--arm-while-playing);fi; nodecase "$mode" tests/perf2601-live-entry.mjs "$b" "$dir/$mode" "$mode" low 32 --native-preset --device-sample --cadence-only "${arm[@]}" --expected-version=2026122601;done ;;
lighting) for scenario in day rain;do nodecase "light-$scenario" tests/perf2601-local-light-browser.mjs "$a" "$b" "$dir/$scenario" "$scenario" 3 AB low --release-glow;python3 tests/perf2601-compare-render.py "$dir/$scenario" --strict > "$dir/$scenario-pairs.txt";done;;
*) echo 'unknown stage' >&2;exit 2;;
esac
