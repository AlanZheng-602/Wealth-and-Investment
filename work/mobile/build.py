import json
from pathlib import Path
w=Path('work/mobile');root=Path('outputs/WealthInvestment')
html=(w/'mobile.html').read_text(encoding='utf8').replace('/*NACL*/',Path('work/node_modules/tweetnacl/nacl-fast.min.js').read_text(encoding='utf8'))
(w/'preview.html').write_text(html,encoding='utf8');(root/'WealthMobile.js').write_text((w/'runner.js').read_text(encoding='utf8').replace('__HTML__',json.dumps(html,ensure_ascii=False)),encoding='utf8',newline=chr(10))
