#!/bin/bash
set -eo pipefail
app=$1
M="$GITHUB_WORKSPACE/tools/tree-times.py"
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
edit() { printf '\nlet xenoBench%s = %s\n' "$1" "$1" >> "$EDIT"; }
DD="$HOME/Library/Developer/Xcode/DerivedData"
V=/tmp/hfs-volume
hdiutil create -size 30g -type SPARSE -fs 'HFS+' -volname x100 /tmp/x100 >/dev/null
hdiutil attach /tmp/x100.sparseimage -mountpoint "$V" -nobrowse >/dev/null
round_trip() {
  local s=$(date +%s)
  mkdir -p "$V/dd"
  rsync -a --delete "$DD/" "$V/dd/"
  rm -rf "$DD"; mkdir -p "$DD"
  rsync -a "$V/dd/" "$DD/"
  echo "X100 app=$app case=copy_out_and_back seconds=$(( $(date +%s) - s ))"
}
deps
timed first
timed unchanged_no_round_trip
python3 "$M" save "$DD" /tmp/tree.json
round_trip
python3 "$M" compare "$DD" /tmp/tree.json
timed unchanged_after_hfs
timed settle
python3 "$M" save "$DD" /tmp/tree.json
round_trip
s=$(date +%s); python3 "$M" restore "$DD" /tmp/tree.json; echo "X100 app=$app case=restore_times_cost seconds=$(( $(date +%s) - s ))"
timed unchanged_after_hfs_times_restored
edit 1
timed one_line_after_hfs_times_restored
