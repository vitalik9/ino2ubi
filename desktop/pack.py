from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import re
root=Path(__file__).resolve().parents[1]
html=(root/'index.html').read_text(encoding='utf-8')
paths={'index.html','style.css','icons/icon.svg'}
paths.update(re.findall(r'<script\s+src="([^"?]+)',html))
paths.update(p.relative_to(root).as_posix() for p in (root/'vendor').rglob('*') if p.is_file())
paths.update(p.name for p in root.glob('*.js'))
paths.update(p.name for p in root.glob('INO2UBI_AI_GUIDE*.txt'))
paths.add('professional-template.xml')
with ZipFile(root/'desktop'/'web.zip','w',compression=ZIP_DEFLATED,compresslevel=9) as z:
    for name in sorted(paths):
        info=ZipInfo(name,date_time=(2026,12,29,0,0,0)); info.compress_type=ZIP_DEFLATED; info.create_system=3; info.external_attr=0o100644<<16
        z.writestr(info,(root/name).read_bytes(),compress_type=ZIP_DEFLATED,compresslevel=9)
print(f'Embedded {len(paths)} assets')
