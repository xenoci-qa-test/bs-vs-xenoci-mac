#!/bin/bash
set -eo pipefail
app=$1
T="$GITHUB_WORKSPACE/tools/content-times.py"
defaults write com.apple.dt.XCBuild IgnoreFileSystemDeviceInodeChanges -bool YES
if [ "$app" = pods ]; then
  B=(xcodebuild build-for-testing -workspace BenchPods.xcworkspace -scheme BenchPods)
  EDIT=BenchPods/Greeting.swift
  deps() { rm -rf Pods; pod install >/dev/null; }
else
  cp -n IceCubesApp.xcconfig.template IceCubesApp.xcconfig || true
  B=(xcodebuild build -project IceCubesApp.xcodeproj -scheme IceCubesApp)
  EDIT=IceCubesApp/App/Main/IceCubesApp.swift
  deps() { :; }
fi
timed() {
  local s e c
  s=$(python3 -c 'import time;print(time.time())')
  "${B[@]}" -destination 'generic/platform=iOS Simulator' -configuration Debug CODE_SIGNING_ALLOWED=NO > /tmp/b.log 2>&1 || { tail -30 /tmp/b.log; exit 1; }
  e=$(python3 -c 'import time;print(time.time())')
  c=$(grep -cE '^(SwiftCompile|CompileC|SwiftDriver Compilation) ' /tmp/b.log || true)
  echo "X100 app=$app case=$1 seconds=$(python3 -c "print(round($e-$s,1))") compile_lines=$c"
}
fresh_sources() { git ls-files -z . | xargs -0 touch -h; }
edit() { printf '\nlet xenoBench%s = %s\n' "$1" "$1" >> "$EDIT"; }
deps
timed first
timed unchanged
fresh_sources
timed all_source_times_new
edit 1
fresh_sources
timed one_line_all_times_new
python3 "$T" .
timed settle_content_times
fresh_sources
edit 2
s=$(date +%s); python3 "$T" .; echo "X100 app=$app case=content_times_cost seconds=$(( $(date +%s) - s ))"
timed one_line_content_times
if [ "$app" = pods ]; then
  deps
  timed pods_reinstalled_times_new
  deps
  python3 "$T" Pods
  timed settle_pods
  deps
  python3 "$T" Pods
  timed pods_reinstalled_content_times
fi
