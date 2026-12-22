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
K="$GITHUB_WORKSPACE/tools/keep-times.py"
S=/tmp/source-times.json
set_edit() { git checkout -q -- "$EDIT"; [ "$1" = 0 ] || edit "$1"; }
new_checkout() { set_edit "$1"; fresh_sources; }
deps
python3 "$K" save "$S"
timed first
new_checkout 0
python3 "$K" restore "$S"
timed keep_same_commit
new_checkout 1
python3 "$K" restore "$S"
timed keep_one_line
new_checkout 0
python3 "$K" restore "$S"
timed keep_branch_back
new_checkout 2
timed before_fix_one_line
