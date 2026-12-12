"""Build the x64 WebView2 executable from the static export."""
import os
import pathlib
import shutil
import struct
import subprocess
import zipfile

root = pathlib.Path(__file__).resolve().parents[1]
here = root / 'desktop-webview'
with zipfile.ZipFile(here / 'payload.zip', 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for f in sorted((root / 'out').rglob('*')):
        if f.is_file():
            z.write(f, f.relative_to(root / 'out').as_posix())

windres = os.environ.get('WINDRES') or next((p for name in (
    'x86_64-w64-mingw32-windres', 'llvm-windres', 'llvm-windres-20',
    'llvm-windres-19', 'llvm-windres-18', 'llvm-windres-17', 'windres'
) if (p := shutil.which(name))), None)
if not windres:
    raise SystemExit('Install mingw-w64 binutils or llvm-windres, or set WINDRES.')

# Go's internal linker embeds this COFF resource into the PE resource directory.
resource = here / 'community_windows_amd64.syso'
env = dict(os.environ, GOOS='windows', GOARCH='amd64', CGO_ENABLED='0')
dest = root / 'release' / 'portable-perf' / 'community-webview2-preview.exe'
dest.parent.mkdir(parents=True, exist_ok=True)
try:
    # Cross-binutils need not install a target GCC: the resource script has
    # no platform headers and the host C preprocessor is sufficient.
    preprocessor = ['--preprocessor=' + cpp] if (cpp := shutil.which('cpp')) else []
    subprocess.run([windres, '--target=pe-x86-64', *preprocessor, '-i', 'community.rc', '-O', 'coff', '-o', str(resource)], cwd=here, check=True)
    subprocess.run([os.environ.get('GO', 'go'), 'build', '-trimpath', '-ldflags=-s -w -H=windowsgui', '-o', str(dest), '.'], env=env, cwd=here, check=True)
finally:
    resource.unlink(missing_ok=True)

# Verify the executable has an RT_MANIFEST resource, not just the XML bytes.
b = dest.read_bytes()
pe, = struct.unpack_from('<I', b, 0x3c)
if b[pe:pe+4] != b'PE\0\0':
    raise RuntimeError('Invalid PE executable')
section_count, = struct.unpack_from('<H', b, pe + 6)
opt_size, = struct.unpack_from('<H', b, pe + 20)
opt = pe + 24
magic, = struct.unpack_from('<H', b, opt)
if magic != 0x20b:
    raise RuntimeError('Expected PE32+ executable')
rva, size = struct.unpack_from('<II', b, opt + 112 + 2*8)
if not rva or not size:
    raise RuntimeError('Missing PE resources')

def offset(address):
    for i in range(section_count):
        virtual_size, virtual_address, raw_size, raw_offset = struct.unpack_from(
            '<IIII', b, opt + opt_size + i*40 + 8)
        if virtual_address <= address < virtual_address + raw_size:
            return raw_offset + address - virtual_address
    raise RuntimeError('Invalid PE resource RVA')

base = offset(rva)
def entries(relative):
    directory = base + relative
    named, ids = struct.unpack_from('<HH', b, directory + 12)
    return [struct.unpack_from('<II', b, directory + 16 + i*8) for i in range(named+ids)]

def child(relative, ident):
    entry = next((value for key, value in entries(relative) if key == ident), None)
    if entry is None or not entry & 0x80000000:
        raise RuntimeError('Missing manifest resource directory')
    return entry & 0x7fffffff

lang_dir = child(child(0, 24), 1)
language = next((value for key, value in entries(lang_dir) if not value & 0x80000000), None)
if language is None:
    raise RuntimeError('Missing manifest language')
manifest_rva, manifest_size = struct.unpack_from('<II', b, base + language)
manifest_offset = offset(manifest_rva)
manifest = b[manifest_offset:manifest_offset+manifest_size]
if b'PerMonitorV2,PerMonitor' not in manifest or b'true/pm' not in manifest:
    raise RuntimeError('Manifest is missing per-monitor DPI awareness')
print(dest, dest.stat().st_size, 'PerMonitorV2 manifest verified')
