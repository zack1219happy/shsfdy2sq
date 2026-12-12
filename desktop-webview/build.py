"""Build the experimental x64 WebView2 executable from the static export."""
import os, pathlib, subprocess, zipfile
root=pathlib.Path(__file__).resolve().parents[1]
here=root/'desktop-webview'
with zipfile.ZipFile(here/'payload.zip','w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for f in sorted((root/'out').rglob('*')):
        if f.is_file(): z.write(f, f.relative_to(root/'out').as_posix())
env=dict(os.environ,GOOS='windows',GOARCH='amd64',CGO_ENABLED='0')
dest=root/'release'/'portable-perf'/'community-webview2-preview.exe'
dest.parent.mkdir(parents=True,exist_ok=True)
subprocess.run([os.environ.get('GO','go'),'build','-trimpath','-ldflags=-s -w -H=windowsgui','-o',str(dest),'.'],env=env,cwd=here,check=True)
print(dest,dest.stat().st_size)
