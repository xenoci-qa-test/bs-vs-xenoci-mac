import json, re, subprocess
devices = json.loads(subprocess.check_output(['xcrun', 'simctl', 'list', 'devices', 'available', '-j']))['devices']
found = []
for runtime, items in devices.items():
    m = re.search(r'SimRuntime\.iOS-(\d+)-(\d+)$', runtime)
    if m:
        found += [((int(m[1]), int(m[2])), d['udid']) for d in items if d['name'].startswith('iPhone')]
top = max(v for v, _ in found)
print(next(u for v, u in found if v == top))
